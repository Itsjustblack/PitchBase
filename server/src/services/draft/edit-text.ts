import type { Me } from "@/contracts/account";
import { PART_LABELS, proposalDocument, type DraftContent } from "@/contracts/draft";
import { MAX_COMMENT, sectionsSchema } from "@/contracts/edit";
import { text } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { DraftMessages } from "@/messages/draft";
import { asText, changeable, type Part } from "@/services/draft/utils";
import { toForm } from "@/services/drafting/run";
import { saveChange, versionSchema } from "@/services/proposal/save-change";

// Only the server checks this body; the browser never posts against it.
const editTextSchema = versionSchema.extend({ comment: text(MAX_COMMENT).default(""), sections: sectionsSchema });

export async function editText(db: Db, user: Me, proposalId: unknown, body: unknown) {
  const { version, comment, sections } = read(editTextSchema, body);
  const proposal = await changeable(db, proposalId, user);
  const row = await db.draft.findUnique({ where: { proposalId: proposal.id } });
  const content = row?.content as DraftContent | null | undefined;
  if (!content) throw new HttpError(409, DraftMessages.DRAFT_FIRST);

  // Compared with what the page shows, so an untouched section keeps following the form.
  const form = toForm(proposal);
  const shown = {
    ...content,
    introduction: content.introduction ?? { needs: form.needs, goals: form.goals },
    scope: content.scope ?? form.scope,
    approach: content.approach ?? "",
    deliverables: content.deliverables ?? form.services,
  };
  const blocks = proposalDocument({ ...form, ownerName: proposal.owner.name }, content).blocks;
  const around = (key: "timeline" | "pricing") => {
    const { lead, after } = blocks.find((block) => block.key === key)!;
    return { lead, after };
  };
  const old: Record<string, Part> = { ...shown, timeline: around("timeline"), pricing: around("pricing"), nextSteps: blocks.at(-1)!.body };

  const changed = Object.entries(sections).filter(([part, value]) => asText(value) !== asText(old[part]));
  if (!changed.length) return;
  const labels = changed.map(([part]) => PART_LABELS[part as keyof typeof PART_LABELS]);
  await saveChange(db, {
    proposal,
    version,
    actorId: user.id,
    action: "text_edited",
    detail: labels.join(", "),
    comment,
    changes: changed.map(([part, value], i) => ({ section: labels[i]!, by: "hand", before: asText(old[part]), after: asText(value) })),
    draft: {
      content: { ...content, ...Object.fromEntries(changed) },
      status: "ready",
      error: "",
      ...(changed.some(([part]) => part === "approach") && { checkApproach: false }),
    },
  });
}
