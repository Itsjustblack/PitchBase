import type { ErrorRequestHandler } from "express";
import type { z } from "zod";
import { log, safeError } from "@/core/logger";
import { CommonMessages } from "@/messages/common";

/** Throw this to answer with a status and a message the user may see. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Checks input and answers 400 with the first problem. */
export function read<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  throw new HttpError(400, `${issue!.path.join(".") || "Request"}: ${issue!.message}`);
}

/** Only express.json marks its own refusals with a type; a 4xx from an outside service has none. */
const fromBodyParser = (error: { type?: string; status?: number }) =>
  typeof error.type === "string" && error.type.startsWith("entity.") && !!error.status && error.status >= 400 && error.status < 500;

export const handleErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) return void res.status(error.status).json({ error: error.message });
  if (fromBodyParser(error)) return void res.status(error.status).json({ error: CommonMessages.UNREADABLE_REQUEST });
  // Anything else is ours to fix, whatever status it carries: Supabase and Resend both throw 4xx errors of their own.
  log.error({ error: safeError(error) }, "request failed");
  res.status(500).json({ error: CommonMessages.SOMETHING_WENT_WRONG });
};
