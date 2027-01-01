import type { SendFailReason } from "@/contracts/sending";
import { SendingMessages } from "@/messages/sending";

const PLAIN: Partial<Record<SendFailReason, string>> = {
  rate_limited: SendingMessages.TOO_BUSY_PLAIN,
  quota: SendingMessages.LIMIT_PLAIN,
  key: SendingMessages.ACCOUNT_PLAIN,
  no_answer: SendingMessages.NO_ANSWER_PLAIN,
  suppressed: SendingMessages.BLOCKED_PLAIN,
};

/** Why a send did not go, for people to read. The exact words we were given stay in Email.error. */
export function plainReason({ error, failReason }: { error: string; failReason: SendFailReason | null }) {
  if (!error) return "";
  const known = failReason && PLAIN[failReason];
  if (known) return known;
  if (failReason === "bounced") {
    if (/mail server rejected/i.test(error)) return SendingMessages.BOUNCED_PLAIN;
    return /quota/i.test(error) ? SendingMessages.LIMIT_PLAIN : SendingMessages.FAILED_PLAIN;
  }
  if (/domain[^.]*not verified|testing emails|`from`/i.test(error)) return SendingMessages.ACCOUNT_PLAIN;
  if (/`to`/i.test(error)) return SendingMessages.ADDRESS_PLAIN;
  return SendingMessages.REFUSED_PLAIN;
}
