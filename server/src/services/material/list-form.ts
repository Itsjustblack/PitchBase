import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import { listMaterial } from "@/repository/material";
import { formTarget } from "@/services/material/editing";
import { toItem } from "@/services/material/to-item";

export async function listFormMaterial(db: Db, user: Me, rawKey: string) {
  const target = formTarget(user, rawKey);
  const formKey = read(z.uuid(), rawKey);
  // The open form asks now and then, which keeps its files from being cleared.
  await db.intakeForm.updateMany({ where: { ownerId: user.id, formKey }, data: { touchedAt: new Date() } });
  return { items: (await listMaterial(db, target.where)).map(toItem) };
}
