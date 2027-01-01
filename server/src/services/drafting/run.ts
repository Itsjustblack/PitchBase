import { BLOCK_LABELS, introText, RETRY_AFTER_MS, SECTION_LABELS, SECTIONS, type BlockKey } from "@/contracts/draft";
import { type ProposalForm } from "@/contracts/proposal";
import { notArchived } from "@/services/proposal/access";
import { logActivity } from "@/repository/activity";
import { afterChange, saveVersion } from "@/services/proposal/save-change";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { holdProposal } from "@/repository/proposal";
import { Prisma, type Proposal } from "@/generated/prisma/client";
import { log, safeError } from "@/core/logger";
import { materialReady } from "@/services/material/material-ready";
import type { Claude } from "@/core/integrations/claude";
import type { DraftInput } from "@/services/drafting/prompt";
import { recordCalls, retrySave } from "@/services/drafting/record";
import { DraftFailure, writeDraft } from "@/services/drafting/write";
import { DraftMessages } from "@/messages/draft";
import { ProposalMessages } from "@/messages/proposal";

export const toForm = (p: Proposal): ProposalForm => ({ ...p, callDate: p.callDate.toISOString().slice(0, 10) });

/** Refuses if the supporting material is not ready. */
export async function inputFor(db: Db, proposal: Proposal): Promise<DraftInput> {
  const ready = await materialReady(db, proposal.id);
  if (!ready.ready) throw new HttpError(409, ready.reason);
  const material = await db.material.findMany({ where: { proposalId: proposal.id, status: "ready" }, select: { kind: true, text: true }, orderBy: { createdAt: "asc" } });
  return { form: toForm(proposal), material };
}

/** Takes the proposal's one run with a single conditional update or the primary key. False if another click has it. */
async function claim(db: Prisma.TransactionClient, proposalId: string, runKey: string, section: BlockKey | null) {
  const run = { status: "drafting" as const, runKey, startedAt: new Date(), section, error: "" };
  const { count } = await db.draft.updateMany({
    where: {
      proposalId,
      runKey: { not: runKey },
      suggestion: { equals: Prisma.DbNull },
      // A whole draft never overwrites text; a regenerate needs text to replace.
      content: section ? { not: Prisma.DbNull } : { equals: Prisma.DbNull },
      OR: [{ status: { not: "drafting" } }, { startedAt: { lt: new Date(Date.now() - RETRY_AFTER_MS) } }],
    },
    data: run,
  });
  if (count) return true;
  if (section) return false;
  const { count: created } = await db.draft.createMany({ data: { proposalId, ...run }, skipDuplicates: true });
  return created > 0;
}

/** Claims the run; a rewrite after approval makes the proposal a Draft in the same transaction. */
export function claimRun(db: Db, { id, stage }: Proposal, runKey: string, section: BlockKey | null, actorId: string) {
  return db.$transaction(async (tx) => {
    await holdProposal(tx, id);
    // False first, so an old click arriving again moves nothing.
    if (!(await claim(tx, id, runKey, section))) return false;
    const reopens = stage !== "draft" && stage !== "in_review";
    const data = reopens ? afterChange(stage, actorId) : { updatedAt: new Date() };
    // Refused if it was sent, archived or moved on since it was read; this also undoes the claim.
    const { count } = await tx.proposal.updateMany({ where: { id, stage, ...notArchived }, data });
    if (!count) throw new HttpError(409, ProposalMessages.STALE_RELOAD);
    if (reopens) await logActivity(tx, { actorId, action: "returned_to_draft", proposalId: id, detail: `Regenerating ${BLOCK_LABELS[section!]}` });
    return true;
  });
}

/** Only the latest click may save; a slow, older reply changes nothing. */
export const latest = (proposalId: string, runKey: string) => ({ proposalId, runKey, status: "drafting" as const });

async function failed(db: Db, proposalId: string, runKey: string, actorId: string, message: string) {
  await retrySave(() =>
    db.$transaction(async (tx) => {
      const { count } = await tx.draft.updateMany({ where: latest(proposalId, runKey), data: { status: "failed", error: message } });
      if (count) await logActivity(tx, { actorId, action: "draft_failed", proposalId, detail: message });
    }),
  );
}

/** Runs Claude with no transaction open, then saves. */
export async function run<T>(db: Db, proposalId: string, runKey: string, actorId: string, ask: () => Promise<T>, save: (tx: Prisma.TransactionClient, result: T) => Promise<void>) {
  let result: T;
  try {
    result = await ask();
  } catch (error) {
    if (!(error instanceof DraftFailure)) log.error({ error: safeError(error) }, "drafting failed");
    const message = error instanceof DraftFailure ? error.message : DraftMessages.DRAFTING_FAILED;
    return failed(db, proposalId, runKey, actorId, message);
  }
  try {
    await retrySave(() => db.$transaction((tx) => save(tx, result)));
  } catch (error) {
    log.error({ proposalId, error: safeError(error) }, "could not save a draft");
    throw new HttpError(500, DraftMessages.NOT_SAVED);
  }
}

/** Read again once the run is claimed: the form may have been saved in between. The update waits for such a save. */
export async function freshInput(db: Db, proposalId: string) {
  return inputFor(db, await db.proposal.update({ where: { id: proposalId }, data: { updatedAt: new Date() } }));
}

/** Starts a whole draft. Null if the claim was not won; `done` settles when Claude's text is saved or marked failed. */
export async function startDraft({ db, claude }: { db: Db; claude: Claude }, proposal: Proposal, requestKey: string, actorId: string) {
  const { id } = proposal;
  // Checked before the claim, so a refusal leaves nothing marked as drafting.
  await inputFor(db, proposal);
  if (!(await claimRun(db, proposal, requestKey, null, actorId))) return null;
  const done = run(
    db,
    id,
    requestKey,
    actorId,
    async () => writeDraft(claude, await freshInput(db, id), recordCalls(db, { proposalId: id }, "draft")),
    async (tx, { content, failed: sections }) => {
      const data = { status: "ready" as const, content, checkApproach: false };
      const { count } = await tx.draft.updateMany({ where: latest(id, requestKey), data });
      if (!count) return;
      // Also when archived mid-run: the text is paid for, and needs its own version number.
      const { version } = await tx.proposal.update({ where: { id }, data: { version: { increment: 1 } }, select: { version: true } });
      const changes = SECTIONS.flatMap((section) => {
        const value = content[section];
        const after = !value ? "" : typeof value === "string" ? value : introText(value);
        return after ? [{ section: SECTION_LABELS[section], by: "ai" as const, before: "", after }] : [];
      });
      await saveVersion(tx, { proposalId: id, number: version, actorId, changes });
      const detail = sections.length ? `failed the number check: ${sections.map((s) => SECTION_LABELS[s]).join(", ")}` : "";
      await logActivity(tx, { actorId, action: "draft_generated", proposalId: id, detail });
    },
  );
  return { done };
}
