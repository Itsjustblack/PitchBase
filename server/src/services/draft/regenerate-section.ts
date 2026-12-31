import { z } from "zod";
import type { Me } from "@/contracts/account";
import { MAX_INSTRUCTION, MAX_QUOTE, SECTION_LABELS, SECTIONS, type DraftContent } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Claude } from "@/core/integrations/claude";
import { DraftMessages } from "@/messages/draft";
import { logActivity } from "@/repository/activity";
import { changeable, explain, type Suggestion } from "@/services/draft/utils";
import { recordCalls } from "@/services/drafting/record";
import { claimRun, freshInput, inputFor, latest, run } from "@/services/drafting/run";
import { findQuote, rewriteSection } from "@/services/drafting/write";

// Only the server checks this body; the browser never posts against it.
const regenerateSchema = z.object({
  requestKey: z.uuid(),
  section: z.enum(SECTIONS),
  instruction: z.string().trim().max(MAX_INSTRUCTION, `Use at most ${MAX_INSTRUCTION} characters`).default(""),
  /** The highlighted passage. Blank rewrites the whole section. */
  quote: z.string().trim().max(MAX_QUOTE, `Highlight at most ${MAX_QUOTE} characters`).default(""),
});

export async function regenerateSection(deps: { db: Db; claude: Claude }, user: Me, proposalId: unknown, body: unknown) {
  const { db, claude } = deps;
  const { requestKey, section, instruction, quote } = read(regenerateSchema, body);
  const proposal = await changeable(db, proposalId, user);
  const { id } = proposal;
  await inputFor(db, proposal);
  // The highlighted words must still be there, or the splice would put the new text in the wrong place.
  if (quote) {
    const row = await db.draft.findUnique({ where: { proposalId: id } });
    const content = row?.content as DraftContent | null | undefined;
    if (!content || !findQuote(content, section, quote)) {
      throw new HttpError(409, DraftMessages.HIGHLIGHT_GONE);
    }
  }
  if (!(await claimRun(db, proposal, requestKey, section, user.id))) return void (await explain(db, id, requestKey));
  await run(
    db,
    id,
    requestKey,
    user.id,
    async () => {
      const input = await freshInput(db, id);
      const row = await db.draft.findUniqueOrThrow({ where: { proposalId: id } });
      return rewriteSection(claude, input, { section, instruction, quote, current: row.content as DraftContent }, recordCalls(db, { proposalId: id }, "regenerate"));
    },
    async (tx, value) => {
      const asked = quote ? `"${quote.slice(0, 120)}"${instruction && ` — ${instruction}`}` : instruction;
      const suggestion: Suggestion = { key: requestKey, section, value, instruction: asked };
      const { count } = await tx.draft.updateMany({ where: latest(id, requestKey), data: { status: "ready", suggestion } });
      const detail = `${SECTION_LABELS[section]}${asked && `: ${asked}`}`;
      if (count) await logActivity(tx, { actorId: user.id, action: "section_regenerated", proposalId: id, detail });
    },
  );
}
