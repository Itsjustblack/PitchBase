import type { Db } from "@/core/db";
import type { Queues } from "@/core/queue";
import { QUEUE } from "@/services/material/constants";
import { queueRead } from "@/services/material/queue-read";

/** Re-queues anything left `reading` with no job, after a restart or a Redis outage. */
export async function sweepReads(deps: { db: Db; queues: Queues }) {
  const { db, queues } = deps;
  for (const { id } of await db.material.findMany({ where: { status: "reading" }, select: { id: true } })) {
    // A dead job keeps its name and would block the add.
    const job = await queues.queue(QUEUE).getJob(id);
    if (job && ((await job.isFailed()) || (await job.isCompleted()))) await job.remove();
    if (!(await queueRead(queues, id))) return;
  }
}
