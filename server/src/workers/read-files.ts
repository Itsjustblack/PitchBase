import type { Db } from "@/core/db";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { MaterialMessages } from "@/messages/material";
import { MAX_READ_TRIES, QUEUE } from "@/services/material/constants";
import { giveUp, readMaterial } from "@/services/material/read-material";
import { sweepReads } from "@/services/material/sweep-reads";

type Deps = { db: Db; files: Files; queues: Queues };

const READ_SWEEP_MS = 60_000;

/** Starts the worker and its sweep; returns how to stop the sweep. */
export function startReadingFiles(deps: Deps, { sweepMs = READ_SWEEP_MS } = {}) {
  const worker = deps.queues.worker(QUEUE, async (job) => {
    await readMaterial(deps, job.data.id as string).catch((error) => {
      log.error({ materialId: job.data.id, error: safeError(error) }, "could not read an uploaded file");
      throw error;
    });
  });
  // Out of tries: say so on the item rather than leave the salesperson watching "Reading..." for ever.
  worker.on("failed", (job) => {
    if (!job || job.attemptsMade < MAX_READ_TRIES) return;
    void (async () => {
      const item = await deps.db.material.findUnique({ where: { id: job.data.id as string } });
      if (item) await giveUp(deps, item, MaterialMessages.GAVE_UP);
    })().catch((error) => log.error({ materialId: job.data.id, error: safeError(error) }, "could not mark a file as unreadable"));
  });
  const sweep = () => void sweepReads(deps).catch((error) => log.error({ error: safeError(error) }, "material sweep failed"));
  sweep();
  const timer = setInterval(sweep, sweepMs);
  return () => clearInterval(timer);
}
