import { z } from "zod";
import type { Me } from "@/contracts/account";
import { BLOCK_KEYS, BLOCK_LABELS, hasApproach, MAX_INSTRUCTION, MAX_QUOTE, piecesText, type BlockKey, type DraftContent, type Facts } from "@/contracts/draft";
import { cutPieces, hasOwnWords, sectionPieces } from "@/contracts/section";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Claude } from "@/core/integrations/claude";
import { DraftMessages } from "@/messages/draft";
import { logActivity } from "@/repository/activity";
import { changeable, explain, factsOf, type Suggestion } from "@/services/draft/utils";
import { recordCalls } from "@/services/drafting/record";
import { claimRun, freshInput, inputFor, latest, run } from "@/services/drafting/run";
import type { Rewrite } from "@/services/drafting/prompt";
import { rewriteSection } from "@/services/drafting/write";

// Only the server checks this body; the browser never posts against it.
const regenerateSchema = z.object({
  requestKey: z.uuid(),
  section: z.enum(BLOCK_KEYS),
  instruction: z.string().trim().max(MAX_INSTRUCTION, `Use at most ${MAX_INSTRUCTION} characters`).default(""),
  /** The highlighted passage. Blank rewrites the whole section. */
  quote: z.string().trim().max(MAX_QUOTE, `Highlight at most ${MAX_QUOTE} characters`).default(""),
  /** Where the passage starts in the section's text, since the same words can appear twice. */
  at: z.number().int().min(0).default(0),
});

const FORM_TEXT = { introduction: ["needs", "goals"], scope: ["scope"], deliverables: ["services"] } as const;

/** The section split around what is to be rewritten. */
function split(facts: Facts, content: DraftContent, section: BlockKey, quote: string, at: number): Pick<Rewrite, "before" | "middle" | "after" | "keep"> {
  const pieces = sectionPieces(facts, content, section);
  if (!quote) {
    // Form text standing in for wording Claude never managed is free to word; the slots in it stay.
    const fields = section in FORM_TEXT ? FORM_TEXT[section as keyof typeof FORM_TEXT] : [];
    if (fields.length && !content.texts?.[section] && content[section as keyof typeof FORM_TEXT] == null)
      return { before: [], middle: pieces.map((p) => (p.slot ? p : { text: p.text })), after: [], keep: fields.map((field) => facts[field]) };
    // An approach that was never written: only our closing line is there, and it stays.
    if (section === "approach" && !hasApproach(content)) return { before: [], middle: [], after: [{ text: "\n\n" }, ...pieces] };
    return { before: [], middle: pieces, after: [] };
  }
  // The highlighted words must still be there, or the new text would land in the wrong place.
  if (piecesText(pieces).slice(at, at + quote.length) !== quote) throw new HttpError(409, DraftMessages.HIGHLIGHT_GONE);
  return cutPieces(pieces, at, at + quote.length);
}

export async function regenerateSection(deps: { db: Db; claude: Claude }, user: Me, proposalId: unknown, body: unknown) {
  const { db, claude } = deps;
  const { requestKey, section, instruction, quote, at } = read(regenerateSchema, body);
  const proposal = await changeable(db, proposalId, user);
  const { id } = proposal;
  await inputFor(db, proposal);
  const row = await db.draft.findUnique({ where: { proposalId: id } });
  // With nothing drafted, the claim below says so. Nothing to reword means no Claude call.
  if (row?.content) {
    const { middle } = split(factsOf(proposal), row.content as DraftContent, section, quote, at);
    if (middle.length && !hasOwnWords(middle)) throw new HttpError(400, DraftMessages.ONLY_FORM_WORDS);
  }
  if (!(await claimRun(db, proposal, requestKey, section, user.id))) return void (await explain(db, id, requestKey));
  await run(
    db,
    id,
    requestKey,
    user.id,
    async () => {
      const input = await freshInput(db, id);
      const { content } = await db.draft.findUniqueOrThrow({ where: { proposalId: id } });
      const parts = split({ ...input.form, ownerName: proposal.owner.name }, content as DraftContent, section, quote, at);
      return rewriteSection(claude, input, proposal.owner.name, { section, instruction, ...parts }, recordCalls(db, { proposalId: id }, "regenerate"));
    },
    async (tx, template) => {
      const asked = quote ? `"${quote.slice(0, 120)}"${instruction && ` — ${instruction}`}` : instruction;
      const suggestion: Suggestion = { key: requestKey, section, template, instruction: asked };
      const { count } = await tx.draft.updateMany({ where: latest(id, requestKey), data: { status: "ready", suggestion } });
      const detail = `${BLOCK_LABELS[section]}${asked && `: ${asked}`}`;
      if (count) await logActivity(tx, { actorId: user.id, action: "section_regenerated", proposalId: id, detail });
    },
  );
}
