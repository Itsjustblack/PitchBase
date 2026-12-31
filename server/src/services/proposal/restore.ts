import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { canRestore } from "@/services/proposal/access";
import { withOwner } from "@/services/proposal/utils";

export async function restoreProposal(db: Db, user: Me, proposalId: unknown) {
  const proposal = await findProposal(db, proposalId, withOwner);
  if (!canRestore(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_RESTORE);
  const { id } = proposal;
  await db.$transaction(async (tx) => {
    // Only the press that changes the row writes the log; the stage is left as it was.
    const { count } = await tx.proposal.updateMany({ where: { id, archivedAt: { not: null } }, data: { archivedAt: null } });
    if (count) await logActivity(tx, { actorId: user.id, action: "proposal_restored", proposalId: id });
  });
}
