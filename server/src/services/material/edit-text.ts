import { z } from "zod";
import type { Me } from "@/contracts/account";
import { CHAR_LIMIT, MAX_PASTE } from "@/contracts/material";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { cleanText } from "@/core/extract";
import type { Prisma } from "@/generated/prisma/client";
import { MaterialMessages } from "@/messages/material";
import { logActivity } from "@/repository/activity";
import { findMaterial } from "@/repository/material";
import { editTarget, type Owner } from "@/services/material/editing";

// Only the server checks this body; it replaces a pasted item's text.
const editTextSchema = z.object({
  text: z.string("Paste some text").max(MAX_PASTE, `Paste at most ${MAX_PASTE.toLocaleString("en-US")} characters`),
});

export async function editText(db: Db, user: Me, owner: Owner, rawId: string, body: unknown) {
  const target = await editTarget(db, user, owner);
  const itemId = read(z.uuid(), rawId);
  const { text: raw } = read(editTextSchema, body);
  const text = cleanText(raw);
  if (!text) throw new HttpError(400, MaterialMessages.NO_TEXT_TO_ADD);
  await db.$transaction(async (tx) => {
    await target.lock(tx);
    const item = await findMaterial(tx, target.where, itemId);
    if (!item) throw new HttpError(404, MaterialMessages.ITEM_NOT_FOUND);
    if (item.fileType) throw new HttpError(400, MaterialMessages.ONLY_PASTED_TEXT);
    const chars = text.length;
    const held: Prisma.MaterialWhereInput = { ...target.where, status: { in: ["uploading", "reading", "ready"] }, NOT: { id: item.id } };
    const left = Math.max(0, CHAR_LIMIT - ((await tx.material.aggregate({ where: held, _sum: { chars: true } }))._sum.chars ?? 0));
    if (chars > left) {
      const n = (value: number) => value.toLocaleString("en-US");
      throw new HttpError(400, MaterialMessages.noRoomToAdd("This text", n(chars), n(left), n(CHAR_LIMIT)));
    }
    const name = text.split("\n")[0]!.slice(0, 40);
    await tx.material.update({ where: { id: item.id }, data: { text, chars, name } });
    const { proposalId } = target;
    if (proposalId) await logActivity(tx, { actorId: user.id, action: "material_edited", proposalId, detail: name });
  });
}
