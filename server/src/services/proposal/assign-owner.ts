import { z } from "zod";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { logActivity } from "@/repository/activity";
import { findProposal, latestEmail } from "@/repository/proposal";
import { assertNotArchived, notArchived } from "@/services/proposal/access";
import { withOwner, worker } from "@/services/proposal/utils";

// Only the server checks this body; the browser never posts against it.
const assignSchema = z.object({ ownerId: z.uuid("Choose a salesperson") });

export async function assignOwner(db: Db, actorId: string, proposalId: unknown, body: unknown) {
  const { ownerId } = read(assignSchema, body);
  const proposal = await findProposal(db, proposalId, withOwner);
  assertNotArchived(proposal);
  const { id } = proposal;
  const next = await db.user.findFirst({ where: { id: ownerId, ...worker } });
  if (!next) throw new HttpError(400, ProposalMessages.CHOOSE_SALESPERSON);
  await db.$transaction(async (tx) => {
    // The client would see another name, so this is a new version and earlier approvals no longer count.
    const data = { ownerId, version: { increment: 1 }, reviewTurnId: null };
    const { count } = await tx.proposal.updateMany({ where: { id, ...notArchived, stage: { not: "sending" }, owner: { NOT: worker } }, data });
    if (!count) {
      const sending = (await tx.proposal.findUniqueOrThrow({ where: { id } })).stage === "sending";
      throw new HttpError(409, sending ? ProposalMessages.BEING_SENT : ProposalMessages.OWNER_STILL_ACTIVE);
    }
    // A send still unconfirmed is not reset: the new owner or an admin must still say which way it went.
    const unresolved = (await latestEmail(tx, id))?.status === "unconfirmed";
    const unsent = { in: (unresolved ? ["in_review", "approved"] : ["in_review", "approved", "failed"]) as ("in_review" | "approved" | "failed")[] };
    await tx.proposal.updateMany({ where: { id, stage: unsent }, data: { stage: "draft", approvedAt: null } });
    // Nobody approves their own proposal.
    await tx.reviewer.deleteMany({ where: { proposalId: id, userId: ownerId } });
    await logActivity(tx, { actorId, action: "proposal_assigned", proposalId: id, detail: `to ${next.name}` });
  });
}
