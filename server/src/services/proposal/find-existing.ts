import { z } from "zod";
import type { Me } from "@/contracts/account";
import { text } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { literal, toRow, withOwner } from "@/services/proposal/utils";

// Only the server checks this body; the browser never posts against it.
const existingClientSchema = z.object({ clientEmail: text(254), company: text(200) });

export async function findExisting(db: Db, user: Me, body: unknown) {
  const { clientEmail, company } = read(existingClientSchema, body);
  const match: Prisma.ProposalWhereInput[] = [];
  if (clientEmail) match.push({ clientEmail: { equals: literal(clientEmail), mode: "insensitive" } });
  if (company) match.push({ company: { equals: literal(company), mode: "insensitive" } });
  const found = await db.proposal.findMany({ where: { archivedAt: null, OR: match }, include: withOwner, take: 5 });
  return found.map((p) => toRow(user, p));
}
