import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import Anthropic from "@anthropic-ai/sdk";
import { SECTIONS, type DraftContent, type Piece, type Section } from "@/contracts/draft";
import { lockNew, toTemplate } from "@/contracts/section";
import { z } from "zod";
import { log, safeError } from "@/core/logger";
import type { Claude, ClaudeRequest, Purpose } from "@/core/integrations/claude";
import { checkNumbers } from "@/services/drafting/numbers";
import { draftPrompt, rewritePrompt, SYSTEM, type DraftInput, type Rewrite } from "@/services/drafting/prompt";
import { DraftMessages } from "@/messages/draft";

export type Outcome = "ok" | "number_check" | "refused" | "cut_off" | "unreadable" | "error";
/** Told about every call, with no reply when the call itself failed. */
export type RecordCall = (reply: Anthropic.Message | null, outcome: Outcome) => Promise<void>;

/** Why a draft failed, in words for the salesperson. */
export class DraftFailure extends Error {}

const words = z.string().trim().min(1);
const whole = z.object({ introduction: words, scope: words, approach: words, deliverables: words });
const single = z.object({ text: words });

type Parts = Record<Section, string>;

type Answer<T> = { reply: Anthropic.Message; value: T } | { reply: Anthropic.Message | null; outcome: Outcome; problem: string };

/** One call whose reply must match the schema. */
export async function call<T>(claude: Claude, purpose: Purpose, system: string, schema: z.ZodType<T>, prompt: string): Promise<Answer<T>> {
  const request: ClaudeRequest = {
    purpose,
    max_tokens: 16_000,
    system,
    messages: [{ role: "user", content: prompt }],
    // Extraction is rewording and copying, so low effort is enough. Drafting is the client-facing wording,
    // so it gets medium effort for better quality; both must still finish inside the 55s call timeout.
    output_config: { effort: purpose === "extract" ? "low" : "medium", format: zodOutputFormat(schema) },
  };
  let reply: Anthropic.Message;
  try {
    reply = await claude(request);
  } catch (error) {
    const keyRefused = error instanceof Anthropic.APIError && (error.status === 401 || error.status === 403);
    log.error({ error: safeError(error) }, keyRefused ? "claude refused the key" : "claude call failed");
    return { reply: null, outcome: "error", problem: keyRefused ? DraftMessages.CLAUDE_KEY_REFUSED : DraftMessages.CLAUDE_UNREACHABLE };
  }
  if (reply.stop_reason === "refusal") return { reply, outcome: "refused", problem: DraftMessages.CLAUDE_DECLINED };
  if (reply.stop_reason === "max_tokens") return { reply, outcome: "cut_off", problem: DraftMessages.REPLY_CUT_OFF };
  try {
    if (reply.stop_reason !== "end_turn") throw new Error(`stopped: ${reply.stop_reason}`);
    const text = reply.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    return { reply, value: schema.parse(JSON.parse(text)) };
  } catch {
    return { reply, outcome: "unreadable", problem: DraftMessages.REPLY_UNREADABLE };
  }
}

// A digit in the client's own name is not a claim.
const withoutNames = ({ form }: DraftInput, text: string) => text.replaceAll(form.company, "").replaceAll(form.clientName, "");

/** Every text a number may come from. */
const allowedNumbers = (input: DraftInput, also: string[] = []) => {
  const { form, material } = input;
  const client = material.filter((m) => m.kind === "CLIENT_INFO").map((m) => m.text);
  return [form.price, form.needs, form.goals, form.scope, form.services, ...client, ...also].map((text) => withoutNames(input, text));
};

/** Which sections of a reply fail the number check, and the numbers to name. */
function check(input: DraftInput, parts: Parts) {
  const { form } = input;
  const allowed = allowedNumbers(input);
  const keep: { [S in Section]: string[] } = { introduction: [form.goals], scope: [form.scope], approach: [], deliverables: [form.services] };
  const failed: Section[] = [];
  const invented = new Set<string>();
  const missing = new Set<string>();
  for (const section of SECTIONS) {
    const result = checkNumbers(withoutNames(input, parts[section]), allowed, keep[section].map((t) => withoutNames(input, t)));
    result.invented.forEach((n) => invented.add(n));
    result.missing.forEach((n) => missing.add(n));
    if (result.invented.length || result.missing.length) failed.push(section);
  }
  return { failed, invented: [...invented], missing: [...missing] };
}

