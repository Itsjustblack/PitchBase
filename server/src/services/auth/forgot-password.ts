import { forgotPasswordSchema } from "@/contracts/account";
import type { Deps } from "@/app";
import { read } from "@/core/errors";
import { log, safeError } from "@/core/logger";
import { take } from "@/middlewares/rate-limit";
import { WINDOW_MS } from "@/services/auth/constants";

async function sendPasswordLink({ auth, mail, clientUrl }: Deps, email: string) {
  const link = new URL("/set-password", clientUrl);
  // After the #, so it reaches no server log and no referrer.
  link.hash = `token_hash=${encodeURIComponent(await auth.linkToken(email, "recovery"))}`;
  const { error } = await mail({
    to: email,
    subject: "Set a new password for Pitch Base",
    html: `<p><a href="${link}">Set a new password</a></p><p>The link works once and expires. If you did not ask for it, ignore this email.</p>`,
  });
  if (error) log.error({ error: safeError(error) }, "password email was not sent");
}

export async function forgotPassword(deps: Deps, body: unknown, ip: string) {
  const { email } = read(forgotPasswordSchema, body);
  await take(deps.queues, WINDOW_MS, [`forgot:${email}`, 3], [`forgot-ip:${ip}`, 10]);
  const user = await deps.db.user.findUnique({ where: { email } });
  // Not awaited, so the time taken does not show whether the email has an account.
  if (user?.status === "joined") void sendPasswordLink(deps, email).catch((error) => log.error({ error: safeError(error) }, "password email failed"));
}
