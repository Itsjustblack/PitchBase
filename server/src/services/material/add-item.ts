import type { Me } from "@/contracts/account";
import { CHAR_LIMIT, MAX_FILES } from "@/contracts/material";
import { HttpError } from "@/core/errors";
import type { Material, Prisma } from "@/generated/prisma/client";
import { MaterialMessages } from "@/messages/material";
import type { Target } from "@/services/material/editing";

type NewItem = { requestKey: string; kind: Material["kind"]; status: "uploading" | "ready"; name: string; fileType?: string; text: string };

/** Adds one item inside both limits. The lock makes two adds at once take turns. */
export async function addItem(tx: Prisma.TransactionClient, user: Me, target: Target, item: NewItem) {
  await target.lock(tx);
  const first = await tx.material.findFirst({ where: { ...target.where, requestKey: item.requestKey } });
  if (first) return { saved: first, isNew: false };
  // A file being read still holds its place among the five; a failed one does not, since it will be removed.
  const held: Prisma.MaterialWhereInput = { ...target.where, status: { in: ["uploading", "reading", "ready"] } };
  // Counting fileType skips pasted text, which has none.
  const { _count, _sum } = await tx.material.aggregate({ where: held, _count: { fileType: true }, _sum: { chars: true } });
  if (item.fileType && _count.fileType >= MAX_FILES) {
    throw new HttpError(400, MaterialMessages.tooManyFiles(MAX_FILES));
  }
  const chars = item.text.length;
  const left = Math.max(0, CHAR_LIMIT - (_sum.chars ?? 0));
  if (chars > left) {
    const n = (value: number) => value.toLocaleString("en-US");
    const what = item.fileType ? `"${item.name}"` : "This text";
    throw new HttpError(400, MaterialMessages.noRoomToAdd(what, n(chars), n(left), n(CHAR_LIMIT)));
  }
  const saved = await tx.material.create({ data: { ...item, ...target.link, addedById: user.id, chars } });
  return { saved, isNew: true };
}
