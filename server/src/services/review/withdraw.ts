import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ReviewMessages } from "@/messages/review";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived, assertOwner, notArchived } from "@/services/proposal/access";
import { withPeople } from "@/services/review/people";


export async function withdrawReview(db: Db, user: Me, proposalId: string) {
  const proposal = await findProposal(db, proposalId, withPeople);
  assertOwner(user, proposal);
  assertNotArchived(proposal);
  const { id } = proposal;
  await db.$transaction(async (tx) => {
    const { count } = await tx.proposal.updateMany({ where: { id, ownerId: user.id, stage: "in_review", ...notArchived }, data: { stage: "draft" } });
    if (count) return logActivity(tx, { actorId: user.id, action: "review_withdrawn", proposalId: id });
    // Pressed twice, or a reviewer already sent it back.
    if ((await findProposal(tx, id, withPeople)).stage !== "draft") throw new HttpError(409, ReviewMessages.NO_LONGER_IN_REVIEW);
  });
}
