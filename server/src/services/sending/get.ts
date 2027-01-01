import type { Me } from "@/contracts/account";
import type { SendState } from "@/contracts/sending";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { findProposal, latestEmail } from "@/repository/proposal";
import { canOpenInFull } from "@/services/proposal/access";
import { plainReason } from "@/services/sending/plain-reason";

export async function getSendState(db: Db, user: Me, proposalId: string): Promise<SendState> {
  const proposal = await findProposal(db, proposalId, { reviewers: true });
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const found = await latestEmail(db, proposal.id);
  return { latest: found && { id: found.id, status: found.status, to: found.to, cc: found.cc, at: found.createdAt.toISOString(), reason: plainReason(found), failReason: found.failReason } };
}
