import type { Me } from "@/contracts/account";
import type { Review } from "@/contracts/review";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { findProposal } from "@/repository/proposal";
import type { Action } from "@/repository/activity";
import { canOpenInFull } from "@/services/proposal/access";
import { withPeople } from "@/services/review/people";
import { currentReviewer } from "@/services/review/utils";

const EVENTS: Action[] = ["submitted_for_review", "review_approved", "changes_requested", "review_withdrawn", "reviewer_swapped"];

export async function getReview(db: Db, user: Me, proposalId: string): Promise<Review> {
  const proposal = await findProposal(db, proposalId, withPeople);
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const { id, version, stage, approvedAt, createdAt } = proposal;
  const events = await db.activityEntry.findMany({ where: { proposalId: id, action: { in: EVENTS } }, include: { actor: { select: { name: true } } }, orderBy: { at: "desc" } });
  return {
    version,
    currentId: stage === "in_review" ? currentReviewer(proposal) : null,
    reviewers: proposal.reviewers.map(({ userId, approvedVersion, user }) => ({
      id: userId,
      name: user.name,
      approved: approvedVersion === version,
      able: user.role === "admin" && user.status === "joined",
    })),
    events: events.map(({ id, at, actor, action, detail }) => ({ id, at: at.toISOString(), by: actor.name, action, detail })),
    approvedAfterMs: approvedAt && approvedAt.getTime() - createdAt.getTime(),
  };
}
