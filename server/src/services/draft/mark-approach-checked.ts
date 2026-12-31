import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { ProposalMessages } from "@/messages/proposal";
import { logActivity } from "@/repository/activity";
import { changeable } from "@/services/draft/utils";
import { versionSchema } from "@/services/proposal/save-change";

/** "Still right": the salesperson has read the approach after a form change. */
export async function markApproachChecked(db: Db, user: Me, proposalId: unknown, body: unknown) {
  const { version } = read(versionSchema, body);
  const { id } = await changeable(db, proposalId, user);
  await db.$transaction(async (tx) => {
    const { count } = await tx.draft.updateMany({ where: { proposalId: id, checkApproach: true, proposal: { version } }, data: { checkApproach: false } });
    if (count) return logActivity(tx, { actorId: user.id, action: "approach_checked", proposalId: id });
    if (!(await tx.proposal.count({ where: { id, version } }))) throw new HttpError(409, ProposalMessages.STALE_EDIT);
  });
}
