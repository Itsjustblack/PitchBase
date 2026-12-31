import type { HealthReport } from "@/contracts/health";
import type { Db } from "@/core/db";
import { within } from "@/core/within";
import { ANSWER_MS, NO_DATABASE, STUCK_MS } from "@/services/health/constants";
import { known } from "@/services/report/utils";

const DAY = 24 * 60 * 60_000;

/** A number_check reply did answer; the draft then asks again or keeps the form's words. */
const ANSWERED = ["ok", "number_check"];

/** The admins' counts for the last 24 hours. Each figure that cannot be read is null. */
export async function healthReport(db: Db, now = new Date()): Promise<HealthReport> {
  const since = new Date(now.getTime() - DAY);
  const read = <T>(figure: PromiseLike<T>) => known(within(figure, ANSWER_MS, NO_DATABASE));
  const failedDrafts = { action: "draft_failed", at: { gte: since } };

  const [reachable, calls, created, failed, sends] = await Promise.all([
    read(db.user.count()),
    read(db.aiCall.findMany({ where: { at: { gte: since } }, select: { outcome: true } })),
    read(db.proposal.count({ where: { createdAt: { gte: since } } })),
    // One per proposal, however often it was retried.
    read(db.activityEntry.findMany({ where: failedDrafts, distinct: ["proposalId"], select: { proposalId: true } })),
    // One row per Send click: its retries and any hand-settling change that row.
    read(db.email.findMany({ where: { OR: [{ createdAt: { gte: since } }, { status: "waiting" }] }, select: { status: true, createdAt: true } })),
  ]);

  const emails = (...statuses: string[]) => sends && sends.filter((s) => statuses.includes(s.status)).length;
  const answered = calls && calls.filter((call) => ANSWERED.includes(call.outcome)).length;
  return {
    database: reachable !== null,
    aiCalls: { succeeded: answered, failed: calls && calls.length - answered! },
    proposals: { created, draftsFailed: failed && failed.length },
    emails: {
      sent: emails("sent", "delivered"),
      failed: emails("failed", "not_sent"),
      bounced: emails("bounced"),
      unconfirmed: emails("unconfirmed"),
      waiting: emails("waiting"),
      stuck: sends && sends.filter((s) => s.status === "waiting" && now.getTime() - s.createdAt.getTime() > STUCK_MS).length,
    },
  };
}
