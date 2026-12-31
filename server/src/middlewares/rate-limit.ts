import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { Request, RequestHandler } from "express";
import type { Queues } from "@/core/queue";
import { log, safeError } from "@/core/logger";
import { HttpError } from "@/core/errors";
import { within } from "@/core/within";
import { CommonMessages } from "@/messages/common";

/** Requests a minute from one address: to any one endpoint, and to all of them together. */
export const PER_ENDPOINT = 300;
export const PER_CALLER = 1000;

// Adds one to every counter, or to none when any is already full.
const TAKE = `
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('get', key) or '0') >= tonumber(ARGV[i + 1]) then return 0 end
end
for _, key in ipairs(KEYS) do
  if redis.call('incr', key) == 1 then redis.call('pexpire', key, ARGV[1]) end
end
return 1`;
// Only counters that still exist, so an expired one does not come back with no expiry.
const GIVE_BACK = `
for _, key in ipairs(KEYS) do
  if redis.call('exists', key) == 1 then redis.call('decr', key) end
end`;

/** Only a header our host's proxy writes is believed; otherwise a caller could make one up. */
export function callerOf(req: Request, callerHeader?: string) {
  const sent = callerHeader ? req.get(callerHeader) : undefined;
  return sent && isIP(sent) ? sent : (req.socket.remoteAddress ?? "");
}

let warnedAt = 0;

/** Runs a script, or answers null when Redis can't: requests are then let through. */
async function run(queues: Queues, script: string, keys: string[], ...args: number[]) {
  try {
    const redis = queues.redis();
    // Don't make each request wait while Redis is known to be down.
    if (["reconnecting", "close", "end"].includes(redis.status)) throw new Error("Redis is not connected");
    return await within(redis.eval(script, keys.length, ...keys, ...args), 1000, "Redis did not answer");
  } catch (error) {
    // Once a minute, so an outage does not flood the log.
    if (Date.now() - warnedAt > 60_000) {
      warnedAt = Date.now();
      log.error({ error: safeError(error) }, "rate limits are off: Redis failed");
    }
    return null;
  }
}

/** Counts one try against each [name, limit], or throws. Call the result to give the try back. */
export async function take(queues: Queues, windowMs: number, ...rules: [name: string, limit: number][]) {
  // Hashed, so no email or IP address is stored in Redis.
  const keys = rules.map(([name]) => `${queues.prefix}:limit:${createHash("sha256").update(name).digest("base64url")}`);
  const allowed = await run(queues, TAKE, keys, windowMs, ...rules.map(([, limit]) => limit));
  if (allowed === 0) throw new HttpError(429, CommonMessages.TOO_MANY);
  return async () => {
    if (allowed) await run(queues, GIVE_BACK, keys);
  };
}

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** Limits every endpoint, counting all records of one route together. */
export function limitRequests(queues: Queues, callerHeader?: string): RequestHandler {
  return async (req, _res, next) => {
    const ip = callerOf(req, callerHeader);
    // Express ignores case and a trailing slash, so the count must too.
    const path = req.path.toLowerCase().replace(ID, ":id").replace(/(?<=.)\/+$/, "");
    await take(queues, 60_000, [`all:${ip}`, PER_CALLER], [`${req.method} ${path}:${ip}`, PER_ENDPOINT]);
    next();
  };
}
