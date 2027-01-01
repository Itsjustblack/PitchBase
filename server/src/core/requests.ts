import type { Db } from "@/core/db";

const HOUR_MS = 60 * 60_000;
const hourOf = (time: number) => Math.floor(time / HOUR_MS) * HOUR_MS;

/** Replies not yet in the database; saved every few seconds, so one busy row is not written on every request. */
let unsaved = new Map<number, { ok: number; failed: number }>();

function add(hour: number, ok: number, failed: number) {
  const count = unsaved.get(hour) ?? { ok: 0, failed: 0 };
  unsaved.set(hour, { ok: count.ok + ok, failed: count.failed + failed });
}

/** A reply we sent. 5xx is ours; a 4xx is the caller being told no, which is the server working. */
export function countReply(status: number) {
  const failed = status >= 500;
  add(hourOf(Date.now()), failed ? 0 : 1, failed ? 1 : 0);
}

/** Adds the waiting counts to the database. Any that cannot be saved wait for the next try. */
export async function saveReplies(db: Db) {
  const batch = unsaved;
  unsaved = new Map();
  let problem: unknown;
  for (const [hour, { ok, failed }] of batch) {
    try {
      await db.$executeRaw`
        INSERT INTO request_counts (hour, ok, failed) VALUES (${new Date(hour)}, ${ok}, ${failed})
        ON CONFLICT (hour) DO UPDATE SET ok = request_counts.ok + EXCLUDED.ok, failed = request_counts.failed + EXCLUDED.failed`;
    } catch (error) {
      add(hour, ok, failed);
      problem = error;
    }
  }
  if (problem) throw problem;
}

/** For tests only. */
export const forgetReplies = () => unsaved.clear();
