export const QUEUE = "email";
export const RETRY_WAITS_MS = [2000, 4000, 8000, 16000, 32000];
/** The first try and 5 retries. */
export const MAX_TRIES = RETRY_WAITS_MS.length + 1;
/** Longer than a call and its save; after this a try counts as cut off. */
export const LOCK_MS = 60_000;
/** The results the owner and admins are told about. */
export const ALERTS = ["failed", "unconfirmed", "bounced"] as const;
