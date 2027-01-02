import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import { sendSpendAlert } from "@/services/report/send-spend-alert";
import { sendWeeklyReport } from "@/services/report/send-weekly-report";

type Deps = { db: Db; mail: Mailer; clientUrl: string };

const SPEND_MS = 3 * 60 * 60_000;
const WEEKLY_MS = 60_000;

/** Checks the AI cost every 3 hours and for a due weekly report every minute; returns how to stop. */
export function startReports(deps: Deps, limitUsd: number, { spendMs = SPEND_MS, weeklyMs = WEEKLY_MS } = {}) {
  const checkSpend = () => void sendSpendAlert(deps, limitUsd).catch((error) => log.error({ error: safeError(error) }, "spend alert failed"));
  const checkWeekly = () => void sendWeeklyReport(deps).catch((error) => log.error({ error: safeError(error) }, "weekly report failed"));
  checkSpend();
  checkWeekly();
  const timers = [setInterval(checkSpend, spendMs), setInterval(checkWeekly, weeklyMs)];
  return () => timers.forEach((timer) => clearInterval(timer));
}
