import { type Spend } from "@/contracts/spend";
import type { Db } from "@/core/db";
import { log, safeError } from "@/core/logger";

export const DAY = 24 * 60 * 60_000;

/** Lagos is one hour ahead of UTC all year, so the server's own time zone is never used. */
export const LAGOS = 60 * 60_000;

export const lagos = (at: Date, options: Intl.DateTimeFormatOptions) => at.toLocaleDateString("en-GB", { ...options, timeZone: "Africa/Lagos" });

export const monthName = (at: Date) => lagos(at, { month: "long", year: "numeric" });

/** The Lagos month holding this moment. */
export function monthRange(at: Date) {
  const local = new Date(at.getTime() + LAGOS);
  const start = (months: number) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + months, 1) - LAGOS);
  return { from: start(0), to: start(1) };
}

/** Every AI call counts, whatever became of it. */
export async function spend(db: Db, range?: { from: Date; to: Date }): Promise<Spend> {
  const where = range && { at: { gte: range.from, lt: range.to } };
  const sum = await db.aiCall.aggregate({ where, _sum: { costUsd: true } });
  const unknownCalls = await db.aiCall.count({ where: { ...where, costUsd: null } });
  return { usd: sum._sum.costUsd ?? 0, unknownCalls };
}

/** A figure, or null when it cannot be read. */
export const known = <T>(figure: Promise<T>) =>
  figure.catch((error) => {
    log.error({ error: safeError(error) }, "could not read a report figure");
    return null;
  });
