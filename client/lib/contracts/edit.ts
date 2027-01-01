import { z } from "zod";
import { text, type ProposalForm, type Stage } from "./proposal";

/** The stages in which the owner may change a proposal; a change puts it back to Draft. */
export const EDITABLE_STAGES: readonly Stage[] = ["draft", "approved", "failed"];

export const MAX_TEXT = 5000;
export const MAX_COMMENT = 500;

const wording = text(MAX_TEXT);
const body = wording.pipe(z.string().min(1, "Fill this in"));
const around = z.object({ lead: wording, after: wording });

/** The hand-editable parts. Send only what was changed. */
export const sectionsSchema = z.object({
  introduction: z.object({ needs: body, goals: body }).optional(),
  scope: body.optional(),
  approach: body.optional(),
  deliverables: body.optional(),
  timeline: around.optional(),
  pricing: around.optional(),
  nextSteps: body.optional(),
});
export type Sections = z.infer<typeof sectionsSchema>;


export const FORM_FIELDS: Record<keyof ProposalForm, { label: string; type?: string; multiline?: boolean }> = {
  clientName: { label: "Client name" },
  clientEmail: { label: "Client email", type: "email" },
  company: { label: "Company" },
  jobTitle: { label: "Job title (optional)" },
  industry: { label: "Industry (optional)" },
  callDate: { label: "Date of call", type: "date" },
  needs: { label: "Summary of needs", multiline: true },
  goals: { label: "Goals", multiline: true },
  scope: { label: "Scope", multiline: true },
  services: { label: "Services", multiline: true },
  timeline: { label: "Timeline (such as 6 to 8 weeks)" },
  price: { label: "Price (USD)" },
  budgetUsd: { label: "Client's budget in USD (optional)" },
};

/** One changed part of a version: who or what changed it, and the text before and after. */
export type VersionChange = {
  section: string;
  by: "ai" | "hand" | "form";
  before: string;
  after: string;
  instruction?: string;
  /** Stored only: names the kept suggestion, so a second Keep can tell it was kept. */
  key?: string;
};
/** Reply of GET /api/proposals/:id/versions, newest first. */
export type Version = { number: number; at: string; by: string; comment: string; changes: VersionChange[] };

/** Rows per page the activity log offers. */
export const ACTIVITY_LIMITS = [10, 20, 50, 100] as const;

/** Reply of GET /api/activity, newest first. total counts every entry that matches, on all pages. */
export type ActivityPage = {
  entries: { id: string; at: string; by: string; action: string; detail: string; proposal: { id: string; company: string } | null }[];
  total: number;
};

/** Sent proposals are locked; a copy is the only way to change one. */
export const DUPLICATE_STAGES: readonly Stage[] = ["delivered"];
