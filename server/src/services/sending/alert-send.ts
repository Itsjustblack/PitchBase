import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { listAdminIds } from "@/repository/user";
import { notify, type EmailBody } from "@/services/notice/notify";
import { ALERTS } from "@/services/sending/constants";
import { plainReason } from "@/services/sending/plain-reason";

const WHAT = { failed: "could not be sent", unconfirmed: "may not have been sent", bounced: "did not reach the client" };
const SUBJECTS = { failed: "could not be sent", unconfirmed: "may not have sent", bounced: "bounced" };

/** Tells the owner and admins, once, that a send did not go or may not have. */
export async function alertSend(deps: { db: Db; mail: Mailer; clientUrl: string }, emailId: string) {
  const { db } = deps;
  const email = await db.email.findUniqueOrThrow({ where: { id: emailId }, include: { proposal: true } });
  const { proposal } = email;
  const reason = plainReason(email);
  const status = email.status as (typeof ALERTS)[number];
  const admins = await listAdminIds(db);
  const body: EmailBody = {
    subject: `Proposal for ${proposal.company} ${SUBJECTS[status]}`,
    intro: `The proposal for ${proposal.company} ${WHAT[status]}.`,
    facts: [["Company", proposal.company], ...(reason ? ([["Reason", reason]] as [string, string][]) : [])],
  };
  await notify(deps, [proposal.ownerId, ...admins], {
    eventKey: `send-${status}:${emailId}`,
    message: `The proposal for ${proposal.company} ${WHAT[status]}. ${reason}`,
    path: `/proposals/${proposal.id}`,
    email: body,
  });
  await db.email.update({ where: { id: emailId }, data: { alertedAt: new Date() } });
}
