import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { alertSend } from "@/services/sending/alert-send";
import { ALERTS, QUEUE } from "@/services/sending/constants";
import { queueSend } from "@/services/sending/queue-send";

type Deps = { db: Db; mail: Mailer; queues: Queues; clientUrl: string };

/** Re-adds waiting emails that have no job, and raises any alert that was missed. */
export async function sweepEmails(deps: Deps) {
  const { db, queues } = deps;
  const unalerted = await db.email.findMany({ where: { status: { in: [...ALERTS] }, alertedAt: null }, select: { id: true } });
  for (const { id } of unalerted) {
    await alertSend(deps, id).catch((error) => log.error({ emailId: id, error: safeError(error) }, "could not raise a send alert"));
  }
  for (const { id } of await db.email.findMany({ where: { status: "waiting" }, select: { id: true } })) {
    // A dead job keeps its name and would block the add.
    const job = await queues.queue(QUEUE).getJob(id);
    if (job && ((await job.isFailed()) || (await job.isCompleted()))) await job.remove();
    if (!(await queueSend(queues, id))) return;
  }
}
