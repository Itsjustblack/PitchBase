import { RETRY_AFTER_MS } from "@/contracts/draft";
import { type VersionChange } from "@/contracts/edit";
import { type Stage } from "@/contracts/proposal";
import { notArchived } from "@/services/proposal/access";
import { logActivity, type Action } from "@/repository/activity";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { Prisma, type Proposal } from "@/generated/prisma/client";
import { z } from "zod";
import { DraftMessages } from "@/messages/draft";
import { ProposalMessages } from "@/messages/proposal";

/** version is the number the person was looking at. */
export const versionSchema = z.object({ version: z.number().int() });

type Version = { proposalId: string; number: number; actorId: string; comment?: string; changes: VersionChange[] };
export const saveVersion = (tx: Prisma.TransactionClient, data: Version) => tx.proposalVersion.create({ data });

/** A change voids every approval and returns to Draft; in review it stays, and the reviewer keeps the turn. */
export function afterChange(stage: Stage, actorId: string) {
  const inReview = stage === "in_review";
  return { stage: inReview ? stage : ("draft" as const), reviewTurnId: inReview ? actorId : null, approvedAt: null, version: { increment: 1 } };
}

type Change = {
  /** The row as read; the caller has checked assertCanChange on it. */
  proposal: Proposal;
  /** The number the person was looking at. */
  version: number;
  actorId: string;
  action: Action;
  detail?: string;
  comment?: string;
  changes: VersionChange[];
  data?: Prisma.ProposalUpdateManyMutationInput;
  draft?: Prisma.DraftUpdateInput;
  /** The waiting suggestion this change keeps. */
  keeping?: string;
};

/** The one path for every change: version check, version and log in one transaction. */
export async function saveChange(db: Db, change: Change) {
  const { proposal, version, actorId, action, detail, comment, changes, data, keeping } = change;
  const { id, ownerId, stage } = proposal;
  await db.$transaction(async (tx) => {
    // One conditional update: an old number, or a proposal that moved on, changes nothing.
    const { count } = await tx.proposal.updateMany({
      where: { id, version, ownerId, stage, ...notArchived },
      // Only a reviewer saves in review.
      data: { ...data, ...afterChange(stage, actorId) },
    });
    if (!count) throw new HttpError(409, ProposalMessages.STALE_EDIT);
    const draft = await tx.draft.findUnique({ where: { proposalId: id } });
    if (draft) {
      const running = draft.status === "drafting";
      if (running && draft.startedAt.getTime() > Date.now() - RETRY_AFTER_MS) throw new HttpError(409, ProposalMessages.STILL_WRITING_SAVE);
      const waiting = draft.suggestion as { key: string } | null;
      if (waiting && waiting.key !== keeping) throw new HttpError(409, ProposalMessages.SUGGESTION_WAITING_SAVE);
      if (keeping && !waiting) throw new HttpError(409, ProposalMessages.SUGGESTION_GONE);
      // A run that took too long is stopped, so its late reply cannot land on top.
      const stopped = running ? { status: draft.content ? ("ready" as const) : ("failed" as const), error: DraftMessages.STOPPED_PROPOSAL_CHANGED } : {};
      await tx.draft.update({ where: { proposalId: id }, data: { ...stopped, ...change.draft } });
    }
    await saveVersion(tx, { proposalId: id, number: version + 1, actorId, comment, changes });
    await logActivity(tx, { actorId, action, proposalId: id, detail });
  });
}
