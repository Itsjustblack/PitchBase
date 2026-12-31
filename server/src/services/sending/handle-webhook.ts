import { z } from "zod";
import type { SendFailReason } from "@/contracts/sending";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { verifyWebhook, type Mailer } from "@/core/integrations/mail";
import { log } from "@/core/logger";
import { SendingMessages } from "@/messages/sending";
import { settleSend, type Outcome } from "@/services/sending/settle-send";

// Every other event (delayed, complained, opened, clicked) is ignored.
const RESULTS = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.failed": "bounced",
  "email.suppressed": "bounced",
} as const;

/** The short reason behind a bounced or failed webhook; sent and delivered carry none. */
const FAIL_REASONS: Partial<Record<keyof typeof RESULTS, SendFailReason>> = {
  "email.bounced": "bounced",
  "email.failed": "bounced",
  "email.suppressed": "suppressed",
};

const eventSchema = z.object({
  type: z.enum(Object.keys(RESULTS) as (keyof typeof RESULTS)[]),
  data: z.object({
    email_id: z.string().optional(),
    // Only our client emails carry this tag; notices and invites do not.
    tags: z.object({ send_id: z.uuid() }),
    bounce: z.object({ message: z.string() }).optional().catch(undefined),
    failed: z.object({ reason: z.string() }).optional().catch(undefined),
  }),
});

/** Why it did not arrive, in plain words. */
function reasonFor(type: keyof typeof RESULTS, { bounce, failed }: z.infer<typeof eventSchema>["data"]) {
  if (type === "email.suppressed") {
    return SendingMessages.SUPPRESSED;
  }
  if (type === "email.failed") return SendingMessages.couldNotSend(failed ? `: ${failed.reason.replaceAll("_", " ")}` : "");
  if (type !== "email.bounced") return "";
  // Quoted and closed, so the next sentence on screen does not run into theirs.
  const said = bounce ? ` It said: "${bounce.message.slice(0, 300)}".` : "";
  return SendingMessages.bounced(said);
}

type Deps = { db: Db; mail: Mailer; clientUrl: string; webhookSecret?: string };

export async function handleResendEvent(deps: Deps, rawBody: unknown, headers: Record<string, unknown>) {
  if (!deps.webhookSecret) {
    log.error("a webhook arrived but RESEND_WEBHOOK_SECRET is not set");
    throw new HttpError(503, SendingMessages.WEBHOOKS_OFF);
  }
  let body: unknown;
  try {
    body = verifyWebhook(String(rawBody), headers, deps.webhookSecret);
  } catch {
    log.error("refused a webhook: bad or old signature");
    throw new HttpError(401, SendingMessages.BAD_SIGNATURE);
  }
  // 200 for anything that is not ours, or Resend would retry it for a day.
  const event = eventSchema.safeParse(body);
  if (event.success) {
    const { type, data } = event.data;
    const emailId = data.tags.send_id;
    const status: Outcome["status"] = RESULTS[type];
    // A database error answers 500, so Resend tries again later.
    const changed = await settleSend(deps, emailId, { status, reason: reasonFor(type, data), providerId: data.email_id, failReason: FAIL_REASONS[type] });
    // Delivered is final, but someone may want to know.
    if (!changed && status === "bounced" && (await deps.db.email.count({ where: { id: emailId, status: "delivered" } }))) {
      log.warn({ emailId }, "a bounce arrived after delivery and was ignored");
    }
  }
}
