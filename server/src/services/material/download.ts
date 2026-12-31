import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { FILE_TYPES, type FileType } from "@/core/extract";
import type { Files } from "@/core/integrations/files";
import { MaterialMessages } from "@/messages/material";
import { ProposalMessages } from "@/messages/proposal";
import { findProposal } from "@/repository/proposal";
import { filePath } from "@/services/material/utils";
import { canOpenInFull } from "@/services/proposal/access";

export async function downloadFile({ db, files }: { db: Db; files: Files }, user: Me, id: string, rawId: string) {
  const proposal = await findProposal(db, id, { reviewers: true });
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const itemId = read(z.uuid(), rawId);
  const item = await db.material.findFirst({ where: { id: itemId, proposalId: proposal.id, fileType: { not: null }, status: "ready" } });
  if (!item) throw new HttpError(404, MaterialMessages.FILE_NOT_FOUND);
  const data = await files.download(filePath(item));
  return { name: item.name, type: FILE_TYPES[item.fileType as FileType], data };
}
