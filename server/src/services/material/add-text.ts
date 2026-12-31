import { z } from "zod";
import type { Me } from "@/contracts/account";
import { kind, MAX_PASTE } from "@/contracts/material";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { cleanText } from "@/core/extract";
import { MaterialMessages } from "@/messages/material";
import { logActivity } from "@/repository/activity";
import { addItem } from "@/services/material/add-item";
import { editTarget, type Owner } from "@/services/material/editing";

// Only the server checks this body; the browser never posts against it.
const pasteSchema = z.object({
  requestKey: z.uuid(),
  kind,
  text: z.string("Paste some text").max(MAX_PASTE, `Paste at most ${MAX_PASTE.toLocaleString("en-US")} characters`),
});

export async function addText(db: Db, user: Me, owner: Owner, body: unknown) {
  const target = await editTarget(db, user, owner);
  const { requestKey, kind, text: raw } = read(pasteSchema, body);
  const text = cleanText(raw);
  if (!text) throw new HttpError(400, MaterialMessages.NO_TEXT_TO_ADD);
  const [status, id] = await db.$transaction(async (tx) => {
    const name = text.split("\n")[0]!.slice(0, 40);
    const { saved, isNew } = await addItem(tx, user, target, { requestKey, kind, status: "ready", name, text });
    const { proposalId } = target;
    if (isNew && proposalId) await logActivity(tx, { actorId: user.id, action: "material_added", proposalId, detail: "pasted text" });
    return [isNew ? 201 : 200, saved.id] as const;
  });
  return { status, id };
}
