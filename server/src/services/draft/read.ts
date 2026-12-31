import type { Me } from "@/contracts/account";
import { RETRY_AFTER_MS, type Draft, type DraftContent, type Section } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { sentName } from "@/services/client-link/utils";
import { budgetShown, find, type Suggestion } from "@/services/draft/utils";
import { canOpenInFull } from "@/services/proposal/access";

export async function readDraft(db: Db, user: Me, id: unknown): Promise<Draft> {
  const proposal = await find(db, id);
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const [row, calls] = await Promise.all([
    db.draft.findUnique({ where: { proposalId: proposal.id } }),
    db.aiCall.findMany({ where: { proposalId: proposal.id }, select: { costUsd: true, inputTokens: true, outputTokens: true } }),
  ]);
  const content = (row?.content ?? null) as DraftContent | null;
  const suggestion = (row?.suggestion ?? null) as Suggestion | null;
  const status = row?.status ?? "none";
  return {
    preparedBy: (await sentName(db, proposal)) ?? proposal.owner.name,
    status,
    stale: status === "drafting" && row!.startedAt.getTime() < Date.now() - RETRY_AFTER_MS,
    section: (row?.section ?? null) as Section | null,
    error: row?.error ?? "",
    version: proposal.version,
    checkApproach: row?.checkApproach ?? false,
    content,
    suggestion: suggestion && { key: suggestion.key, section: suggestion.section, value: suggestion.value },
    costUsd: calls.some((c) => c.costUsd === null) ? null : calls.reduce((sum, c) => sum + c.costUsd!, 0),
    tokens: calls.reduce((sum, c) => sum + c.inputTokens + c.outputTokens, 0),
    budgetShown: budgetShown(proposal, content, suggestion),
  };
}
