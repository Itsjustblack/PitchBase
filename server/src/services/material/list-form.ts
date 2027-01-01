import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import { listMaterial } from "@/repository/material";
import { formTarget } from "@/services/material/editing";
import { toItem } from "@/services/material/to-item";

/** How old the last mark must be before it is renewed; far inside the day a form is kept. */
const RENEW_AFTER_MS = 5 * 60_000;

export async function listFormMaterial(db: Db, user: Me, rawKey: string) {
  const target = formTarget(user, rawKey);
  const formKey = read(z.uuid(), rawKey);
  // The open form asks now and then, which keeps its files from being cleared.
  // A fresh mark is left alone, so this never waits behind an upload holding the row.
  const stale = { lt: new Date(Date.now() - RENEW_AFTER_MS) };
  await db.intakeForm.updateMany({ where: { ownerId: user.id, formKey, touchedAt: stale }, data: { touchedAt: new Date() } });
  return { items: (await listMaterial(db, target.where)).map(toItem) };
}
