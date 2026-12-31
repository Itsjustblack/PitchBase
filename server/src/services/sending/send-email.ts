import type { SendFailReason } from "@/contracts/sending";
import type { Db } from "@/core/db";
import type { Mailer } from "@/core/integrations/mail";
import { log, safeError } from "@/core/logger";
import { within } from "@/core/within";
import type { Email } from "@/generated/prisma/client";
import { SendingMessages } from "@/messages/sending";
import { retrySave } from "@/services/drafting/record";
import { LOCK_MS, MAX_TRIES, RETRY_WAITS_MS } from "@/services/sending/constants";
import { settleSend, type Outcome } from "@/services/sending/settle-send";

type Deps = { db: Db; mail: Mailer; clientUrl: string };

const CALL_TIMEOUT_MS = 10_000;
/** Resend forgets idempotency keys after 24 hours; stop an hour early. */
const KEY_LIFE_MS = 23 * 60 * 60_000;

/** The only clear refusals that can pass by themselves; every other one is permanent. */
const WORTH_RETRYING = ["rate_limit_exceeded", "resource_locked"];
const PLAIN: { [name: string]: string } = {
  rate_limit_exceeded: SendingMessages.TOO_BUSY,
  daily_quota_exceeded: SendingMessages.DAILY_QUOTA,
  monthly_quota_exceeded: SendingMessages.MONTHLY_QUOTA,
  missing_api_key: SendingMessages.BAD_KEY,
  invalid_api_key: SendingMessages.BAD_KEY,
  restricted_api_key: SendingMessages.BAD_KEY,
  suspended_api_key: SendingMessages.BAD_KEY,
};

/** The short reason behind each of Resend's refusal names; anything else is a plain refusal. */
const FAIL_REASON: { [name: string]: SendFailReason } = {
  rate_limit_exceeded: "rate_limited",
  daily_quota_exceeded: "quota",
  monthly_quota_exceeded: "quota",
  missing_api_key: "key",
  invalid_api_key: "key",
  restricted_api_key: "key",
  suspended_api_key: "key",
};

/** What one call to Resend told us. "unclear" means it may have gone. */
type Answer = { kind: "accepted"; providerId?: string } | { kind: "retry" | "permanent" | "unclear" | "no_answer"; reason: string; failReason: SendFailReason };

async function callResend(mail: Mailer, record: Email, timeoutMs: number): Promise<Answer> {
  const { id, to, replyTo, cc, subject, html, text } = record;
  try {
    const email = { to, replyTo, ...(cc ? { cc } : {}), subject, html, text, tags: [{ name: "send_id", value: id }] };
    const { data, error } = await within(mail(email, id), timeoutMs, "timeout");
    if (!error) return { kind: "accepted", providerId: data?.id };
    const { name, statusCode, message } = error;
    // Only the name is logged: Resend's message can quote addresses.
    log.warn({ emailId: id, reason: name, statusCode }, "resend did not accept an email");
    // An earlier call with this key reached Resend, so sending again is pointless and calling it failed is wrong.
    if (name === "invalid_idempotent_request") return { kind: "unclear", reason: SendingMessages.NO_ANSWER, failReason: "no_answer" };
    if (name === "application_error" || name === "concurrent_idempotent_requests" || !statusCode || statusCode >= 500) {
      return { kind: "no_answer", reason: SendingMessages.NO_ANSWER, failReason: "no_answer" };
    }
    const reason = PLAIN[name] ?? SendingMessages.refused(message);
    return { kind: WORTH_RETRYING.includes(name) ? "retry" : "permanent", reason, failReason: FAIL_REASON[name] ?? "refused" };
  } catch (error) {
    log.warn({ emailId: id, error: safeError(error) }, "no answer from resend");
    return { kind: "no_answer", reason: SendingMessages.NO_ANSWER, failReason: "no_answer" };
  }
}

/** The worker's job: one try. Returns how long to wait before the next, or null when there is none to make. */
export async function sendEmail(deps: Deps, emailId: string, { waitsMs = RETRY_WAITS_MS, callTimeoutMs = CALL_TIMEOUT_MS } = {}) {
  const { db, mail } = deps;
  const email = await db.email.findUnique({ where: { id: emailId } });
  if (!email || email.status !== "waiting") return null;
  const { tries, refused, firstTryAt } = email;
  const now = new Date();
  const free = !email.lockedUntil || email.lockedUntil < now;
  // Too old for the key to protect us, or no tries left: a crash can leave either.
  const tooOld = !!firstTryAt && now.getTime() - firstTryAt.getTime() > KEY_LIFE_MS;
  if (free && (tooOld || tries >= MAX_TRIES)) {
    const unanswered = tooOld || refused < tries;
    const outcome: Outcome = unanswered
      ? { status: "unconfirmed", reason: SendingMessages.NO_ANSWER, failReason: "no_answer" }
      : { status: "failed", reason: email.error, failReason: email.failReason ?? "refused" };
    await settleSend(deps, emailId, outcome);
    return null;
  }

  // Claims the try and counts it before calling, so only one worker calls and a crash cannot lose the count.
  const { count } = await db.email.updateMany({
    where: { id: emailId, status: "waiting", tries, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { tries: tries + 1, firstTryAt: firstTryAt ?? now, lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  if (!count) return null;

  const answer = await callResend(mail, email, callTimeoutMs);
  if (answer.kind === "accepted") {
    await retrySave(() => settleSend(deps, emailId, { status: "sent", providerId: answer.providerId }));
    return null;
  }
  const refusedNow = refused + (answer.kind === "retry" || answer.kind === "permanent" ? 1 : 0);
  if (answer.kind === "permanent" || answer.kind === "unclear" || tries + 1 >= MAX_TRIES) {
    // Any try without an answer may have gone, so it is never called failed.
    const gap = refusedNow < tries + 1;
    const outcome: Outcome = gap
      ? { status: "unconfirmed", reason: SendingMessages.NO_ANSWER, failReason: "no_answer" }
      : { status: "failed", reason: answer.reason, failReason: answer.failReason };
    await retrySave(() => settleSend(deps, emailId, outcome));
    return null;
  }
  await db.email.updateMany({ where: { id: emailId, status: "waiting" }, data: { refused: refusedNow, error: answer.reason, failReason: answer.failReason, lockedUntil: null } });
  return waitsMs[tries]!;
}
