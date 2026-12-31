import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { LOCK_MS, QUEUE, RETRY_WAITS_MS } from "@/services/sending/constants";
import { sendEmail } from "@/services/sending/send-email";
import { sweepEmails } from "@/services/sending/sweep-emails";

type Deps = { db: Db; mail: Mailer; queues: Queues; clientUrl: string };

const SWEEP_MS = 60_000;

class TryAgain extends Error {
  constructor(public waitMs: number) {
    super("try again");
  }
}

/** Starts the worker and the sweep; returns how to stop the sweep. */
export function startSending(deps: Deps, { sweepMs = SWEEP_MS, waitsMs = RETRY_WAITS_MS } = {}) {
  deps.queues.worker(
    QUEUE,
    async (job) => {
      const wait = await sendEmail(deps, job.data.id, { waitsMs }).catch((error) => {
        log.error({ emailId: job.data.id, error: safeError(error) }, "email job failed");
        throw error;
      });
      if (wait !== null) throw new TryAgain(wait);
    },
    // Any other error, such as the database being down, waits as long as a try can stay claimed.
    { settings: { backoffStrategy: (_made, _type, error) => (error instanceof TryAgain ? error.waitMs : LOCK_MS) } },
  );
  const sweep = () => void sweepEmails(deps).catch((error) => log.error({ error: safeError(error) }, "email sweep failed"));
  sweep();
  const timer = setInterval(sweep, sweepMs);
  return () => clearInterval(timer);
}
