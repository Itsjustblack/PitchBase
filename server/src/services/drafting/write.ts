import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type Anthropic from "@anthropic-ai/sdk";
import { introText, SECTIONS, type DraftContent, type Section } from "@/contracts/draft";
import { z } from "zod";
import { log, safeError } from "@/core/logger";
import type { Claude, ClaudeRequest, Purpose } from "@/core/integrations/claude";
import { checkNumbers } from "@/services/drafting/numbers";
import { draftPrompt, SYSTEM, type DraftInput, type Rewrite } from "@/services/drafting/prompt";
import { DraftMessages } from "@/messages/draft";

export type Outcome = "ok" | "number_check" | "refused" | "cut_off" | "unreadable" | "error";
/** Told about every call, with no reply when the call itself failed. */
export type RecordCall = (reply: Anthropic.Message | null, outcome: Outcome) => Promise<void>;

/** Why a draft failed, in words for the salesperson. */
export class DraftFailure extends Error {}

const words = z.string().trim().min(1);
const intro = z.object({ needs: words, goals: words });
const whole = z.object({ needs: words, goals: words, scope: words, approach: words, deliverables: words });
const single = z.object({ text: words });

type Parts = Partial<DraftContent>;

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
    log.warn({ error: safeError(error) }, "claude call failed");
    return { reply: null, outcome: "error", problem: DraftMessages.CLAUDE_UNREACHABLE };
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

/** Which sections of a reply fail the number check, and the numbers to name. */
function check({ form, material }: DraftInput, parts: Parts) {
  const client = material.filter((m) => m.kind === "CLIENT_INFO").map((m) => m.text);
  const allowed = [form.price, form.needs, form.goals, form.scope, form.services, ...client];
  const keep: { [S in Section]: string[] } = { introduction: [form.goals], scope: [form.scope], approach: [], deliverables: [form.services] };
  // A digit in the client's own name is not a claim.
  const withoutNames = (text: string) => text.replaceAll(form.company, "").replaceAll(form.clientName, "");
  const failed: Section[] = [];
  const invented = new Set<string>();
  const missing = new Set<string>();
  for (const section of SECTIONS) {
    const part = parts[section];
    if (part == null) continue;
    const text = typeof part === "string" ? part : introText(part);
    const result = checkNumbers(withoutNames(text), allowed.map(withoutNames), keep[section].map(withoutNames));
    result.invented.forEach((n) => invented.add(n));
    result.missing.forEach((n) => missing.add(n));
    if (result.invented.length || result.missing.length) failed.push(section);
  }
  return { failed, invented: [...invented], missing: [...missing] };
}

/** Asks, and on a failed number check asks once more, naming the numbers. */
async function ask<T>(claude: Claude, input: DraftInput, prompt: string, schema: z.ZodType<T>, toParts: (value: T) => Parts, record: RecordCall) {
  let best: { value: T; parts: Parts; failed: Section[]; numbers: string[] } | undefined;
  let retryNote = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call(claude, "draft", SYSTEM, schema, prompt + retryNote);
    if ("problem" in result) {
      await record(result.reply, result.outcome);
      // A failed second try counts as failing the check again.
      if (best) return best;
      throw new DraftFailure(result.problem);
    }
    const parts = toParts(result.value);
    const { failed, invented, missing } = check(input, parts);
    await record(result.reply, failed.length ? "number_check" : "ok");
    best = { value: result.value, parts, failed, numbers: [...invented, ...missing] };
    if (!failed.length) break;
    retryNote = "\n\nYour last reply failed the number check.";
    if (invented.length) retryNote += ` These numbers are not in the details, so do not use them: ${invented.join(", ")}.`;
    if (missing.length) retryNote += ` These numbers from the details were left out, so keep them: ${missing.join(", ")}.`;
  }
  return best!;
}

/** The whole draft. A section that fails the check twice is null: the form text, or Retry. */
export async function writeDraft(claude: Claude, input: DraftInput, record: RecordCall) {
  const toParts = (v: z.infer<typeof whole>) => ({ introduction: { needs: v.needs, goals: v.goals }, scope: v.scope, approach: v.approach, deliverables: v.deliverables });
  const { parts, failed } = await ask(claude, input, draftPrompt(input), whole, toParts, record);
  const content = { ...parts } as DraftContent;
  for (const section of failed) content[section] = null;
  return { content, failed };
}

/** Where the quoted passage sits, so only those words are replaced. */
export function findQuote(current: DraftContent, section: Section, quote: string) {
  const value = current[section];
  if (value == null) return null;
  if (typeof value === "string") return value.includes(quote) ? ("text" as const) : null;
  if (value.needs.includes(quote)) return "needs" as const;
  return value.goals.includes(quote) ? ("goals" as const) : null;
}

/** Puts the new wording where the passage was. Every other word of the section is left untouched. */
function splice(current: DraftContent, section: Section, quote: string, replacement: string): DraftContent[Section] {
  const value = current[section]!;
  // A function replacement, or $& and friends in the new text would be read as patterns.
  const put = (text: string) => text.replace(quote, () => replacement);
  if (typeof value === "string") return put(value);
  return value.needs.includes(quote) ? { ...value, needs: put(value.needs) } : { ...value, goals: put(value.goals) };
}

/** One new section. If it fails the check twice the old text stays. */
export async function rewriteSection(claude: Claude, input: DraftInput, rewrite: Rewrite, record: RecordCall) {
  const { section, quote, current } = rewrite;
  const prompt = draftPrompt(input, rewrite);
  // A highlighted passage comes back on its own and is spliced in, so the check still sees the whole section.
  const toParts = quote
    ? (v: z.infer<typeof single>): Parts => ({ [section]: splice(current, section, quote, v.text) })
    : undefined;
  const result =
    !quote && section === "introduction"
      ? await ask(claude, input, prompt, intro, (v): Parts => ({ introduction: v }), record)
      : await ask(claude, input, prompt, single, toParts ?? ((v): Parts => ({ [section]: v.text })), record);
  if (result.failed.length) throw new DraftFailure(DraftMessages.wrongNumbers(result.numbers.join(", ")));
  return result.parts[section]!;
}
