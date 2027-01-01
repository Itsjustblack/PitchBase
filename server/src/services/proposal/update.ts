import type { Me } from "@/contracts/account";
import { BLOCK_LABELS, piecesText, type DraftContent } from "@/contracts/draft";
import { FORM_FIELDS, type VersionChange } from "@/contracts/edit";
import { proposalSchema, type ProposalForm } from "@/contracts/proposal";
import { sectionPieces } from "@/contracts/section";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import { findProposal } from "@/repository/proposal";
import { outdated } from "@/services/drafting/outdated";
import { toForm } from "@/services/drafting/run";
import { assertCanChange } from "@/services/proposal/access";
import { saveChange, versionSchema } from "@/services/proposal/save-change";
import { withOwner } from "@/services/proposal/utils";

const editFormSchema = proposalSchema.extend(versionSchema.shape);

/** False when nothing in the form actually changed, so no version is written. */
export async function updateProposal(db: Db, user: Me, id: unknown, body: unknown): Promise<boolean> {
  const { version, callDate, ...form } = read(editFormSchema, body);
  const proposal = await findProposal(db, id, withOwner);
  assertCanChange(user, proposal);
  const before = toForm(proposal);
  const after: ProposalForm = { ...form, callDate };
  const changed = (Object.keys(FORM_FIELDS) as (keyof ProposalForm)[]).filter((field) => before[field] !== after[field]);
  if (!changed.length) return false;

  const changes: VersionChange[] = changed.map((field) => ({ section: FORM_FIELDS[field].label, by: "form", before: before[field], after: after[field] }));
  const row = await db.draft.findUnique({ where: { proposalId: proposal.id } });
  const content = row?.content as DraftContent | null | undefined;
  let draft;
  if (content) {
    const stale = outdated(content, before, after, changed);
    for (const section of stale.dropped) {
      const oldText = piecesText(sectionPieces({ ...before, ownerName: proposal.owner.name }, content, section));
      changes.push({ section: BLOCK_LABELS[section], by: "form", before: oldText, after: ["introduction", "scope", "deliverables"].includes(section) ? "Shows the form text" : "Back to the standard wording" });
    }
    draft = { content: stale.content, ...(stale.checkApproach && { checkApproach: true }) };
  }
  await saveChange(db, {
    proposal,
    version,
    actorId: user.id,
    action: "details_edited",
    detail: changed.map((field) => FORM_FIELDS[field].label).join(", "),
    changes,
    data: { ...form, callDate: new Date(callDate) },
    draft,
  });
  return true;
}
