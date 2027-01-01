import type { Me } from "@/contracts/account";
import { MAX_REVIEW_COMMENT } from "@/contracts/edit";
import { text } from "@/contracts/proposal";
import { HttpError, read } from "@/core/errors";
import { ReviewMessages } from "@/messages/review";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertReviewer, notArchived } from "@/services/proposal/access";
import { versionSchema } from "@/services/proposal/save-change";
import { assertTurn, tell, withPeople, type ReviewDeps } from "@/services/review/people";
import { currentReviewer, settleDraft } from "@/services/review/utils";

// Only the server checks this body; the browser never posts against it.
const approveSchema = versionSchema.extend({ comment: text(MAX_REVIEW_COMMENT).default("") });

export async function approveProposal(deps: ReviewDeps, user: Me, proposalId: string, input: unknown) {
  const { db } = deps;
  const { version, comment } = read(approveSchema, input);
  const proposal = await findProposal(db, proposalId, withPeople);
  assertReviewer(user, proposal);
  const { id, company, ownerId } = proposal;

  const done = await db.$transaction(async (tx) => {
    // Holds the row, so approvals and saves take turns; an old version matches nothing.
    const { count } = await tx.proposal.updateMany({ where: { id, version, ...notArchived }, data: { updatedAt: new Date() } });
    if (!count) throw new HttpError(409, ReviewMessages.STALE);
    const now = await findProposal(tx, id, withPeople);
    assertReviewer(user, now);
    const mine = now.reviewers.find((r) => r.userId === user.id)!;
    // Pressed twice: the first press already counted.
    if (mine.approvedVersion === version && (now.stage === "in_review" || now.stage === "approved")) return null;
    if (now.stage !== "in_review") throw new HttpError(409, ReviewMessages.NOT_IN_REVIEW);
    assertTurn(user, now);
    await settleDraft(tx, id);
    await tx.reviewer.update({ where: { proposalId_userId: { proposalId: id, userId: user.id } }, data: { approvedVersion: version } });
    mine.approvedVersion = version;
    const next = currentReviewer(now);
    if (!next) await tx.proposal.update({ where: { id }, data: { stage: "approved", approvedAt: new Date() } });
    await logActivity(tx, { actorId: user.id, action: "review_approved", proposalId: id, detail: comment });
    return { next, round: now.submittedAt!.getTime() };
  });

  if (done) {
    const { next, round } = done;
    const path = `/proposals/${id}` as const;
    const approved = next ? `${user.name} approved the proposal for ${company}` : `The proposal for ${company} is approved by every reviewer`;
    await Promise.all([
      tell(deps, [ownerId], { eventKey: `approved:${id}:${user.id}:${version}:${round}`, message: approved, path }),
      next && tell(deps, [next], { eventKey: `turn:${id}:${next}:${version}:${round}`, message: `The proposal for ${company} is pending your approval`, path }),
    ]);
  }
}
