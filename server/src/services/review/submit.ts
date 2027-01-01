import { z } from "zod";
import type { Me } from "@/contracts/account";
import { hasApproach, type DraftContent } from "@/contracts/draft";
import { HttpError, read } from "@/core/errors";
import { DraftMessages } from "@/messages/draft";
import { ReviewMessages } from "@/messages/review";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived, assertOwner, notArchived } from "@/services/proposal/access";
import { versionSchema } from "@/services/proposal/save-change";
import { joinedAdmin, tell, withPeople, type Reviewed, type ReviewDeps } from "@/services/review/people";
import { settleDraft } from "@/services/review/utils";

// Only the server checks this body; reviewerIds are in the order the reviewers take turns.
const submitSchema = versionSchema.extend({
  reviewerIds: z
    .array(z.uuid())
    .min(1, "Choose at least one reviewer")
    .max(10, "Choose at most 10 reviewers")
    .refine((ids) => new Set(ids).size === ids.length, "Choose each reviewer once"),
});

/** Sends a Draft for review. Everyone approves afresh, so no old approval covers new text. */
export async function submitForReview(deps: ReviewDeps, user: Me, proposalId: string, input: unknown) {
  const { db } = deps;
  const { version, reviewerIds } = read(submitSchema, input);
  const proposal = await findProposal(db, proposalId, withPeople);
  assertOwner(user, proposal);
  assertNotArchived(proposal);
  const { id, company } = proposal;
  const sameClick = (p: Reviewed) => p.stage === "in_review" && p.version === version && p.reviewers.map((r) => r.userId).join() === reviewerIds.join();
  if (sameClick(proposal)) return;
  if (proposal.stage !== "draft") throw new HttpError(409, ReviewMessages.ONLY_DRAFT_CAN_BE_SUBMITTED);
  const able = await db.user.count({ where: { id: { in: reviewerIds, not: user.id }, ...joinedAdmin } });
  if (able !== reviewerIds.length) throw new HttpError(400, ReviewMessages.BAD_REVIEWERS);

  const submittedAt = new Date();
  const submitted = await db.$transaction(async (tx) => {
    const { count } = await tx.proposal.updateMany({
      where: { id, version, ownerId: user.id, stage: "draft", ...notArchived },
      data: { stage: "in_review", submittedAt, reviewTurnId: null, approvedAt: null },
    });
    if (!count) {
      if (sameClick(await findProposal(tx, id, withPeople))) return false;
      throw new HttpError(409, ReviewMessages.STALE);
    }
    const draft = await settleDraft(tx, id);
    const content = draft?.content as DraftContent | null | undefined;
    if (!content) throw new HttpError(409, DraftMessages.DRAFT_FIRST);
    if (!hasApproach(content)) throw new HttpError(409, ReviewMessages.APPROACH_MISSING);
    if (draft!.checkApproach) throw new HttpError(409, ReviewMessages.CHECK_APPROACH_FIRST);
    await tx.reviewer.deleteMany({ where: { proposalId: id } });
    await tx.reviewer.createMany({ data: reviewerIds.map((userId, position) => ({ proposalId: id, userId, position })) });
    await logActivity(tx, { actorId: user.id, action: "submitted_for_review", proposalId: id });
    return true;
  });
  if (submitted) {
    // The others are told when it reaches them; before that they could not approve it.
    await tell(deps, reviewerIds.slice(0, 1), { eventKey: `tagged:${id}:${submittedAt.getTime()}`, message: `${user.name} asks you to approve the proposal for ${company}`, path: `/proposals/${id}` });
  }
}
