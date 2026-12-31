import { Resend, type CreateEmailResponse } from "resend";

export type Email = { to: string; subject: string; html: string; text?: string; replyTo?: string; cc?: string; tags?: { name: string; value: string }[] };

/** Resend's own reply shape, so callers can tell a refusal from no answer. */
export type Mailer = (email: Email, idempotencyKey?: string) => Promise<CreateEmailResponse>;

/** Returns the event if Resend signed these exact bytes in the last 5 minutes; throws otherwise. Calls nothing. */
export function verifyWebhook(payload: string, headers: Record<string, unknown>, webhookSecret: string): unknown {
  const header = (name: string) => String(headers[name] ?? "");
  const signed = { id: header("svix-id"), timestamp: header("svix-timestamp"), signature: header("svix-signature") };
  // The SDK wants a key to be built, but checking a signature never uses it.
  return new Resend("re_signature_check_only").webhooks.verify({ payload, headers: signed, webhookSecret });
}

export function resendMail(apiKey: string, from: string): Mailer {
  const resend = new Resend(apiKey);
  return (email, idempotencyKey) => resend.emails.send({ from, ...email }, { idempotencyKey });
}
