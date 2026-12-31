import type { Me } from "@/contracts/account";
import { SECTION_LABELS, type DraftContent } from "@/contracts/draft";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { DraftMessages } from "@/messages/draft";
import { suggestionSchema } from "@/services/draft/schemas";
import { asText, changeable, NOTHING, type Suggestion } from "@/services/draft/utils";
import { saveChange, versionSchema } from "@/services/proposal/save-change";

/** A kept suggestion's key is stored in the version it made. */
const wasKept = async (db: Db, proposalId: string, key: string) => (await db.proposalVersion.count({ where: { proposalId, changes: { array_contains: [{ key }] } } })) > 0;

export async function keepSuggestion(db: Db, user: Me, proposalId: unknown, body: unknown) {
  const { key, version } = read(suggestionSchema.extend(versionSchema.shape), body);
  const proposal = await changeable(db, proposalId, user);
  const row = await db.draft.findUnique({ where: { proposalId: proposal.id } });
  const suggestion = row?.suggestion as Suggestion | null | undefined;
  if (suggestion?.key !== key) {
    // Pressed twice passes; after a Discard in another tab it must not look kept.
    if (await wasKept(db, proposal.id, key)) return;
    throw new HttpError(409, DraftMessages.SUGGESTION_NOT_KEPT);
  }
  const { section, value, instruction } = suggestion;
  const before = row!.content as DraftContent;
  const label = SECTION_LABELS[section];
  await saveChange(db, {
    proposal,
    version,
    actorId: user.id,
    action: "suggestion_kept",
    detail: label,
    changes: [{ section: label, by: "ai", before: asText(before[section]), after: asText(value), instruction, key }],
    draft: { content: { ...before, [section]: value }, suggestion: NOTHING, ...(section === "approach" && { checkApproach: false }) },
    keeping: key,
  }).catch(async (error) => {
    // The other click of a double click saved first.
    if (!(await wasKept(db, proposal.id, key))) throw error;
  });
}
