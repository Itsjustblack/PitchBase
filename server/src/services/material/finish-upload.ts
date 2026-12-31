import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Queues } from "@/core/queue";
import { MaterialMessages } from "@/messages/material";
import { findMaterial } from "@/repository/material";
import { editTarget, type Owner } from "@/services/material/editing";
import { queueRead } from "@/services/material/queue-read";

/** The browser has PUT the bytes to storage; this hands the file to the worker and answers at once. */
export async function finishUpload({ db, queues }: { db: Db; queues: Queues }, user: Me, owner: Owner, rawId: string) {
  const target = await editTarget(db, user, owner);
  const itemId = read(z.uuid(), rawId);
  const item = await findMaterial(db, target.where, itemId);
  if (!item) throw new HttpError(404, MaterialMessages.ITEM_NOT_FOUND);
  // Already settled, or already handed over: the same click twice changes nothing.
  if (item.status !== "uploading") return { status: 200, data: { id: item.id, status: item.status } };
  await db.material.updateMany({ where: { id: item.id, status: "uploading" }, data: { status: "reading" } });
  // The sweep picks it up if Redis is down, so a file is never left with nobody to read it.
  await queueRead(queues, item.id);
  return { status: 202, data: { id: item.id, status: "reading" as const } };
}
