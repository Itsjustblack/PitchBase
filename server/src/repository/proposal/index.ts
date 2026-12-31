import { z } from "zod";
import { HttpError } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { ProposalMessages } from "@/messages/proposal";

export async function findProposal<I extends Prisma.ProposalInclude = object>(db: Prisma.TransactionClient, id: unknown, include?: I) {
  const found = z.uuid().safeParse(id).success ? await db.proposal.findUnique({ where: { id: id as string }, include }) : null;
  if (!found) throw new HttpError(404, ProposalMessages.NOT_FOUND);
  return found as Prisma.ProposalGetPayload<{ include: I }>;
}

export const latestEmail = (db: Prisma.TransactionClient, proposalId: string) => db.email.findFirst({ where: { proposalId }, orderBy: { createdAt: "desc" } });

/** Call first in a transaction, so runs, sends and archiving of one proposal take turns. */
export const holdProposal = (tx: Prisma.TransactionClient, id: string) => tx.proposal.updateMany({ where: { id }, data: { updatedAt: new Date() } });
