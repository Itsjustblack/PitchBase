import { LINK_STAGES } from "@/contracts/client-link";
import { type Stage } from "@/contracts/proposal";
import { randomBytes } from "node:crypto";
import type { Db } from "@/core/db";
import { latestEmail } from "@/repository/proposal";
import type { Prisma } from "@/generated/prisma/client";

export const linkUrl = (clientUrl: string, code: string) => `${clientUrl}/p/${code}`;

/** The proposal's client link, making its code the first time. Sending calls this in its transaction. */
export async function clientLink(tx: Prisma.TransactionClient, clientUrl: string, proposalId: string) {
  // 12 random bytes make 16 characters that cannot be guessed; only an empty code is filled.
  await tx.proposal.updateMany({ where: { id: proposalId, linkCode: null }, data: { linkCode: randomBytes(12).toString("base64url") } });
  const { linkCode } = await tx.proposal.findUniqueOrThrow({ where: { id: proposalId }, select: { linkCode: true } });
  return linkUrl(clientUrl, linkCode!);
}

/** Once sent, the client keeps reading the name in the email, even after an assign. */
export async function sentName(db: Db, { id, stage }: { id: string; stage: Stage }) {
  if (!LINK_STAGES.includes(stage)) return undefined;
  return (await latestEmail(db, id))?.salesperson;
}
