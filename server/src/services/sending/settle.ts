import { z } from "zod";
import type { Me } from "@/contracts/account";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Mailer } from "@/core/integrations/mail";
import { ProposalMessages } from "@/messages/proposal";
import { SendingMessages } from "@/messages/sending";
import { findProposal, latestEmail } from "@/repository/proposal";
import { assertCanSettle, assertNotArchived } from "@/services/proposal/access";
import { settleSend } from "@/services/sending/settle-send";

// Only the server checks this body; for an unconfirmed send: did it go?
const settleSchema = z.object({ sendId: z.uuid(), sent: z.boolean() });

/** The owner or an admin says whether an unconfirmed send went. */
export async function settleByHand(deps: { db: Db; mail: Mailer; clientUrl: string }, user: Me, proposalId: string, input: unknown) {
  const { db } = deps;
  const { sendId, sent } = read(settleSchema, input);
  const proposal = await findProposal(db, proposalId, { reviewers: true });
  assertCanSettle(user, proposal);
  assertNotArchived(proposal);
  const latest = await latestEmail(db, proposal.id);
  if (latest?.id !== sendId) throw new HttpError(409, ProposalMessages.STALE_RELOAD);
  const status = sent ? "sent" : "not_sent";
  // The same choice arriving twice is not an error.
  if (!(await settleSend(deps, sendId, { status, by: user.id })) && (await db.email.findUniqueOrThrow({ where: { id: sendId } })).status !== status) {
    throw new HttpError(409, SendingMessages.ALREADY_HAS_RESULT);
  }
}
