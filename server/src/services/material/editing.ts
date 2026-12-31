import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { MaterialMessages } from "@/messages/material";
import { ProposalMessages } from "@/messages/proposal";
import { holdForm } from "@/repository/intake-form";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived, assertOwner, notArchived } from "@/services/proposal/access";

/** Holds the proposal's row until the transaction ends, so changes to it take turns. */
async function lockDraft(tx: Prisma.TransactionClient, user: Me, proposalId: string) {
  const { count } = await tx.proposal.updateMany({
    where: { id: proposalId, ownerId: user.id, stage: "draft", ...notArchived },
    data: { updatedAt: new Date() },
  });
  if (!count) throw new HttpError(409, MaterialMessages.ONLY_WHILE_DRAFT);
}

/** Refuses a form that has already become a proposal. */
export async function lockForm(tx: Prisma.TransactionClient, ownerId: string, formKey: string) {
  await holdForm(tx, ownerId, formKey);
  const saved = await tx.proposal.findUnique({ where: { ownerId_requestKey: { ownerId, requestKey: formKey } } });
  if (saved) throw new HttpError(409, ProposalMessages.ALREADY_SAVED);
}

/** Which items a route is about: a saved proposal's, or those on one new form. */
export type Owner = { proposalId: string } | { formKey: string };

/** Where items are being added or removed: a saved proposal, or one salesperson's new form. */
export type Target = {
  where: Prisma.MaterialWhereInput;
  link: { proposalId: string } | { formKey: string };
  lock(tx: Prisma.TransactionClient): Promise<void>;
  /** A form's items are written to the activity log when it is saved. */
  proposalId?: string;
};

/** Lets the owner through; lockDraft then checks the stage. Reviewers never change material. */
async function proposalTarget(db: Db, user: Me, id: string): Promise<Target> {
  const proposal = await findProposal(db, id, { reviewers: true });
  assertOwner(user, proposal, ProposalMessages.CANNOT_CHANGE);
  assertNotArchived(proposal);
  const proposalId = proposal.id;
  return { where: { proposalId }, link: { proposalId }, lock: (tx) => lockDraft(tx, user, proposalId), proposalId };
}

/** A new form is whatever this user has under the key, so nobody can reach another's. */
export function formTarget(user: Me, rawKey: string): Target {
  const formKey = read(z.uuid(), rawKey);
  const where = { addedById: user.id, formKey, proposalId: null };
  return { where, link: { formKey }, lock: (tx) => lockForm(tx, user.id, formKey) };
}

export const editTarget = async (db: Db, user: Me, owner: Owner) => ("proposalId" in owner ? proposalTarget(db, user, owner.proposalId) : formTarget(user, owner.formKey));
