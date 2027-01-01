import type { Me } from "@/contracts/account";
import { BLOCK_KEYS, type BlockKey, type DraftContent, type Facts } from "@/contracts/draft";
import { sectionPieces, toTemplate } from "@/contracts/section";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { Prisma, type Proposal } from "@/generated/prisma/client";
import { DraftMessages } from "@/messages/draft";
import { findProposal } from "@/repository/proposal";
import { findNumbers } from "@/services/drafting/numbers";
import { toForm } from "@/services/drafting/run";
import { assertCanReword } from "@/services/proposal/access";
import { inTurnOrder } from "@/services/review/utils";

/** template: the whole new section. Ones made before sections were rewritten whole hold `value`, Claude's part alone. */
export type Suggestion = { key: string; section: BlockKey; template?: string; value?: string | { needs: string; goals: string } | null; instruction: string };

/** The draft as it would be with this section's text replaced. */
export const withText = (content: DraftContent, key: BlockKey, template: string): DraftContent => ({ ...content, texts: { ...content.texts, [key]: template } });

/** The whole section a waiting suggestion offers. */
export const offered = (facts: Facts, content: DraftContent, { section, template, value }: Suggestion) =>
  template ?? toTemplate(sectionPieces(facts, { ...content, [section]: value }, section));

export const NOTHING = Prisma.DbNull;
const withPeople = { owner: { select: { name: true } }, reviewers: inTurnOrder };

export const find = (db: Db, id: unknown) => findProposal(db, id, withPeople);

/** For changes to the wording; see assertCanReword. */
export async function changeable(db: Db, id: unknown, user: Me) {
  const proposal = await find(db, id);
  assertCanReword(user, proposal);
  return proposal;
}

export const factsOf = (proposal: Proposal & { owner: { name: string } }): Facts => ({ ...toForm(proposal), ownerName: proposal.owner.name });

/** Whether the private budget shows anywhere the client would read, apart from the price and timeline. */
export function budgetShown(proposal: Proposal & { owner: { name: string } }, content: DraftContent | null, suggestion: Suggestion | null) {
  if (!content || !proposal.budgetUsd) return false;
  const budget = new Set(findNumbers(proposal.budgetUsd).map((n) => n.key));
  const facts = factsOf(proposal);
  const versions = [content, ...(suggestion ? [withText(content, suggestion.section, offered(facts, content, suggestion))] : [])];
  const text = versions
    .flatMap((version) => BLOCK_KEYS.flatMap((key) => sectionPieces(facts, version, key)))
    // The price and timeline themselves are the form's; the wording around them is checked.
    .map((piece) => (piece.slot === "price" || piece.slot === "timeline" ? "\n" : piece.text))
    .join("");
  return findNumbers(text).some((n) => budget.has(n.key));
}

/** Why the claim failed; returns quietly for the same click arriving twice. */
export async function explain(db: Db, proposalId: string, runKey: string) {
  const row = await db.draft.findUnique({ where: { proposalId } });
  if (row?.runKey === runKey) return;
  if (row?.suggestion) throw new HttpError(409, DraftMessages.SUGGESTION_WAITING);
  if (row?.status === "drafting") throw new HttpError(409, DraftMessages.ALREADY_WORKING);
  if (row?.content) throw new HttpError(409, DraftMessages.ALREADY_DRAFTED);
  throw new HttpError(409, DraftMessages.DRAFT_FIRST);
}
