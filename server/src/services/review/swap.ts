import { z } from "zod";
import type { Me } from "@/contracts/account";
import { HttpError, read } from "@/core/errors";
import { ReviewMessages } from "@/messages/review";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived, assertOwner, notArchived } from "@/services/proposal/access";
import { joinedAdmin, tell, withPeople, type ReviewDeps } from "@/services/review/people";

// Only the server checks this body; it replaces a reviewer who can no longer approve.
const swapSchema = z.object({ from: z.uuid(), to: z.uuid("Choose an admin") });

/** Puts another admin in the turn of a reviewer who is revoked or no longer an admin. */
export async function swapReviewer(deps: ReviewDeps, user: Me, proposalId: string, input: unknown) {
  const { db } = deps;
  const { from, to } = read(swapSchema, input);
  const proposal = await findProposal(db, proposalId, withPeople);
  assertOwner(user, proposal);
  assertNotArchived(proposal);
  const { id, company } = proposal;
  const old = proposal.reviewers.find((r) => r.userId === from);
  const tagged = proposal.reviewers.some((r) => r.userId === to);
  // Pressed twice: already swapped.
  if (!old && tagged) return;
  if (proposal.stage !== "in_review" || !old) throw new HttpError(409, ReviewMessages.CANNOT_SWAP);
  if (old.user.role === "admin" && old.user.status === "joined") throw new HttpError(409, ReviewMessages.SWAP_ONLY_UNABLE);
  const next = await db.user.findFirst({ where: { id: to, ...joinedAdmin } });
  if (!next || to === user.id || tagged) throw new HttpError(400, ReviewMessages.CHOOSE_ANOTHER_ADMIN);

  await db.$transaction(async (tx) => {
    const { count } = await tx.proposal.updateMany({ where: { id, stage: "in_review", ...notArchived }, data: { updatedAt: new Date() } });
    if (!count) throw new HttpError(409, ReviewMessages.STALE);
    const { count: removed } = await tx.reviewer.deleteMany({ where: { proposalId: id, userId: from } });
    if (!removed) return;
    await tx.reviewer.create({ data: { proposalId: id, userId: to, position: old.position } });
    await logActivity(tx, { actorId: user.id, action: "reviewer_swapped", proposalId: id, detail: `${old.user.name} to ${next.name}` });
  });
  await tell(deps, [to], {
    eventKey: `tagged:${id}:${proposal.submittedAt!.getTime()}`,
    message: `${user.name} asks you to review the proposal for ${company}`,
    path: `/proposals/${id}`,
  });
}
