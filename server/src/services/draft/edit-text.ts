import { z } from "zod";
import type { Me } from "@/contracts/account";
import { BLOCK_KEYS, BLOCK_LABELS, parseSlots, piecesText, type DraftContent } from "@/contracts/draft";
import { MAX_COMMENT, MAX_SECTION } from "@/contracts/edit";
import { text } from "@/contracts/proposal";
import { keepsLocks, sectionPieces, toTemplate } from "@/contracts/section";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { DraftMessages } from "@/messages/draft";
import { changeable, factsOf, withText } from "@/services/draft/utils";
import { saveChange, versionSchema } from "@/services/proposal/save-change";

// Only the server checks this body. The text holds the form's words in slots; see section.ts.
const editTextSchema = versionSchema.extend({
  comment: text(MAX_COMMENT).default(""),
  section: z.enum(BLOCK_KEYS),
  text: text(MAX_SECTION).pipe(z.string().min(1, "Fill this in")),
});

export async function editText(db: Db, user: Me, proposalId: unknown, body: unknown) {
  const { version, comment, section, text: template } = read(editTextSchema, body);
  const proposal = await changeable(db, proposalId, user);
  const row = await db.draft.findUnique({ where: { proposalId: proposal.id } });
  const content = row?.content as DraftContent | null | undefined;
  if (!content) throw new HttpError(409, DraftMessages.DRAFT_FIRST);

  const facts = factsOf(proposal);
  const old = sectionPieces(facts, content, section);
  // Compared with what the page shows, so an untouched section keeps following the form.
  if (template === toTemplate(old).trim()) return;
  // An old page is told to reload, not that it changed a form word.
  if (version === proposal.version && !keepsLocks(old, template, facts)) throw new HttpError(400, DraftMessages.FORM_WORDS_CHANGED);
  const label = BLOCK_LABELS[section];
  await saveChange(db, {
    proposal,
    version,
    actorId: user.id,
    action: "text_edited",
    detail: label,
    comment,
    changes: [{ section: label, by: "hand", before: piecesText(old), after: piecesText(parseSlots(template, facts)) }],
    draft: { content: withText(content, section, template), status: "ready", error: "", ...(section === "approach" && { checkApproach: false }) },
  });
}
