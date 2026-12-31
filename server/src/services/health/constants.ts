/** A client email still waiting this long after Send means sending is broken. */
export const STUCK_MS = 5 * 60_000;
/** Under the 5 seconds an uptime monitor waits by default. */
export const ANSWER_MS = 3000;
export const NO_DATABASE = "the database did not answer";
