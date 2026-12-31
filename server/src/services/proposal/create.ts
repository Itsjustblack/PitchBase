import { z } from "zod";
import type { Me } from "@/contracts/account";
import { proposalSchema } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Claude } from "@/core/integrations/claude";
import { log, safeError } from "@/core/logger";
import type { Prisma } from "@/generated/prisma/client";
import { ProposalMessages } from "@/messages/proposal";
import { logActivities } from "@/repository/activity";
import { holdForm } from "@/repository/intake-form";
import { startDraft } from "@/services/drafting/run";

// Only the server checks this body: requestKey is the form's key, materialIds what the salesperson saw on the form.
const createProposalSchema = proposalSchema.extend({ requestKey: z.uuid(), materialIds: z.array(z.uuid()).max(1000).default([]) });

/** Saves the form and links its files, all or nothing. */
function save(db: Db, data: Prisma.ProposalUncheckedCreateInput, materialIds: string[]) {
  const { ownerId, requestKey } = data;
  return db.$transaction(async (tx) => {
    await holdForm(tx, ownerId, requestKey);
    const proposal = await tx.proposal.create({ data });
    const form = { addedById: ownerId, formKey: requestKey, proposalId: null };
    // Reading counts too: saving now would link a file whose text is not in yet, or orphan it.
    if (await tx.material.count({ where: { ...form, status: { in: ["uploading", "reading"] } } })) throw new HttpError(409, ProposalMessages.FILE_STILL_ADDING);
    await tx.material.updateMany({ where: { ...form, status: "ready" }, data: { proposalId: proposal.id } });
    const linked = await tx.material.findMany({ where: { proposalId: proposal.id }, orderBy: { createdAt: "asc" } });
    if (materialIds.some((id) => !linked.some((item) => item.id === id))) {
      throw new HttpError(409, ProposalMessages.MATERIAL_MISSING);
    }
    await tx.aiCall.updateMany({ where: { ownerId, formKey: requestKey, proposalId: null }, data: { proposalId: proposal.id } });
    await tx.intakeForm.deleteMany({ where: { ownerId, formKey: requestKey } });
    await logActivities(tx, [
      { actorId: ownerId, action: "proposal_created", proposalId: proposal.id },
      ...linked.map((item) => ({ actorId: ownerId, action: "material_added" as const, proposalId: proposal.id, detail: item.fileType ? item.name : "pasted text" })),
    ]);
    return proposal;
  });
}

/** created is false when the same click arrived twice and the first one's proposal is returned. */
export async function createProposal(deps: { db: Db; claude: Claude }, user: Me, body: unknown): Promise<{ id: string; created: boolean }> {
  const { db, claude } = deps;
  const { callDate, materialIds, ...form } = read(createProposalSchema, body);
  const data = { ...form, callDate: new Date(callDate), ownerId: user.id };
  let created;
  try {
    created = await save(db, data, materialIds);
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    // The same click arriving twice: answer with the proposal the first one made.
    const first = await db.proposal.findUniqueOrThrow({ where: { ownerId_requestKey: { ownerId: user.id, requestKey: data.requestKey } } });
    const same = Object.entries(data).every(([key, value]) => String(first[key as keyof typeof data]) === String(value));
    if (!same) throw new HttpError(409, ProposalMessages.SAVED_WITH_OTHER_DETAILS);
    return { id: first.id, created: false };
  }
  // Saved now. Drafting carries on after the reply; the proposal's page shows how it went.
  const { id } = created;
  const report = (error: unknown) => log.error({ proposalId: id, error: safeError(error) }, "could not draft a new proposal");
  await startDraft({ db, claude }, created, data.requestKey, user.id).then((started) => void started?.done.catch(report), report);
  return { id, created: true };
}
