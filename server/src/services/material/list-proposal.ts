import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { listMaterial } from "@/repository/material";
import { findProposal } from "@/repository/proposal";
import { toItem } from "@/services/material/to-item";
import { canOpenInFull } from "@/services/proposal/access";

export async function listProposalMaterial(db: Db, user: Me, id: string) {
  const proposal = await findProposal(db, id, { reviewers: true });
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  return { items: (await listMaterial(db, { proposalId: proposal.id })).map(toItem) };
}
