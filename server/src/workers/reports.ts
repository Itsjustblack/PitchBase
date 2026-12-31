import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import { sendSpendAlert } from "@/services/report/send-spend-alert";
import { sendWeeklyReport } from "@/services/report/send-weekly-report";

type Deps = { db: Db; mail: Mailer; clientUrl: string };

/** Looks every minute for an alert or report that is due; returns how to stop. */
export function startReports(deps: Deps, limitUsd: number, everyMs = 60_000) {
  const run = () => {
    void sendSpendAlert(deps, limitUsd).catch((error) => log.error({ error: safeError(error) }, "spend alert failed"));
    void sendWeeklyReport(deps).catch((error) => log.error({ error: safeError(error) }, "weekly report failed"));
  };
  run();
  const timer = setInterval(run, everyMs);
  return () => clearInterval(timer);
}
