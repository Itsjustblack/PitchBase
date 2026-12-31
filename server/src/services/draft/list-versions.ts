import type { Me } from "@/contracts/account";
import type { Version, VersionChange } from "@/contracts/edit";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { find } from "@/services/draft/utils";
import { canOpenInFull } from "@/services/proposal/access";

export async function listVersions(db: Db, user: Me, proposalId: unknown): Promise<Version[]> {
  const proposal = await find(db, proposalId);
  if (!canOpenInFull(user, proposal)) throw new HttpError(403, ProposalMessages.CANNOT_OPEN);
  const rows = await db.proposalVersion.findMany({ where: { proposalId: proposal.id }, include: { actor: { select: { name: true } } }, orderBy: { number: "desc" } });
  return rows.map((v) => ({ number: v.number, at: v.at.toISOString(), by: v.actor.name, comment: v.comment, changes: (v.changes as VersionChange[]).map(({ key: _, ...change }) => change) }));
}
