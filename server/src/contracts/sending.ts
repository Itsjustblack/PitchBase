
export type SendStatus = "waiting" | "sent" | "failed" | "unconfirmed" | "delivered" | "bounced" | "not_sent";

/** Short reason for a failed, unconfirmed or bounced send; the long text stays in Email.error for debugging. */
export type SendFailReason = "refused" | "rate_limited" | "quota" | "key" | "no_answer" | "bounced" | "suppressed";

/** Reply of GET /api/proposals/:id/send: the latest send, if any. reason says why it did not go. */
export type SendState = { latest: { id: string; status: SendStatus; to: string; cc: string | null; at: string; reason: string; failReason: SendFailReason | null } | null };
