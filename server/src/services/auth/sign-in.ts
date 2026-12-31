import { signInSchema } from "@/contracts/account";
import type { Deps } from "@/app";
import { HttpError, read } from "@/core/errors";
import { AuthMessages } from "@/messages/auth";
import { take } from "@/middlewares/rate-limit";
import { WINDOW_MS } from "@/services/auth/constants";
import { admitSession } from "@/services/auth/utils";

export async function signIn(deps: Deps, body: unknown, ip: string) {
  const { email, password } = read(signInSchema, body);
  // The tight limit is per caller, so a stranger's guesses do not lock the owner out.
  const giveBack = await take(deps.queues, WINDOW_MS, [`sign-in:${ip}:${email}`, 10], [`sign-in-ip:${ip}`, 30], [`sign-in-email:${email}`, 30]);
  const session = await deps.auth.signIn(email, password, ip);
  if (!session) throw new HttpError(401, AuthMessages.WRONG_EMAIL_OR_PASSWORD);
  await giveBack();
  return admitSession(deps, session, ip);
}
