import { pino } from "pino";
import { underTest } from "@/core/env";
import { report, sendLog, type LogFields } from "@/core/monitoring";

// Dev reads a human line; prod writes one JSON object a line, which Grafana and the like can search.
const isDev = !underTest && process.env.NODE_ENV !== "production";

/** Dev only, inside server/: each run adds to it. Live logs stay on Brimble and Sentry. */
const LOG_FILE = "logs/app.log";

// The request line says it all, so its fields are not printed again underneath.
const readable = { ignore: "pid,hostname,req,res,responseTime,err" };

export const log = pino(
  {
    hooks: {
      // Lines also go to Sentry: give each a fixed message, and any error as safeError(error).
      logMethod(args, method, level) {
        const [first, second] = args as unknown[];
        const message = String(second ?? first);
        // bindings() holds what a child logger adds, such as the request.
        sendLog(level, message, { ...this.bindings(), ...(typeof first === "object" ? (first as LogFields) : {}) });
        if (level >= 50) report(message, (first as LogFields).error);
        method.apply(this, args);
      },
    },
    ...(isDev
      ? {
          transport: {
            targets: [
              { target: "pino-pretty", options: { ...readable, colorize: true, translateTime: "HH:MM:ss" } },
              { target: "pino-pretty", options: { ...readable, colorize: false, translateTime: "yyyy-mm-dd HH:MM:ss 'UTC'", destination: LOG_FILE, mkdir: true } },
            ],
          },
        }
      : { base: { service: "pitchbase-server" }, timestamp: pino.stdTimeFunctions.isoTime, formatters: { level: (label: string) => ({ level: label }) } }),
  },
  // Tests print nothing.
  underTest ? { write: () => {} } : undefined,
);

/** A rejected Prisma query is printed with its values, so only the last line (the reason) is kept. */
const safeMessage = (error?: Error) => (error?.name?.startsWith("PrismaClient") ? error.message.trim().split("\n").at(-1) : error?.message);

/** Error messages can carry client details, so log only what is safe. */
export function safeError(error: unknown) {
  const err = error as Error & { code?: string; cause?: Error & { code?: string } };
  const root = err?.cause ?? err;
  return {
    name: root?.name,
    code: root?.code,
    message: safeMessage(root),
    stack: err?.stack?.split("\n").filter((line) => line.startsWith("    at ")).join("\n"),
  };
}
