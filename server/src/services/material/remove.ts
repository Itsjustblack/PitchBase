import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import { MaterialMessages } from "@/messages/material";
import { logActivity } from "@/repository/activity";
import { findMaterial } from "@/repository/material";
import { editTarget, type Owner } from "@/services/material/editing";
import { discard } from "@/services/material/utils";

export async function removeItem(deps: { db: Db; files: Files }, user: Me, owner: Owner, rawId: string) {
  const { db } = deps;
  const target = await editTarget(db, user, owner);
  const itemId = read(z.uuid(), rawId);
  const item = await db.$transaction(async (tx) => {
    await target.lock(tx);
    const found = await findMaterial(tx, target.where, itemId);
    if (!found) throw new HttpError(404, MaterialMessages.ITEM_NOT_FOUND);
    // An item still "uploading" goes too: an upload the browser gave up on would otherwise block drafting
    // until the ten-minute sweep. A finish arriving afterwards finds no row and saves nothing.
    await tx.material.update({ where: { id: found.id }, data: { status: "removing" } });
    const { proposalId } = target;
    if (proposalId) await logActivity(tx, { actorId: user.id, action: "material_removed", proposalId, detail: found.fileType ? found.name : "pasted text" });
    return found;
  });
  // Gone for the user now; if storage is down the timer finishes the job.
  await discard(deps, item).catch((error) => log.warn({ materialId: item.id, error: safeError(error) }, "could not remove material yet"));
}
