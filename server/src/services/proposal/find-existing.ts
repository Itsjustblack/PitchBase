import { z } from "zod";
import type { Me } from "@/contracts/account";
import { MAX_TITLE, text } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { read } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { literal, toRow, withOwner } from "@/services/proposal/utils";

// Only the server checks this body; the browser never posts against it.
const existingClientSchema = z.object({ clientEmail: text(254), company: text(200), title: text(MAX_TITLE).default("") });

/** Case, spaces and punctuation do not make a different title. */
const plain = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Proposals for the same client with the same title. With no title there is nothing to tell them apart by, so all of them. */
export async function findExisting(db: Db, user: Me, body: unknown) {
  const { clientEmail, company, title } = read(existingClientSchema, body);
  const match: Prisma.ProposalWhereInput[] = [];
  if (clientEmail) match.push({ clientEmail: { equals: literal(clientEmail), mode: "insensitive" } });
  if (company) match.push({ company: { equals: literal(company), mode: "insensitive" } });
  const found = await db.proposal.findMany({ where: { archivedAt: null, OR: match }, include: withOwner, orderBy: { updatedAt: "desc" } });
  const same = found.filter((p) => !plain(title) || plain(p.title) === plain(title));
  return same.slice(0, 5).map((p) => toRow(user, p));
}
