import { type Me } from "@/contracts/account";
import { EDITABLE_STAGES } from "@/contracts/edit";
import { type Stage } from "@/contracts/proposal";
import { HttpError } from "@/core/errors";
import { currentReviewer } from "@/services/review/utils";
import { ProposalMessages } from "@/messages/proposal";
import { ReviewMessages } from "@/messages/review";
import { SendingMessages } from "@/messages/sending";

type Tagged = { reviewers: { userId: string }[] };

/** Who may see everything about a proposal (spec, Roles). */
export function canOpenInFull(user: Me, proposal: { ownerId: string; archivedAt: Date | null }) {
  // Archived: only those who may restore it.
  if (proposal.archivedAt) return canRestore(user, proposal);
  // Reviewers are admins, so being tagged opens nothing more.
  return user.role === "admin" || proposal.ownerId === user.id;
}

/** An owner who is no longer a salesperson does not count. */
const isOwner = (user: Me, proposal: { ownerId: string }) => user.role === "salesperson" && proposal.ownerId === user.id;

/** Admins restore any proposal, salespeople their own. */
export function canRestore(user: Me, proposal: { ownerId: string }) {
  return user.role === "admin" || isOwner(user, proposal);
}

export function assertOwner(user: Me, proposal: { ownerId: string }, message: string = ProposalMessages.ONLY_OWNER) {
  if (!isOwner(user, proposal)) throw new HttpError(403, message);
}

/** Settling an unconfirmed send: the owner or an admin. */
export function assertCanSettle(user: Me, proposal: { ownerId: string }) {
  if (user.role !== "admin" && !isOwner(user, proposal)) throw new HttpError(403, SendingMessages.ONLY_OWNER_OR_ADMIN_CAN_SETTLE);
}

/** Only a tagged admin, and never on their own proposal. */
export function assertReviewer(user: Me, proposal: { ownerId: string; archivedAt: Date | null } & Tagged) {
  const tagged = proposal.reviewers.some((r) => r.userId === user.id);
  if (user.role !== "admin" || proposal.ownerId === user.id || !tagged) throw new HttpError(403, ReviewMessages.NOT_A_REVIEWER);
  assertNotArchived(proposal);
}

/** Every change to a proposal calls this, and puts notArchived in its update's where. */
export function assertNotArchived(proposal: { archivedAt: Date | null }) {
  if (proposal.archivedAt) throw new HttpError(409, ProposalMessages.ARCHIVED);
}
export const notArchived = { archivedAt: null };

/** Who may change a proposal's form or material now (spec, Stages): the owner, never in review. */
export function assertCanChange(user: Me, proposal: { ownerId: string; stage: Stage; archivedAt: Date | null }) {
  assertOwner(user, proposal, ProposalMessages.CANNOT_CHANGE);
  assertNotArchived(proposal);
  if (!EDITABLE_STAGES.includes(proposal.stage)) throw new HttpError(409, ProposalMessages.LOCKED_AT_STAGE);
}

type Reworded = Parameters<typeof assertCanChange>[1] & Parameters<typeof currentReviewer>[0];

/** Who may change the wording: in review only the current reviewer, otherwise as assertCanChange. */
export function assertCanReword(user: Me, proposal: Reworded) {
  const reviewer = user.role === "admin" && proposal.reviewers.some((r) => r.userId === user.id);
  if (reviewer && proposal.ownerId !== user.id && proposal.stage !== "in_review") {
    throw new HttpError(409, ProposalMessages.NO_LONGER_IN_REVIEW_UNSAVED);
  }
  if (proposal.stage !== "in_review" || proposal.ownerId === user.id) return assertCanChange(user, proposal);
  if (user.role !== "admin" || currentReviewer(proposal) !== user.id) {
    throw new HttpError(403, ProposalMessages.IN_REVIEW_NOT_YOUR_TURN);
  }
  assertNotArchived(proposal);
}
