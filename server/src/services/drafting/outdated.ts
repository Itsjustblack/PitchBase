import { DraftContent } from "@/contracts/draft";
import { ProposalForm } from "@/contracts/proposal";

/** The section that rewords each form field. */
const REWORDS = { needs: "introduction", goals: "introduction", scope: "scope", services: "deliverables" } as const;
/** A change to one of these can make the recommended approach wrong. */
const AFFECTS_APPROACH: (keyof ProposalForm)[] = ["needs", "goals", "scope", "services", "timeline", "price", "company", "clientName"];

/** After a form change: wording that may now be wrong goes back to the form text (null), with no Claude call. */
export function outdated(content: DraftContent, before: ProposalForm, changed: (keyof ProposalForm)[]) {
  const oldNames = (["company", "clientName"] as const).filter((field) => changed.includes(field)).map((field) => before[field]);
  const sources = new Set(changed.map((field) => REWORDS[field as keyof typeof REWORDS]));
  const dropped = (["introduction", "scope", "deliverables"] as const).filter((section) => {
    const part = content[section];
    if (part === null) return false;
    return sources.has(section) || oldNames.some((name) => JSON.stringify(part).includes(name));
  });
  const next: DraftContent = { ...content };
  for (const section of dropped) next[section] = null;
  // The approach has no form field, so the salesperson is asked to read it instead.
  const checkApproach = !!content.approach && changed.some((field) => AFFECTS_APPROACH.includes(field));
  return { content: next, dropped, checkApproach };
}
