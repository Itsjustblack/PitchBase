import { CHAR_LIMIT } from "@/contracts/material";
import type { Db } from "@/core/db";
import { cleanText, detectType, readFile, Refusal, type FileType } from "@/core/extract";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import type { Material, Prisma } from "@/generated/prisma/client";
import { MaterialMessages } from "@/messages/material";
import { logActivity } from "@/repository/activity";
import { holdForm } from "@/repository/intake-form";
import { filePath } from "@/services/material/utils";

type Deps = { db: Db; files: Files };

/** Where an item belongs, and the lock that makes changes to it take turns. */
async function lockOwner(tx: Prisma.TransactionClient, item: Material) {
  if (item.proposalId) {
    // Not the uploader: a proposal reassigned mid-read still gets its file.
    const { count } = await tx.proposal.updateMany({ where: { id: item.proposalId, stage: "draft", archivedAt: null }, data: { updatedAt: new Date() } });
    if (!count) throw new Refusal(MaterialMessages.PROPOSAL_NOT_DRAFT);
    return;
  }
  await holdForm(tx, item.addedById, item.formKey!);
  const saved = await tx.proposal.findUnique({ where: { ownerId_requestKey: { ownerId: item.addedById, requestKey: item.formKey! } } });
  if (saved) throw new Refusal(MaterialMessages.SAVED_BEFORE_READ);
}

/** Marks an item failed and clears the file it never managed to read. Safe to repeat. */
export async function giveUp(deps: Deps, item: Material, reason: string) {
  const { count } = await deps.db.material.updateMany({ where: { id: item.id, status: "reading" }, data: { status: "failed", error: reason } });
  if (!count) return;
  await deps.files.remove(filePath(item)).catch((error) => log.warn({ materialId: item.id, error: safeError(error) }, "could not clear a file we could not read"));
  if (item.proposalId) {
    await logActivity(deps.db, { actorId: item.addedById, action: "material_refused", proposalId: item.proposalId, detail: `${item.name}: ${reason}` });
  }
}

/**
 * Gets the text out of one uploaded file and saves it. Does nothing unless the item is still `reading`,
 * so a removal, a second job or a restart cannot save it twice. Throws only on a fault worth another go.
 */
export async function readMaterial(deps: Deps, id: string) {
  const { db, files } = deps;
  const item = await db.material.findUnique({ where: { id } });
  if (!item || item.status !== "reading") return;

  let text: string;
  let fileType: FileType;
  try {
    const buffer = await files.download(filePath(item));
    if (!buffer.length) throw new Refusal(MaterialMessages.EMPTY_FILE);
    fileType = await detectType(buffer);
    text = cleanText(await readFile(fileType, buffer));
    if (!text) throw new Refusal(MaterialMessages.NO_TEXT_IN_FILE);
  } catch (error) {
    // A refusal is about the file itself, so trying again would only refuse it again.
    if (error instanceof Refusal) return void (await giveUp(deps, item, error.message));
    throw error;
  }

  try {
    await db.$transaction(async (tx) => {
      await lockOwner(tx, item);
      const held: Prisma.MaterialWhereInput = {
        ...(item.proposalId ? { proposalId: item.proposalId } : { addedById: item.addedById, formKey: item.formKey, proposalId: null }),
        status: { in: ["uploading", "reading", "ready"] },
        NOT: { id: item.id },
      };
      const left = Math.max(0, CHAR_LIMIT - ((await tx.material.aggregate({ where: held, _sum: { chars: true } }))._sum.chars ?? 0));
      const n = (value: number) => value.toLocaleString("en-US");
      if (text.length > left) throw new Refusal(MaterialMessages.noRoomWhenRead(n(text.length), n(left), n(CHAR_LIMIT)));
      // 0 rows: removed or already read while we worked; leave it as whoever did that left it.
      const { count } = await tx.material.updateMany({ where: { id: item.id, status: "reading" }, data: { fileType, text, chars: text.length, status: "ready" } });
      if (count && item.proposalId) await logActivity(tx, { actorId: item.addedById, action: "material_added", proposalId: item.proposalId, detail: item.name });
    });
  } catch (error) {
    if (error instanceof Refusal) return void (await giveUp(deps, item, error.message));
    throw error;
  }
}
