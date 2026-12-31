import { createHash } from "node:crypto";
import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Found, ReadNotes } from "@/contracts/intake";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Claude } from "@/core/integrations/claude";
import { IntakeMessages } from "@/messages/intake";
import { readNotes } from "@/services/drafting/read";
import { recordCalls, retrySave } from "@/services/drafting/record";
import { DraftFailure } from "@/services/drafting/write";
import { lockForm } from "@/services/material/editing";

/** A read this old is taken to have died, so the notes can be read again. */
const READ_GIVE_UP_MS = 2 * 60_000;

export async function readFormNotes({ db, claude }: { db: Db; claude: Claude }, user: Me, rawKey: string): Promise<ReadNotes> {
  const formKey = read(z.uuid(), rawKey);
  const form = { ownerId: user.id, formKey };
  const reply = (notesKey: string, found: Found): ReadNotes => ({ notesKey, found });

  const taken = await db.$transaction(async (tx) => {
    await lockForm(tx, user.id, formKey);
    const items = await tx.material.findMany({
      where: { addedById: user.id, formKey, proposalId: null, kind: "CLIENT_INFO", status: { not: "removing" } },
      orderBy: { createdAt: "asc" },
    });
    if (!items.length) return { notesKey: "", found: {} };
    if (items.some((item) => item.status !== "ready")) throw new HttpError(409, IntakeMessages.FILE_STILL_UPLOADING);
    const texts = items.map((item) => item.text);
    const notesKey = createHash("sha256").update(JSON.stringify(texts)).digest("hex");
    const row = await tx.intakeForm.findUniqueOrThrow({ where: { ownerId_formKey: form } });
    if (row.notesKey === notesKey) return { notesKey, found: row.found as Found };
    if (row.readingAt && row.readingAt.getTime() > Date.now() - READ_GIVE_UP_MS) throw new HttpError(409, IntakeMessages.ALREADY_READING);
    await tx.intakeForm.updateMany({ where: form, data: { readingAt: new Date() } });
    return { notesKey, texts };
  });
  if (!taken.texts) return reply(taken.notesKey, taken.found!);

  let found: Found;
  try {
    found = await readNotes(claude, taken.texts, user, recordCalls(db, form, "read"));
  } catch (error) {
    await retrySave(() => db.intakeForm.updateMany({ where: form, data: { readingAt: null } }));
    if (!(error instanceof DraftFailure)) throw error;
    throw new HttpError(502, IntakeMessages.readFailed(error.message));
  }
  await retrySave(() => db.intakeForm.updateMany({ where: form, data: { readingAt: null, notesKey: taken.notesKey, found } }));
  return reply(taken.notesKey, found);
}
