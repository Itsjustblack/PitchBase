import type { Me } from "@/contracts/account";
import { parseSlots, piecesText, RETRY_AFTER_MS, type BlockKey, type Draft, type DraftContent } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { sentName } from "@/services/client-link/utils";
import { budgetShown, factsOf, find, offered, type Suggestion } from "@/services/draft/utils";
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
  const facts = factsOf(proposal);
  return {
    preparedBy: (await sentName(db, proposal)) ?? proposal.owner.name,
    status,
    stale: status === "drafting" && row!.startedAt.getTime() < Date.now() - RETRY_AFTER_MS,
    section: (row?.section ?? null) as BlockKey | null,
    error: row?.error ?? "",
    version: proposal.version,
    checkApproach: row?.checkApproach ?? false,
    content,
    suggestion: content && suggestion && { key: suggestion.key, section: suggestion.section, text: piecesText(parseSlots(offered(facts, content, suggestion), facts)) },
    costUsd: calls.some((c) => c.costUsd === null) ? null : calls.reduce((sum, c) => sum + c.costUsd!, 0),
    tokens: calls.reduce((sum, c) => sum + c.inputTokens + c.outputTokens, 0),
    budgetShown: budgetShown(proposal, content, suggestion),
  };
}
