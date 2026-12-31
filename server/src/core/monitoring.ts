import * as Sentry from "@sentry/node";

/** The same fault is sent once an hour, so one outage cannot use up the free plan. */
const REPEAT_MS = 60 * 60_000;
const lastSent = new Map<string, number>();

/** Keeps only what says where it broke: no messages, requests, people or breadcrumbs. */
function strip(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const { event_id, timestamp, platform, level, environment, fingerprint, tags } = event;
  const values = event.exception?.values?.map(({ type, mechanism, stacktrace }) => ({
    type,
    value: String(tags?.where ?? "crash"),
    mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
    stacktrace: stacktrace && { frames: stacktrace.frames?.map(({ filename, function: name, lineno, colno, in_app }) => ({ filename, function: name, lineno, colno, in_app })) },
  }));
  return { type: undefined, event_id, timestamp, platform, level, environment, fingerprint, tags, exception: { values } };
}

/** Does nothing when the DSN is blank. `transport` is for tests, which keep what would be sent. */
export function startSentry(dsn: string | undefined, environment: string, transport?: Sentry.NodeOptions["transport"]) {
  lastSent.clear();
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment,
    // None of the defaults: they collect headers, bodies, cookies and addresses.
    defaultIntegrations: false,
    integrations: [Sentry.onUncaughtExceptionIntegration()],
    sendClientReports: false,
    beforeSend: strip,
    // The machine's name is added by Sentry itself.
    beforeSendLog: (line) => {
      delete line.attributes?.["server.address"];
      return line;
    },
    ...(transport && { transport }),
  });
}

/** Called for every error line in the log. `where` is our own fixed wording. */
export function report(where: string, error?: { name?: string; code?: string; stack?: string }) {
  if (!Sentry.isEnabled()) return;
  const name = error?.name ?? "Error";
  const code = error?.code ?? "";
  const key = `${where}|${name}|${code}`;
  if (Date.now() - (lastSent.get(key) ?? 0) < REPEAT_MS) return;
  lastSent.set(key, Date.now());
  const found = new Error(where);
  found.name = name;
  found.stack = `${name}: ${where}\n${error?.stack ?? ""}`;
  Sentry.captureException(found, { fingerprint: [where, name, code], tags: { where, ...(code && { code }) } });
}

export type LogFields = {
  req?: { method?: string; path?: string };
  res?: { status?: number; statusCode?: number };
  responseTime?: number;
  error?: { name?: string; code?: string; stack?: string };
} & Record<string, unknown>;

/** The only other fields sent; anything not listed stays in our own logs. */
const SENT = ["proposalId", "materialId", "emailId", "noticeId", "statusCode", "model", "inputTokens", "outputTokens"];

/** Copies a log line to Sentry Logs. Error messages and stacks are left out. */
export function sendLog(level: number, message: string, fields: LogFields) {
  if (!Sentry.isEnabled() || level < 30) return;
  const { req, res, responseTime, error } = fields;
  // Uptime checks arrive every few seconds and would use up the plan.
  if (level < 40 && req?.path?.startsWith("/health/")) return;
  if (level < 40 && req?.path === "/health") return;
  const found = {
    ...Object.fromEntries(SENT.map((key) => [key, fields[key]])),
    method: req?.method,
    path: req?.path,
    status: res?.statusCode ?? res?.status,
    responseTime,
    errorName: error?.name,
    errorCode: error?.code,
  };
  const attributes = Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined));
  Sentry.logger[level >= 50 ? "error" : level >= 40 ? "warn" : "info"](message, attributes);
}

/** Waits for reports still on their way; used before the server exits. */
export const flushReports = () => Sentry.flush(2000);
