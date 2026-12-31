import type { Db } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { ProposalMessages } from "@/messages/proposal";
import { SendingMessages } from "@/messages/sending";

/** Why the proposal may not be sent, or null. Sending calls this in the transaction that marks it Sending. */
export async function sendProblem(db: Db | Prisma.TransactionClient, proposalId: string): Promise<string | null> {
  const proposal = await db.proposal.findUnique({ where: { id: proposalId }, include: { reviewers: true } });
  if (!proposal) return ProposalMessages.NOT_FOUND;
  const { stage, archivedAt, linkOffAt, version, ownerId, reviewers } = proposal;
  if (archivedAt) return ProposalMessages.ARCHIVED;
  // A failed or already-delivered send may be retried or resent: any change would have returned it to Draft.
  if (stage !== "approved" && stage !== "failed" && stage !== "delivered") return SendingMessages.ONLY_APPROVED_OR_SENT;
  // The email would carry a dead link.
  if (linkOffAt) return SendingMessages.LINK_OFF;
  if (!reviewers.length) return SendingMessages.NO_REVIEWERS;
  if (reviewers.some((r) => r.userId === ownerId)) return SendingMessages.OWNER_IS_REVIEWER;
  if (reviewers.some((r) => r.approvedVersion !== version)) return SendingMessages.NOT_ALL_APPROVED;
  return null;
}