/** What is wrong with a reply, and how to say so to Claude; no note means it passed. */
type Verdict<T> = { result: T; note: string };

/** Asks, and when the reply fails its check asks once more, saying why. */
async function ask<A, T>(claude: Claude, prompt: string, schema: z.ZodType<A>, judge: (answer: A) => Verdict<T>, record: RecordCall) {
  let best: Verdict<T> | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await call(claude, "draft", SYSTEM, schema, best ? `${prompt}\n\n${best.note}` : prompt);
    if ("problem" in reply) {
      await record(reply.reply, reply.outcome);
      // A failed second try counts as failing the check again.
      if (best) return best;
      throw new DraftFailure(reply.problem);
    }
    best = judge(reply.value);
    await record(reply.reply, best.note ? "number_check" : "ok");
    if (!best.note) break;
  }
  return best!;
}

function numbersNote(invented: string[], missing: string[]) {
  if (!invented.length && !missing.length) return "";
  let note = "Your last reply failed the number check.";
  if (invented.length) note += ` These numbers are not in the details, so do not use them: ${invented.join(", ")}.`;
  if (missing.length) note += ` These numbers from the details were left out, so keep them: ${missing.join(", ")}.`;
  return note;
}

/** The whole draft. A section that fails the check twice is null: the form text, or Retry. */
export async function writeDraft(claude: Claude, input: DraftInput, record: RecordCall) {
  const judge = (parts: Parts) => {
    const { failed, invented, missing } = check(input, parts);
    return { result: { parts, failed }, note: numbersNote(invented, missing) };
  };
  const { parts, failed } = (await ask(claude, draftPrompt(input), whole, judge, record)).result;
  const wording = Object.fromEntries(SECTIONS.map((section) => [section, failed.includes(section) ? null : parts[section]])) as Record<Section, string | null>;
  const facts = { ...input.form, ownerName: "" };
  // Claude writes these two whole, around the form's words; one that failed shows the form text instead.
  const texts = Object.fromEntries((["introduction", "scope"] as const).flatMap((key) => (wording[key] ? [[key, toTemplate(lockNew([{ text: wording[key] }], facts, key))]] : [])));
  const content: DraftContent = { introduction: null, scope: null, approach: wording.approach, deliverables: wording.deliverables, texts };
  return { content, failed, wording };
}

const MARKER = /\{\{(\d+)\}\}/g;

/** New wording for a section or a passage of it, as saved text. If it fails its check twice the old text stays. */
export async function rewriteSection(claude: Claude, input: DraftInput, ownerName: string, rewrite: Rewrite, record: RecordCall) {
  const { section, before, middle, after, keep = [] } = rewrite;
  const locks = middle.filter((p) => p.from);
  // Numbers already in the wording around the form's words were put there by a person or passed this check before.
  const free = middle.filter((p) => !p.from).map((p) => p.text);
  const judge = ({ text }: z.infer<typeof single>) => {
    const used = Array.from(text.matchAll(MARKER), (m) => Number(m[1]));
    const own = text.replace(MARKER, " ");
    if (own.includes("{{") || used.length !== locks.length || new Set(used).size !== used.length || used.some((n) => n < 1 || n > locks.length)) {
      return { result: { text, problem: DraftMessages.FORM_WORDS_LOST }, note: `Your last reply did not use each marker exactly once. Use ${locks.length ? locks.map((_, i) => `{{${i + 1}}}`).join(", ") : "no markers"}.` };
    }
    const { invented, missing } = checkNumbers(withoutNames(input, own), allowedNumbers(input, free), keep.map((t) => withoutNames(input, t)));
    return { result: { text, problem: DraftMessages.wrongNumbers([...invented, ...missing].join(", ")) }, note: numbersNote(invented, missing) };
  };
  const { result, note } = await ask(claude, rewritePrompt(input, rewrite), single, judge, record);
  if (note) throw new DraftFailure(result.problem);
  const placed = result.text.split(/(\{\{\d+\}\})/).map((part): Piece => {
    const marker = /^\{\{(\d+)\}\}$/.exec(part);
    return marker ? locks[Number(marker[1]) - 1]! : { text: part };
  });
  return toTemplate([...before, ...lockNew(placed, { ...input.form, ownerName }, section), ...after]);
}
