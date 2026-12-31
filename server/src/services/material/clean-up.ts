import type { Db } from "@/core/db";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import { discard } from "@/services/material/utils";

/** Longer than any upload takes. */
const UPLOAD_GIVE_UP_MS = 10 * 60_000;
/** How long an unused new proposal form keeps its files. */
const FORM_LIFE_MS = 24 * 60 * 60_000;

/** Clears forms unused for a day, uploads cut off half-way and removals that stopped. */
export async function cleanUp(deps: { db: Db; files: Files }) {
  const { db } = deps;
  const unused = { touchedAt: { lt: new Date(Date.now() - FORM_LIFE_MS) } };
  for (const { ownerId, formKey } of await db.intakeForm.findMany({ where: unused, select: { ownerId: true, formKey: true } })) {
    await db.$transaction(async (tx) => {
      // Checked again in the delete: a form used in the meantime is kept.
      const { count } = await tx.intakeForm.deleteMany({ where: { ownerId, formKey, ...unused } });
      if (count) await tx.material.updateMany({ where: { addedById: ownerId, formKey, proposalId: null }, data: { status: "removing" } });
    });
  }
  const old = new Date(Date.now() - UPLOAD_GIVE_UP_MS);
  // Only "uploading" ages out: a "reading" item belongs to the worker and its sweep, and a "failed" one waits for its owner.
  const items = await db.material.findMany({ where: { OR: [{ status: "removing" }, { status: "uploading", createdAt: { lt: old } }] } });
  for (const item of items) {
    await discard(deps, item).catch((error) => log.warn({ materialId: item.id, error: safeError(error) }, "could not remove material"));
  }
}
