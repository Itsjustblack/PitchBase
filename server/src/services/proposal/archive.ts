import { RETRY_AFTER_MS } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { logActivity } from "@/repository/activity";
import { findProposal, holdProposal } from "@/repository/proposal";
import { withOwner } from "@/services/proposal/utils";

export async function archiveProposal(db: Db, actorId: string, proposalId: unknown) {
  const { id } = await findProposal(db, proposalId, withOwner);
  await db.$transaction(async (tx) => {
    await holdProposal(tx, id);
    // A run older than this was cut off, and must not block for ever.
    const running = { status: "drafting" as const, startedAt: { gt: new Date(Date.now() - RETRY_AFTER_MS) } };
    const where = { id, archivedAt: null, stage: { not: "sending" as const }, NOT: { draft: { is: running } } };
    const { count } = await tx.proposal.updateMany({ where, data: { archivedAt: new Date() } });
    if (count) return logActivity(tx, { actorId, action: "proposal_archived", proposalId: id });
    const now = await tx.proposal.findUniqueOrThrow({ where: { id } });
    // Pressed twice: already archived.
    if (!now.archivedAt) throw new HttpError(409, now.stage === "sending" ? ProposalMessages.BEING_SENT : ProposalMessages.STILL_WRITING_ARCHIVE);
  });
}
