import { STATUS_HOURS, type Bucket, type ServiceStatus, type StatusReport } from "@/contracts/status";
import type { Db } from "@/core/db";
import { saveReplies } from "@/core/requests";
import { ANSWER_MS, NO_DATABASE } from "@/services/health/constants";
import { known } from "@/services/report/utils";
import { within } from "@/core/within";

const HOUR_MS = 60 * 60_000;

/** An AI call with one of these outcomes did answer; the draft then asks again or keeps the form's words. */
const AI_ANSWERED = ["ok", "number_check"];
const EMAIL_SENT = ["sent", "delivered"];
const EMAIL_FAILED = ["failed", "not_sent", "bounced", "unconfirmed"];

/** count: how many share this hour and result; 1 when left out. */
type Event = { at: Date; result: "ok" | "failed" | "pending"; count?: number };

/** Events into one bucket per hour, oldest first, with quiet hours left at zero. */
function intoHours(events: Event[], now: Date): Bucket[] {
  const latest = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const buckets = new Map<number, Bucket>();
  for (let i = 0; i < STATUS_HOURS; i++) {
    const hour = latest - (STATUS_HOURS - 1 - i) * HOUR_MS;
    buckets.set(hour, { hour: new Date(hour).toISOString(), ok: 0, failed: 0 });
  }
  for (const { at, result, count = 1 } of events) {
    if (result === "pending") continue;
    const bucket = buckets.get(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
    if (bucket) bucket[result] += count;
  }
  return [...buckets.values()];
}

/** One row, or a row of nulls when the figures could not be read. */
function toService(key: ServiceStatus["key"], name: string, about: string, events: Event[] | null, now: Date): ServiceStatus {
  if (!events) return { key, name, about, ok: null, failed: null, pending: null, buckets: null };
  const count = (result: Event["result"]) => events.reduce((sum, e) => sum + (e.result === result ? (e.count ?? 1) : 0), 0);
  return { key, name, about, ok: count("ok"), failed: count("failed"), pending: count("pending"), buckets: intoHours(events, now) };
}

/** Whole hours, as that is how replies are counted. Saves the waiting ones first, so the page is up to date. */
async function countedReplies(db: Db, now: Date) {
  await saveReplies(db);
  const first = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - (STATUS_HOURS - 1) * HOUR_MS;
  return db.requestCount.findMany({ where: { hour: { gte: new Date(first) } } });
}

/** The last 24 hours of each service, for the admins' status page. */
export async function statusReport(db: Db, now = new Date()): Promise<StatusReport> {
  const since = new Date(now.getTime() - STATUS_HOURS * HOUR_MS);
  const read = <T>(figure: PromiseLike<T>) => known(within(figure, ANSWER_MS, NO_DATABASE));

  const [replies, calls, drafts, emails] = await Promise.all([
    read(countedReplies(db, now)),
    read(db.aiCall.findMany({ where: { at: { gte: since } }, select: { at: true, outcome: true } })),
    read(db.activityEntry.findMany({ where: { at: { gte: since }, action: { in: ["draft_generated", "draft_failed"] } }, select: { at: true, action: true } })),
    read(db.email.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true, status: true } })),
  ]);

  return {
    since: since.toISOString(),
    now: now.toISOString(),
    services: [
      toService(
        "requests",
        "Requests to our server",
        "Every call the app made. A failure is a 500 from us, not a request we refused on purpose.",
        replies &&
          replies.flatMap(({ hour, ok, failed }): Event[] => [
            { at: hour, result: "ok", count: ok },
            { at: hour, result: "failed", count: failed },
          ]),
        now,
      ),
      toService(
        "ai",
        "Claude AI calls",
        "Reading notes and writing proposals. A failure is a call Claude refused, cut off, or never answered.",
        calls && calls.map(({ at, outcome }) => ({ at, result: AI_ANSWERED.includes(outcome) ? "ok" : "failed" })),
        now,
      ),
      toService(
        "proposals",
        "Proposals generated",
        "Whole drafts written by Claude. A failure is a draft that gave up and offered Retry.",
        drafts && drafts.map(({ at, action }) => ({ at, result: action === "draft_generated" ? "ok" : "failed" })),
        now,
      ),
      toService(
        "emails",
        "Emails to clients",
        "One row per Send. A failure is a send that was refused, bounced, or could not be confirmed.",
        emails &&
          emails.map(({ createdAt, status }) => ({
            at: createdAt,
            result: EMAIL_SENT.includes(status) ? "ok" : EMAIL_FAILED.includes(status) ? "failed" : "pending",
          })),
        now,
      ),
    ],
  };
}
