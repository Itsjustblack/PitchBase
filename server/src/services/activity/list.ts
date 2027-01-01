import { z } from "zod";
import type { Me } from "@/contracts/account";
import { ACTIVITY_LIMITS, type ActivityPage } from "@/contracts/edit";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";

// Only the server checks this query.
const activityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().pipe(z.literal(ACTIVITY_LIMITS)).default(10),
  /** Admins only; the server drops both for anyone else. */
  email: z.string().trim().max(254).optional(),
  proposalId: z.uuid().optional(),
});

/** Read only: nothing here or anywhere else changes an entry. */
export async function listActivity(db: Db, user: Me, query: unknown): Promise<ActivityPage> {
  const { page, limit, email, proposalId } = read(activityQuerySchema, query);
  const admin = user.role === "admin";
  // A salesperson's own work: their proposals, and what they did that belongs to none.
  const where: Prisma.ActivityEntryWhereInput = admin ? {} : { OR: [{ proposal: { ownerId: user.id } }, { actorId: user.id, proposalId: null }] };
  // Searching by person or by proposal is for admins; a salesperson's own log is already narrow.
  if (admin && email) where.actor = { email: { contains: email, mode: "insensitive" } };
  if (admin && proposalId) where.proposalId = proposalId;
  const [rows, total] = await Promise.all([
    db.activityEntry.findMany({
      where,
      include: { actor: { select: { name: true, email: true } }, proposal: { select: { id: true, company: true } } },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.activityEntry.count({ where }),
  ]);
  return {
    entries: rows.map(({ id, at, action, detail, actor, proposal }) => ({ id, at: at.toISOString(), by: actor.name || actor.email, action, detail, proposal })),
    total,
  };
}
