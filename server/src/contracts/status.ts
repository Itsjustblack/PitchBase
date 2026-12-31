/** How many hourly buckets the status page shows. */
export const STATUS_HOURS = 24;

export const SERVICE_KEYS = ["requests", "ai", "proposals", "emails"] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];

/** One hour of a service's work. `hour` is the start of the hour. */
export type Bucket = { hour: string; ok: number; failed: number };

/**
 * One service. Null figures mean they could not be read, so the row never reads green.
 * `pending` is work that has neither succeeded nor failed yet, such as an email still waiting.
 */
export type ServiceStatus = {
  key: ServiceKey;
  name: string;
  /** What success and failure mean for this one, in the reader's words. */
  about: string;
  ok: number | null;
  failed: number | null;
  pending: number | null;
  buckets: Bucket[] | null;
  /** Shown under the row when the figures need a caveat, such as counting only since the last restart. */
  note?: string;
  /** When this service's own counting started, where that is not the whole window. */
  countedSince?: string;
};

/** Reply of GET /api/status: the last 24 hours, newest hour last. */
export type StatusReport = { since: string; now: string; services: ServiceStatus[] };

/** Nothing failed and nothing is missing. A null figure is never "good". */
export function serviceState({ ok, failed, buckets }: ServiceStatus): "good" | "bad" | "unknown" {
  if (ok === null || failed === null || !buckets) return "unknown";
  return failed > 0 ? "bad" : "good";
}

/** The share of finished work that succeeded, or null when there is nothing to divide. */
export function successRate({ ok, failed }: ServiceStatus): number | null {
  if (ok === null || failed === null) return null;
  const done = ok + failed;
  return done === 0 ? null : (ok / done) * 100;
}
