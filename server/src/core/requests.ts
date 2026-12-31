import { STATUS_HOURS, type Bucket } from "@/contracts/status";

const HOUR_MS = 60 * 60_000;
const hourOf = (time: number) => Math.floor(time / HOUR_MS) * HOUR_MS;

/** Counted in memory, so these figures start again whenever the server restarts. */
const counts = new Map<number, { ok: number; failed: number }>();
let startedAt = new Date();

/** A reply we sent. 5xx is ours; a 4xx is the caller being told no, which is the server working. */
export function countReply(status: number) {
  const hour = hourOf(Date.now());
  const bucket = counts.get(hour) ?? { ok: 0, failed: 0 };
  if (status >= 500) bucket.failed++;
  else bucket.ok++;
  counts.set(hour, bucket);
  for (const old of counts.keys()) if (old < hour - STATUS_HOURS * HOUR_MS) counts.delete(old);
}

/** One bucket per hour, oldest first, with empty hours filled in. */
export function replyBuckets(now = new Date()): Bucket[] {
  const latest = hourOf(now.getTime());
  return Array.from({ length: STATUS_HOURS }, (_, i) => {
    const hour = latest - (STATUS_HOURS - 1 - i) * HOUR_MS;
    const { ok = 0, failed = 0 } = counts.get(hour) ?? {};
    return { hour: new Date(hour).toISOString(), ok, failed };
  });
}

export const countingSince = () => startedAt;

/** For tests only. */
export function forgetReplies(now = new Date()) {
  counts.clear();
  startedAt = now;
}
