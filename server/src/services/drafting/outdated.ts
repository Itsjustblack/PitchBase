import { BLOCK_KEYS, hasApproach, type DraftContent } from "@/contracts/draft";
import { ProposalForm } from "@/contracts/proposal";
import { COPIED } from "@/contracts/section";

/** The section that rewords each form field. */
const REWORDS = { needs: "introduction", goals: "introduction", scope: "scope", services: "deliverables" } as const;
/** A change to one of these can make the recommended approach wrong. */
const AFFECTS_APPROACH: (keyof ProposalForm)[] = ["needs", "goals", "scope", "services", "timeline", "price", "company", "clientName"];

const unlock = (text: string, label: string, value: string) =>
  text.replaceAll(/\{\{([^{}|]+)\|([^{}]*)\}\}/g, (slot, name: string, phrase: string) => (name === label && !value.toLowerCase().includes(phrase.toLowerCase()) ? phrase : slot));

/** After a form change: wording that may now be wrong goes back to the form text, with no Claude call. */
export function outdated(content: DraftContent, before: ProposalForm, after: ProposalForm, changed: (keyof ProposalForm)[]) {
  const oldNames = (["company", "clientName"] as const).filter((field) => changed.includes(field)).map((field) => before[field]);
  const sources = new Set<string | undefined>(changed.map((field) => REWORDS[field as keyof typeof REWORDS]));
  const dropped = BLOCK_KEYS.filter((key) => {
    // An approach has no form text to fall back on, so the salesperson checks it instead.
    if (key === "approach") return false;
    const part = content.texts?.[key] ?? (key === "introduction" || key === "scope" || key === "deliverables" ? content[key] : null);
    if (!part) return false;
    return sources.has(key) || oldNames.some((name) => JSON.stringify(part).includes(name));
  });
  const next: DraftContent = { ...content, ...(content.texts && { texts: { ...content.texts } }) };
  for (const key of dropped) {
    delete next.texts?.[key];
    if (key === "introduction" || key === "scope" || key === "deliverables") next[key] = null;
  }
  // A phrase the form no longer holds is unlocked, or nobody could correct it by hand.
  for (const key of BLOCK_KEYS) {
    const text = next.texts?.[key];
    if (text) next.texts![key] = (["needs", "goals", "scope", "services"] as const).reduce((t, field) => unlock(t, COPIED[field], after[field]), text);
  }
  const checkApproach = hasApproach(content) && changed.some((field) => AFFECTS_APPROACH.includes(field));
  return { content: next, dropped, checkApproach };
}
