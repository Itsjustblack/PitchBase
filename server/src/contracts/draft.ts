import { formatUsd, longDate, type ProposalForm } from "./proposal";

export const SECTIONS = ["introduction", "scope", "approach", "deliverables"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_LABELS: Record<Section, string> = { introduction: "Introduction", scope: "Project scope", approach: "Recommended approach", deliverables: "Deliverables" };

export const MAX_INSTRUCTION = 500;
/** The longest passage that can be highlighted for a rewrite. */
export const MAX_QUOTE = 2000;
/** How long a draft may run before Retry is offered. */
export const RETRY_AFTER_MS = 2 * 60_000;

/** null means "show the form as typed", so form changes need no Claude call. */
export type DraftContent = {
  /** Older drafts hold these two here; newer ones hold them whole, in texts. */
  introduction: { needs: string; goals: string } | null;
  scope: string | null;
  /** null: it failed the number check, so offer Retry. */
  approach: string | null;
  deliverables: string | null;
  /** Whole sections rewritten by hand or by Claude, with the form's words in slots; see section.ts. They replace everything else here. */
  texts?: Partial<Record<BlockKey, string>>;
  /** Saved by hand before sections were edited whole. */
  timeline?: Around;
  pricing?: Around;
  nextSteps?: string;
};
type Around = { lead: string; after: string };

/** Every section of the proposal, in order. */
export const BLOCK_KEYS = [...SECTIONS, "timeline", "pricing", "next_steps"] as const;
export type BlockKey = (typeof BLOCK_KEYS)[number];
export const BLOCK_LABELS: Record<BlockKey, string> = { ...SECTION_LABELS, timeline: "Timeline", pricing: "Pricing", next_steps: "Next steps" };

/** Claude's recommended approach can be missing; a whole-section edit or rewrite supplies it. */
export const hasApproach = (content: DraftContent) => !!(content.texts?.approach ?? content.approach);

/** Reply of GET /api/proposals/:id/draft. */
export type Draft = {
  /** The name the client reads; after an assign it stays the sender's. */
  preparedBy: string;
  status: "none" | "drafting" | "ready" | "failed";
  /** Drafting for so long that Retry is offered. */
  stale: boolean;
  /** The section being regenerated; null for the whole draft. */
  section: BlockKey | null;
  error: string;
  content: DraftContent | null;
  /** text: the whole section as it would read if kept. */
  suggestion: { key: string; section: BlockKey; text: string } | null;
  /** The proposal's version number when this was read; a save sends it back. */
  version: number;
  /** The form changed under Claude's recommended approach. */
  checkApproach: boolean;
  costUsd: number | null;
  tokens: number;
  budgetShown: boolean;
};

/** grouped: this heading sits under a group, so it is shown subordinate to it. */
export type Block = { key: BlockKey; group?: string; grouped?: boolean; heading: string; lead: string; body: string; after: string };
export type Facts = ProposalForm & { ownerName: string };

/** Form values that sit in the wording as slots, so they always follow the form. */
export const SLOTS = {
  company: { label: "Company", value: (f: Facts) => f.company },
  clientName: { label: "Client name", value: (f: Facts) => f.clientName },
  salesperson: { label: "Salesperson", value: (f: Facts) => f.ownerName },
  timeline: { label: "Timeline", value: (f: Facts) => f.timeline },
  price: { label: "Price", value: (f: Facts) => formatUsd(f.price) },
};
export type Slot = keyof typeof SLOTS;

/** {{price}} is a form value; {{Services|weekly report}} is a phrase copied from a form field. */
const SLOT = /\{\{([^{}|]+)(?:\|([^{}]*))?\}\}/g;

/** Part of a section. `from` names the form field it came from; such a part is locked. */
export type Piece = { text: string; from?: string; slot?: Slot };

/** Splits saved text into plain parts and locked ones. */
export function parseSlots(template: string, form: Facts): Piece[] {
  const pieces: Piece[] = [];
  let done = 0;
  for (const match of template.matchAll(SLOT)) {
    const [whole, name = "", phrase] = match;
    const slot = Object.hasOwn(SLOTS, name) ? (name as Slot) : undefined;
    if (phrase === undefined && !slot) continue;
    if (match.index > done) pieces.push({ text: template.slice(done, match.index) });
    pieces.push(phrase === undefined ? { text: SLOTS[slot!].value(form), from: SLOTS[slot!].label, slot } : { text: phrase, from: name });
    done = match.index + whole.length;
  }
  if (done < template.length) pieces.push({ text: template.slice(done) });
  return pieces;
}
export const piecesText = (pieces: Piece[]) => pieces.map((p) => p.text).join("");

/** The goals close a sentence. A list starts on its own line and takes no full stop. */
function closeSentence(goals: string) {
  const end = goals.trimEnd();
  const last = end.slice(end.lastIndexOf("\n") + 1);
  const stop = /[.!?]$/.test(end) || last.startsWith("- ") ? "" : ".";
  return `${end.startsWith("- ") ? "\n" : " "}${end}${stop}`;
}

/** The sections before the form values are filled in. */
export function layout(form: Facts, content: DraftContent): Block[] {
  const needs = content.introduction?.needs ?? form.needs;
  const goals = content.introduction?.goals ?? form.goals;
  const blocks: Block[] = [
    {
      key: "introduction",
      heading: "1. Introduction",
      lead: `Thank you for taking the time to speak with us. Based on our recent conversation, we have put together this customized proposal to help {{company}} address the following needs:`,
      body: needs,
      after: `We are excited about the opportunity to support you and believe this solution will help${closeSentence(goals)}`,
    },
    { key: "scope", group: "2. Proposed Solution", grouped: true, heading: "Project Scope", lead: `Here is a high-level overview of what we are proposing for {{clientName}}.`, body: content.scope ?? form.scope, after: "" },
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
      body: "{{timeline}}",
      after: content.timeline?.after ?? "This includes implementation, testing, and feedback iteration.",
    },
    {
      key: "pricing",
      heading: "5. Pricing",
      lead: content.pricing?.lead ?? "The estimated cost for this engagement is:",
      body: "{{price}}",
      after: content.pricing?.after ?? "If your needs change during the project, we will work with you to adjust the scope and pricing.",
    },
    {
      key: "next_steps",
      heading: "6. Next Steps",
      lead: "",
      body: content.nextSteps ?? "If you are happy with this proposal, we will send over an agreement to formalize the engagement and start the project. You can reach us with any questions.",
      after: `Looking forward to working together.\n\nWarm regards,\n\n{{salesperson}}\n\nPitchBase`,
    },
  ];
  return blocks.map((block) => {
    const text = content.texts?.[block.key];
    return text === undefined ? block : { ...block, lead: "", body: text, after: "" };
  });
}

/** The proposal as the client sees it (assets/proposal-template.md). Facts come from the form, never from Claude. */
export function proposalDocument(form: Facts, content: DraftContent) {
  const fill = (text: string) => piecesText(parseSlots(text, form));
  const blocks = layout(form, content).map((block) => ({ ...block, lead: fill(block.lead), body: fill(block.body), after: fill(block.after) }));
  // With a title of its own, the line under it says who it is for.
  const named = form.title ? { title: form.title, preparedBy: `Prepared for ${form.clientName} by ${form.ownerName}` } : { title: `Proposal for ${form.clientName}`, preparedBy: `Prepared by ${form.ownerName}` };
  return { ...named, date: `Date: ${longDate(form.callDate)}`, blocks };
}
