import { spendText } from "@/contracts/spend";
import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { wasTold } from "@/repository/notice";
import { listAdminIds } from "@/repository/user";
import { notify, type EmailBody } from "@/services/notice/notify";
import { DAY, known, LAGOS, lagos, monthName, monthRange, spend } from "@/services/report/utils";

type Deps = { db: Db; mail: Mailer; clientUrl: string };

const HOUR = 60 * 60_000;
/** After Wednesday a week's report is old news, and only one week is ever due. */
const LATE_MS = 3 * DAY - 9 * HOUR;

/** The Monday-to-Sunday week, in Lagos, whose report is due now; null outside Monday 9:00 to Wednesday night. */
function dueWeek(now: Date) {
  const local = new Date(now.getTime() + LAGOS);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday) - LAGOS;
  const late = now.getTime() - (monday + 9 * HOUR);
  return late >= 0 && late < LATE_MS ? { from: new Date(monday - 7 * DAY), to: new Date(monday) } : null;
}

/** Sends the due weekly report to the admins, unless it has gone. */
export async function sendWeeklyReport(deps: Deps, now = new Date()) {
  const week = dueWeek(now);
  if (!week) return;
  const { db } = deps;
  const admins = await listAdminIds(db);
  const eventKey = `weekly-report:${week.from.toISOString()}`;
  if (await wasTold(db, admins, eventKey)) return;

  const sunday = new Date(week.to.getTime() - DAY);
  const month = { from: monthRange(sunday).from, to: week.to };
  const weekCost = spendText(await known(spend(db, week)));
  const monthCost = spendText(await known(spend(db, month)));
  // A proposal counts once a week, and a later bounce does not remove it: Resend did take it.
  const where = { action: "email_sent", at: { gte: week.from, lt: week.to } };
  const rows = await known(db.activityEntry.findMany({ where, distinct: ["proposalId"], select: { proposalId: true } }));
  const sent = rows ? String(rows.length) : "unknown";

  const day = (at: Date) => lagos(at, { day: "numeric", month: "long" });
  const dates = `${day(week.from)} to ${day(sunday)} ${lagos(sunday, { year: "numeric" })}`;
  // The bell holds every figure, so a failed email loses nothing.
  const message = `Weekly report for ${dates}: AI cost ${weekCost}, ${monthCost} so far in ${monthName(sunday)}, proposals sent: ${sent}.`;
  const email: EmailBody = {
    subject: `Weekly report, ${dates}`,
    intro: `Here is the week of Monday ${day(week.from)} to Sunday ${day(sunday)} (Lagos time).`,
    facts: [
      ["AI cost that week", weekCost],
      [`AI cost in ${monthName(sunday)}, up to Sunday ${day(sunday)}`, monthCost],
      ["Proposals sent that week", sent],
    ],
  };
  await notify(deps, admins, { eventKey, message, path: "/proposals", email });
}
