import { z } from "zod";
import type { Me } from "@/contracts/account";
import { STAGES, type ProposalList } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { notArchived } from "@/services/proposal/access";
import { literal, toRow, withOwner } from "@/services/proposal/utils";
import { currentReviewer, inTurnOrder } from "@/services/review/utils";

// Only the server checks this query; archived=true lists the archived ones instead.
const listQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  stage: z.enum(STAGES).optional(),
  archived: z.literal("true").optional(),
});

export async function listProposals(db: Db, user: Me, query: unknown): Promise<ProposalList> {
  const { search, stage, archived } = read(listQuerySchema, query);
  const where: Prisma.ProposalWhereInput = archived ? { archivedAt: { not: null } } : { ...notArchived };
  // Archived ones, and failed asked for, are a salesperson's own work only.
  if ((archived || stage === "failed") && user.role === "salesperson") where.ownerId = user.id;
  if (stage) where.stage = stage;
  if (search) {
    const contains = { contains: literal(search), mode: "insensitive" } as const;
    // A salesperson searches titles on their own work only, so a search cannot reveal what a colleague's row hides.
    where.OR = [{ clientName: contains }, { company: contains }, { title: contains, ...(user.role === "salesperson" && { ownerId: user.id }) }];
  }

  // A salesperson's cards count their own work; an admin's count everyone's.
  const mine: Prisma.ProposalWhereInput = { archivedAt: null, ownerId: user.role === "salesperson" ? user.id : undefined };
  const [proposals, drafts, failed, tagged] = await Promise.all([
    db.proposal.findMany({ where, include: withOwner, orderBy: { updatedAt: "desc" } }),
    db.proposal.count({ where: { ...mine, stage: "draft" } }),
    db.proposal.count({ where: { ...mine, stage: "failed" } }),
    db.proposal.findMany({ where: { ...notArchived, stage: "in_review", reviewers: { some: { userId: user.id } } }, include: { reviewers: inTurnOrder } }),
  ]);
  const review = user.role === "admin" ? tagged.filter((p) => currentReviewer(p) === user.id).length : 0;
  return { proposals: proposals.map((p) => toRow(user, p)), cards: { drafts, failed, review } };
}
