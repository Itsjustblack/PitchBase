import { formatUsd, longDate, type ProposalForm } from "./proposal";

export const SECTIONS = ["introduction", "scope", "approach", "deliverables"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_LABELS: Record<Section, string> = { introduction: "Introduction", scope: "Project scope", approach: "Recommended approach", deliverables: "Deliverables" };

export const MAX_INSTRUCTION = 500;
/** The longest passage that can be highlighted for a rewrite. */
export const MAX_QUOTE = 2000;
/** How long a draft may run before Retry is offered. */
export const RETRY_AFTER_MS = 2 * 60_000;


/** Only Claude's wording is stored. null means "show the form as typed", so form changes need no Claude call. */
export type DraftContent = {
  introduction: { needs: string; goals: string } | null;
  scope: string | null;
  /** null: it failed the number check, so offer Retry. */
  approach: string | null;
  deliverables: string | null;
  /** Set only by hand; Claude never writes or reads these. */
  timeline?: Around;
  pricing?: Around;
  nextSteps?: string;
};
type Around = { lead: string; after: string };

export const introText = ({ needs, goals }: NonNullable<DraftContent["introduction"]>) => `${needs}\n\n${goals}`;

export const PART_LABELS = { ...SECTION_LABELS, timeline: "Timeline", pricing: "Pricing", nextSteps: "Next steps" };

/** Reply of GET /api/proposals/:id/draft. */
export type Draft = {
  /** The name the client reads; after an assign it stays the sender's. */
  preparedBy: string;
  status: "none" | "drafting" | "ready" | "failed";
  /** Drafting for so long that Retry is offered. */
  stale: boolean;
  /** The section being regenerated; null for the whole draft. */
  section: Section | null;
  error: string;
  content: DraftContent | null;
  suggestion: { key: string; section: Section; value: DraftContent[Section] } | null;
  /** The proposal's version number when this was read; a save sends it back. */
  version: number;
  /** The form changed under Claude's recommended approach. */
  checkApproach: boolean;
  costUsd: number | null;
  tokens: number;
  budgetShown: boolean;
};

/** grouped: this heading sits under a group, so it is shown subordinate to it. */
export type Block = { key: Section | "timeline" | "pricing" | "next_steps"; group?: string; grouped?: boolean; heading: string; lead: string; body: string; after: string };
type Facts = ProposalForm & { ownerName: string };

/** The goals close a sentence. A list starts on its own line and takes no full stop. */
function closeSentence(goals: string) {
  const end = goals.trimEnd();
  const last = end.slice(end.lastIndexOf("\n") + 1);
  const stop = /[.!?]$/.test(end) || last.startsWith("- ") ? "" : ".";
  return `${end.startsWith("- ") ? "\n" : " "}${end}${stop}`;
}

/** The proposal as the client sees it (assets/proposal-template.md). Facts come from the form, never from Claude. */
export function proposalDocument(form: Facts, content: DraftContent) {
  const needs = content.introduction?.needs ?? form.needs;
  const goals = content.introduction?.goals ?? form.goals;
  const blocks: Block[] = [
    {
      key: "introduction",
      heading: "1. Introduction",
      lead: `Thank you for taking the time to speak with us. Based on our recent conversation, we have put together this customized proposal to help ${form.company} address the following needs:`,
      body: needs,
      after: `We are excited about the opportunity to support you and believe this solution will help${closeSentence(goals)}`,
    },
    { key: "scope", group: "2. Proposed Solution", grouped: true, heading: "Project Scope", lead: `Here is a high-level overview of what we are proposing for ${form.clientName}.`, body: content.scope ?? form.scope, after: "" },
    {
      key: "approach",
      grouped: true,
      heading: "Recommended Approach",
      lead: "",
      body: content.approach ?? "",
      after: "This approach has been designed to create impact while staying practical for your current systems, team capacity, and goals.",
    },
    { key: "deliverables", heading: "3. Deliverables", lead: "You can expect the following key deliverables:", body: content.deliverables ?? form.services, after: "" },
    {
      key: "timeline",
      heading: "4. Timeline",
      lead: content.timeline?.lead ?? "We estimate this project can be completed within:",
      body: form.timeline,
      after: content.timeline?.after ?? "This includes implementation, testing, and feedback iteration.",
    },
    {
      key: "pricing",
      heading: "5. Pricing",
      lead: content.pricing?.lead ?? "The estimated cost for this engagement is:",
      body: formatUsd(form.price),
      after: content.pricing?.after ?? "If your needs change during the project, we will work with you to adjust the scope and pricing.",
    },
    {
      key: "next_steps",
      heading: "6. Next Steps",
      lead: "",
      body: content.nextSteps ?? "If you are happy with this proposal, we will send over an agreement to formalize the engagement and start the project. You can reach us with any questions.",
      after: `Looking forward to working together.\n\nWarm regards,\n\n${form.ownerName}\n\nPitch Base`,
    },
  ];
  return { title: `Proposal for ${form.clientName}`, preparedBy: `Prepared by ${form.ownerName}`, date: `Date: ${longDate(form.callDate)}`, blocks };
}
