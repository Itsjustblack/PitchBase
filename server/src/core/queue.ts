import { Queue, Worker, type Processor, type WorkerOptions } from "bullmq";
import { Redis } from "ioredis";
import { log, safeError } from "@/core/logger";
import { within } from "@/core/within";

/** Every queue and worker is made here, so they share a prefix and shut down together. */
export function createQueues(redisUrl: string, prefix = "pitchbase") {
  const open: { close(): Promise<unknown> }[] = [];
  const connections: Redis[] = [];
  const queues = new Map<string, Queue>();

  function connect(options: { maxRetriesPerRequest: number | null }) {
    // family 0 lets Railway's private (IPv6) address resolve.
    const redis = new Redis(redisUrl, { family: 0, ...options });
    redis.on("error", (error) => log.error({ error: safeError(error) }, "redis error"));
    connections.push(redis);
    return redis;
  }

  // Adding a job gives up quickly; a worker waits for Redis for ever, as BullMQ requires.
  let producer: Redis | undefined;
  let consumer: Redis | undefined;

  function queue(name: string) {
    let found = queues.get(name);
    if (!found) {
      found = new Queue(name, { connection: (producer ??= connect({ maxRetriesPerRequest: 1 })), prefix });
      found.on("error", () => {});
      queues.set(name, found);
      open.push(found);
    }
    return found;
  }

  return {
    prefix,
    queue,
    /** The connection that gives up quickly, for the rate limits. */
    redis: () => (producer ??= connect({ maxRetriesPerRequest: 1 })),
    /** Use this, not queue().add, in request handlers: it rejects after 3 seconds. */
    async add(name: string, jobName: string, data: object, options?: Parameters<Queue["add"]>[2]) {
      return within(queue(name).add(jobName, data, options), 3000, "Redis did not answer");
    },
    worker(name: string, processor: Processor, options?: Pick<WorkerOptions, "settings">) {
      // Known to queue() too, so that wipe clears it.
      queue(name);
      const worker = new Worker(name, processor, { ...options, connection: (consumer ??= connect({ maxRetriesPerRequest: null })), prefix });
      worker.on("error", (error) => log.error({ error: safeError(error) }, "worker error"));
      open.push(worker);
      return worker;
    },
    async close({ wipe = false } = {}) {
      if (wipe) for (const q of queues.values()) await q.obliterate({ force: true });
      const down = connections.some((redis) => redis.status !== "ready");
      // A clean close never returns while Redis is unreachable.
      if (!down) await Promise.all(open.map((item) => item.close()));
      connections.forEach((redis) => redis.disconnect());
    },
  };
}
export type Queues = ReturnType<typeof createQueues>;
