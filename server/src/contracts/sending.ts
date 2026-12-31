
export type SendStatus = "waiting" | "sent" | "failed" | "unconfirmed" | "delivered" | "bounced" | "not_sent";

/** Short reason for a failed, unconfirmed or bounced send; the long text stays in Email.error for debugging. */
export type SendFailReason = "refused" | "rate_limited" | "quota" | "key" | "no_answer" | "bounced" | "suppressed";
export const FAIL_LABELS: Record<SendFailReason, string> = {
  refused: "Resend refused it",
  rate_limited: "Resend was too busy",
  quota: "The email limit is used up",
  key: "Resend did not accept our key",
  no_answer: "No answer from Resend, so it may have gone",
  bounced: "The client's mail server refused it",
  suppressed: "The address is on Resend's blocked list",
};

/** Reply of GET /api/proposals/:id/send: the latest send, if any. reason says why it did not go. */
export type SendState = { latest: { id: string; status: SendStatus; to: string; cc: string | null; at: string; reason: string; failReason: SendFailReason | null } | null };
