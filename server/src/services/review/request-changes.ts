import { z } from "zod";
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

// Only the server checks this body; the browser never posts against it.
const requestChangesSchema = versionSchema.extend({ comment: text(MAX_REVIEW_COMMENT).pipe(z.string().min(1, "Say what needs to change")) });

export async function requestChanges(deps: ReviewDeps, user: Me, proposalId: string, input: unknown) {
  const { db } = deps;
  const { version, comment } = read(requestChangesSchema, input);
  const proposal = await findProposal(db, proposalId, withPeople);
  assertReviewer(user, proposal);
  const { id, company, ownerId } = proposal;

  await db.$transaction(async (tx) => {
    const { count } = await tx.proposal.updateMany({ where: { id, version, stage: "in_review", ...notArchived }, data: { stage: "draft" } });
    if (!count) throw new HttpError(409, ReviewMessages.STALE);
    // A refusal here undoes the update above.
    assertTurn(user, await findProposal(tx, id, withPeople));
    await logActivity(tx, { actorId: user.id, action: "changes_requested", proposalId: id, detail: comment });
  });
  await tell(deps, [ownerId], {
    eventKey: `changes:${id}:${proposal.submittedAt!.getTime()}`,
    message: `${user.name} requested changes to the proposal for ${company}`,
    path: `/proposals/${id}`,
  });
}
