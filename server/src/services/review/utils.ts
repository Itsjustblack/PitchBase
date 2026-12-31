import { RETRY_AFTER_MS } from "@/contracts/draft";
import { HttpError } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { DraftMessages } from "@/messages/draft";
import { ReviewMessages } from "@/messages/review";

/** Include this wherever turns or access are judged. */
export const inTurnOrder = { orderBy: { position: "asc" } } as const;

type Turns = { version: number; reviewTurnId: string | null; reviewers: { userId: string; approvedVersion: number | null }[] };

/** Whoever last changed the text keeps the turn until they approve; otherwise the first tagged who has not approved this version. */
export function currentReviewer({ version, reviewTurnId, reviewers }: Turns) {
  const waiting = reviewers.filter((r) => r.approvedVersion !== version);
  return (waiting.find((r) => r.userId === reviewTurnId) ?? waiting[0])?.userId ?? null;
}

/** Refuses while text is still coming or waiting, and stops a run that took too long. */
export async function settleDraft(tx: Prisma.TransactionClient, proposalId: string) {
  const draft = await tx.draft.findUnique({ where: { proposalId } });
  const running = draft?.status === "drafting";
  if (running && draft.startedAt.getTime() > Date.now() - RETRY_AFTER_MS) throw new HttpError(409, ReviewMessages.STILL_WRITING);
  if (draft?.suggestion) throw new HttpError(409, DraftMessages.SUGGESTION_WAITING);
  if (running) await tx.draft.update({ where: { proposalId }, data: { status: draft.content ? "ready" : "failed", error: DraftMessages.STOPPED_TOO_LONG } });
  return draft;
}
