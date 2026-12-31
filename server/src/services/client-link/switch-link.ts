import { z } from "zod";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import { ClientLinkMessages } from "@/messages/client-link";
import { logActivity } from "@/repository/activity";
import { findProposal } from "@/repository/proposal";
import { assertNotArchived, notArchived } from "@/services/proposal/access";

// Only the server checks this body; the browser never posts against it.
const linkSwitchSchema = z.object({ off: z.boolean() });

export async function switchClientLink(db: Db, actorId: string, proposalId: string, body: unknown) {
  const { off } = read(linkSwitchSchema, body);
  const proposal = await findProposal(db, proposalId);
  assertNotArchived(proposal);
  const { id, linkCode } = proposal;
  if (!linkCode) throw new HttpError(409, ClientLinkMessages.NO_LINK_YET);
  await db.$transaction(async (tx) => {
    // Only the press that changes the row writes the log.
    const where = { id, linkOffAt: off ? null : { not: null }, ...notArchived };
    const { count } = await tx.proposal.updateMany({ where, data: { linkOffAt: off ? new Date() : null } });
    if (count) await logActivity(tx, { actorId, action: off ? "client_link_off" : "client_link_on", proposalId: id });
  });
}
