import { randomUUID } from "node:crypto";
import { createQueues } from "@/core/queue";

export const REDIS_URL = "redis://localhost:6390";

/** Queues under a prefix of their own, emptied on close, so runs never collide. */
export function testQueues() {
  const queues = createQueues(REDIS_URL, `test-${randomUUID()}`);
  return { ...queues, close: () => queues.close({ wipe: true }) };
}
