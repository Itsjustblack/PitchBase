import { z } from "zod";
import type { Me } from "@/contracts/account";
import { text } from "@/contracts/proposal";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Queues } from "@/core/queue";
import { ProposalMessages } from "@/messages/proposal";
import { SendingMessages } from "@/messages/sending";
import { logActivity } from "@/repository/activity";
import { findProposal, latestEmail } from "@/repository/proposal";
import { clientLink } from "@/services/client-link/utils";
import { assertOwner, notArchived } from "@/services/proposal/access";
import { sendProblem } from "@/services/review/send-problem";
import { clientEmail } from "@/services/sending/client-email";
import { queueSend } from "@/services/sending/queue-send";

// Only the server checks this body. Same cleaning and cap as the intake form's clientEmail; whitespace-only is refused, not treated as absent.
const to = text(254).pipe(z.email("Enter a valid email address"));
/** previousId is the last send the screen showed, so a tab that is behind cannot send again. `to` overrides the proposal's clientEmail for this send only. */
const sendSchema = z.object({ version: z.number().int(), previousId: z.uuid().nullable(), to: to.optional() });

/** Saves the email and moves to Sending, both or neither. Returns null if an earlier click did it.
 * `overrideTo` is a one-off address for this send only; the proposal's own clientEmail never changes. */
function record(db: Db, clientUrl: string, user: Me, id: string, version: number, previousId: string | null, overrideTo?: string) {
  return db.$transaction(async (tx) => {
    // Holds the row, so two clicks take turns.
    const { count } = await tx.proposal.updateMany({ where: { id, version, ownerId: user.id }, data: { updatedAt: new Date() } });
    if (!count) throw new HttpError(409, ProposalMessages.STALE_RELOAD);
    const proposal = await tx.proposal.findUniqueOrThrow({ where: { id } });
    const latest = await latestEmail(tx, id);
    if (proposal.stage === "sending") return null;
    // A mismatch always means the screen is behind, even once resends can happen from Delivered: never send on a stale guess.
    if ((latest?.id ?? null) !== previousId) throw new HttpError(409, ProposalMessages.STALE_RELOAD);
    const problem = await sendProblem(tx, id);
    if (problem) throw new HttpError(409, problem);

    const link = await clientLink(tx, clientUrl, id);
    const { clientName, company, title, clientEmail: to } = proposal;
    const recipient = overrideTo || to;
    // Approved is the first send; Delivered or Failed means it already went out once.
    const resent = proposal.stage !== "approved";
    // Sending to the same address twice is pointless, and some providers refuse it.
    const cc = recipient.trim().toLowerCase() === user.email.trim().toLowerCase() ? null : user.email;
    const email = await tx.email.create({
      data: {
        proposalId: id,
        sentById: user.id,
        to: recipient,
        replyTo: user.email,
        cc,
        salesperson: user.name,
        ...clientEmail({ clientName, company, title, salesperson: user.name, link }),
      },
    });
    const moved = await tx.proposal.updateMany({ where: { id, version, stage: proposal.stage, ...notArchived }, data: { stage: "sending" } });
    if (!moved.count) throw new HttpError(409, ProposalMessages.STALE_RELOAD);
    await logActivity(tx, { actorId: user.id, action: resent ? "send_resent" : "send_started", proposalId: id, detail: `to ${recipient}` });
    return email;
  });
}

export async function sendProposal({ db, queues, clientUrl }: { db: Db; queues: Queues; clientUrl: string }, user: Me, proposalId: string, input: unknown) {
  const { version, previousId, to } = read(sendSchema, input);
  const proposal = await findProposal(db, proposalId, { reviewers: true });
  assertOwner(user, proposal, SendingMessages.ONLY_OWNER_CAN_SEND);
  const email = await record(db, clientUrl, user, proposal.id, version, previousId, to);
  // If Redis is down the record still waits, and the sweep picks it up.
  if (email) await queueSend(queues, email.id);
}
