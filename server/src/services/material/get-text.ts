import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { MaterialMessages } from "@/messages/material";
import { findMaterial } from "@/repository/material";
import { editTarget, type Owner } from "@/services/material/editing";

/** The full pasted text, for the edit dialog; files have nothing to show here. */
export async function getText(db: Db, user: Me, owner: Owner, rawId: string) {
  const target = await editTarget(db, user, owner);
  const itemId = read(z.uuid(), rawId);
  const item = await findMaterial(db, target.where, itemId);
  if (!item) throw new HttpError(404, MaterialMessages.ITEM_NOT_FOUND);
  if (item.fileType) throw new HttpError(400, MaterialMessages.ONLY_PASTED_TEXT);
  return { text: item.text };
}
