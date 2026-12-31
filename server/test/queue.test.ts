import { Redis } from "ioredis";
import { describe, expect, it } from "vitest";
import { createQueues } from "@/core/queue";
import { REDIS_URL, testQueues } from "./redis";

describe("queues", () => {
  it("hands a job to a worker, only under the same prefix, then cleans up", async () => {
    const mine = testQueues();
    const other = testQueues();
    let stolen = 0;
    other.worker("demo", async () => void stolen++);
    const done = new Promise((resolve) => mine.worker("demo", async (job) => resolve(job.data)));

    await mine.queue("demo").add("job", { n: 1 });
    expect(await done).toEqual({ n: 1 });
    expect(stolen).toBe(0);

    await mine.close();
    await other.close();
    const redis = new Redis(REDIS_URL);
    expect(await redis.keys(`${mine.prefix}:*`)).toEqual([]);
    expect(await redis.keys(`${other.prefix}:*`)).toEqual([]);
    await redis.quit();
  });

  it("fails fast, instead of hanging, when Redis is down", async () => {
    const queues = createQueues("redis://localhost:1", "test-down");
    await expect(queues.add("demo", "job", {})).rejects.toThrow();
    await queues.close();
  }, 8_000);
});
