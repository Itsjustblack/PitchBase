import { z } from "zod";

export const STAGES = ["draft", "in_review", "approved", "sending", "delivered", "failed"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  sending: "Sending",
  delivered: "Delivered",
  failed: "Failed",
};

// Control characters other than tab and new line; Postgres cannot store some of them.
// eslint-disable-next-line no-control-regex
const clean = (value: string) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
const hasText = (value: string) => /[\p{L}\p{N}]/u.test(value);
// Matches T.B.D., N / A, n.a., unknown, not sure and ? however they are spaced.
const PLACEHOLDERS = /\bt\s*\.?\s*b\s*\.?\s*d\b|\bn\s*\/\s*a\b|\bn\.\s*a\b|\bunknown\b|\bnot\s+sure\b|\?/gi;
const isPlaceholder = (value: string) => !hasText(value.replace(PLACEHOLDERS, ""));
const wordCount = (value: string) => value.split(/\s+/).filter(hasText).length;
const hasDigit = (value: string) => /\d/.test(value);
// "-500", "$-500" and "(500)" are below zero; the dash in "$5,000 - $8,000" is a range.
const isNegative = (value: string) => /^(?:US\$|USD|\$)?\s*(?:[-−–]|\(\s*\$?\d)/i.test(value);
const aboveZero = (value: string) => /[1-9]/.test(value) && !isNegative(value);
const hasTimeUnit = (value: string) => /(?<![a-z])(hour|hr|day|week|wk|fortnight|month|mo|quarter|year|yr)s?(?![a-z])/i.test(value);
const otherCurrency = /[€£¥₦₵₹]|\b(ngn|naira|eur|euros?|gbp|pounds?|cad|aud|kes|ghs|zar)\b/i;

/** "2026-12-10" as "10 December 2026"; read and written in UTC, so no time zone moves the day. */
export const longDate = (date: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(date));

// "68000" and "$68,000.50" are amounts. "68,000 plus tax" and "40k to 60k" are not, and are left alone.
const BARE_AMOUNT = /^(?:US\$|USD\s*|\$)?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$/;

/** A plain amount shown as USD; anything with other words in it stays exactly as typed. */
export function formatUsd(value: string) {
  const match = BARE_AMOUNT.exec(value.trim());
  if (!match) return value;
  const whole = Number(match[1]!.replaceAll(",", ""));
  if (!Number.isFinite(whole)) return value;
  return `$${whole.toLocaleString("en-US")}${match[2] ? `.${match[2].padEnd(2, "0")}` : ""}`;
}

/** Today in Lagos, as YYYY-MM-DD. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());

export const text = (max: number) => z.string("Fill this in").transform(clean).pipe(z.string().max(max, `Use at most ${max} characters`));
const required = (max: number) =>
  text(max).pipe(
    z
      .string()
      .min(1, "Fill this in")
      .refine((v) => !isPlaceholder(v), "Give the real detail, not a placeholder"),
  );
const optional = (max: number) => text(max).refine((v) => !v || !isPlaceholder(v), "Give the real detail or leave it blank").default("");
const described = required(5000).refine((v) => wordCount(v) >= 5, "Say more: at least 5 words");

/** The longest a proposal title may be. */
export const MAX_TITLE = 100;

/** The intake form, checked the same way in the browser and on the server. */
export const proposalSchema = z.object({
  clientName: required(200),
  clientEmail: text(254).pipe(z.email("Enter a valid email address")),
  company: required(200),
  jobTitle: optional(200),
  industry: optional(200),
  callDate: z.iso.date("Enter the date of the call").refine((v) => v <= today(), "The call date cannot be in the future"),
  title: required(MAX_TITLE),
  needs: described,
  goals: described,
  scope: described,
  services: described,
  timeline: required(200).refine((v) => hasDigit(v) && hasTimeUnit(v), "Give a number and a time unit, such as 6 weeks"),
  price: required(200)
    .refine(hasDigit, "Give the price as a number, in USD")
    .refine((v) => !hasDigit(v) || aboveZero(v), "Give a price above 0")
    .refine((v) => !otherCurrency.test(v), "Prices are in USD only"),
  budgetUsd: optional(100)
    .unwrap()
    .refine((v) => !v || (hasDigit(v) && !otherCurrency.test(v)), "Give the budget as a number in USD, or leave it blank")
    .refine((v) => !hasDigit(v) || aboveZero(v), "Give a budget above 0, or leave it blank")
    .default(""),
});
export type ProposalForm = z.infer<typeof proposalSchema>;


/** One row of GET /api/proposals. A colleague's row has the first four fields only. */
export type ProposalRow = {
  id: string;
  clientName: string;
  company: string;
  stage: Stage;
  title?: string;
  ownerId?: string;
  ownerName?: string;
  ownerRevoked?: boolean;
  updatedAt?: string;
  /** In review and waiting for the person asking. */
  yourTurn?: boolean;
};
export type ProposalList = { proposals: ProposalRow[]; cards: { drafts: number; failed: number; review: number } };

/** Reply of GET /api/proposals/:id. */
/** needsOwner: the owner is not a joined salesperson, so an admin can assign it. */
export type Proposal = Required<ProposalRow> & ProposalForm & { version: number; archived: boolean; needsOwner: boolean };
