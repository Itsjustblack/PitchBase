import type { Deps } from "@/app";
import { read } from "@/core/errors";
import { take } from "@/middlewares/rate-limit";
import { WINDOW_MS } from "@/services/auth/constants";
import { refreshSchema } from "@/services/auth/schemas";

export async function signOut({ auth, queues }: Deps, body: unknown, ip: string) {
  const { refreshToken } = read(refreshSchema, body);
  await take(queues, WINDOW_MS, [`sign-out:${ip}`, 60]);
  await auth.signOut(refreshToken, ip);
}
