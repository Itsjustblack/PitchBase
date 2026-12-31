import type { Me } from "@/contracts/account";
import { introText, proposalDocument, type DraftContent, type Section } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { Prisma, type Proposal } from "@/generated/prisma/client";
import { DraftMessages } from "@/messages/draft";
import { findProposal } from "@/repository/proposal";
import { findNumbers } from "@/services/drafting/numbers";
import { toForm } from "@/services/drafting/run";
import { assertCanReword } from "@/services/proposal/access";
import { inTurnOrder } from "@/services/review/utils";

export type Suggestion = { key: string; section: Section; value: DraftContent[Section]; instruction: string };

export type Part = string | NonNullable<DraftContent["introduction"]> | { lead: string; after: string };

export const NOTHING = Prisma.DbNull;
const withPeople = { owner: { select: { name: true } }, reviewers: inTurnOrder };

export const find = (db: Db, id: unknown) => findProposal(db, id, withPeople);

/** For changes to the wording; see assertCanReword. */
export async function changeable(db: Db, id: unknown, user: Me) {
  const proposal = await find(db, id);
  assertCanReword(user, proposal);
  return proposal;
}

/** Two-part text is joined by name: the database does not keep the order it was saved in. */
export function asText(value: Part | null | undefined) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return "needs" in value ? introText(value) : `${value.lead}\n\n${value.after}`;
}

/** Whether the private budget shows anywhere the client would read, apart from the price and timeline. */
export function budgetShown(proposal: Proposal & { owner: { name: string } }, content: DraftContent | null, suggestion: Suggestion | null) {
  if (!content || !proposal.budgetUsd) return false;
  const budget = new Set(findNumbers(proposal.budgetUsd).map((n) => n.key));
  const versions = [content, ...(suggestion ? [{ ...content, [suggestion.section]: suggestion.value }] : [])];
  const facts = { ...toForm(proposal), ownerName: proposal.owner.name };
  const text = versions
    .flatMap((version) => proposalDocument(facts, version).blocks)
    // The price and timeline themselves are the form's; the wording around them is checked.
    .map((block) => [block.lead, block.key === "pricing" || block.key === "timeline" ? "" : block.body, block.after].join("\n"))
    .join("\n");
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
