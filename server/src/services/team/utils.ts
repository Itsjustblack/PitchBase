import { z } from "zod";
import type { Role } from "@/contracts/account";
import type { Deps } from "@/app";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { log, safeError } from "@/core/logger";
import { TeamMessages } from "@/messages/team";
import { logActivity } from "@/repository/activity";
import { listAdminIds } from "@/repository/user";
import { notify } from "@/services/notice/notify";

export type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];
export type User = NonNullable<Awaited<ReturnType<Tx["user"]["findUnique"]>>>;

/** Emails a fresh sign-in link. If anything fails, Resend is allowed at once. */
export async function sendInvite(deps: Deps, actorId: string, { id, email, role }: { id: string; email: string; role: Role }) {
  const { db, auth, mail, clientUrl } = deps;
  let reason: string = TeamMessages.PLEASE_TRY_AGAIN;
  try {
    await auth.setBanned(id, false);
    const link = new URL("/join", clientUrl);
    link.hash = `token_hash=${encodeURIComponent(await auth.linkToken(email, "magiclink"))}`;
    const { error } = await mail({
      to: email,
      subject: "Join PitchBase",
      html: `<p>You have been invited as ${role === "admin" ? "an" : "a"} ${role}.</p><p><a href="${link}">Join the proposal app</a></p><p>The link works once and expires. Ask an admin to resend it if it has.</p>`,
    });
    if (!error) return;
    reason = error.message;
    // Only the name: Resend's message can quote addresses.
    log.error({ error: { name: error.name } }, "invite email was refused");
  } catch (error) {
    log.error({ error: safeError(error) }, "invite failed");
  }
  await db.$transaction(async (tx) => {
    await tx.user.updateMany({ where: { id }, data: { invitedAt: null } });
    await logActivity(tx, { actorId, action: "invite_email_failed", detail: email });
  });
  const message = TeamMessages.inviteNotSent(email, reason);
  await alertAdmins(deps, id, message).catch((error) => log.error({ error: safeError(error) }, "could not raise an invite alert"));
  throw new HttpError(502, message);
}

/** Once a day for each person, so pressing Resend again and again does not fill the bell. */
async function alertAdmins(deps: Deps, id: string, message: string) {
  const day = new Date().toISOString().slice(0, 10);
  await notify(deps, await listAdminIds(deps.db), { eventKey: `invite-failed:${id}:${day}`, message, path: "/team" });
}

/** Runs a status or role change one at a time, so two admins cannot remove each other. */
export async function changeUser(db: Db, id: string, work: (tx: Tx, user: User) => Promise<void>) {
  if (!z.uuid().safeParse(id).success) throw new HttpError(404, TeamMessages.NO_SUCH_PERSON);
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('team'))`;
      const user = await tx.user.findUnique({ where: { id } });
      if (!user) throw new HttpError(404, TeamMessages.NO_SUCH_PERSON);
      await work(tx, user);
    },
    { timeout: 15_000 },
  );
}

export async function keepAnAdmin(tx: Tx, user: User) {
  if (user.role !== "admin" || user.status !== "joined") return;
  const others = await tx.user.count({ where: { role: "admin", status: "joined", id: { not: user.id } } });
  if (!others) throw new HttpError(409, TeamMessages.LAST_ADMIN);
}
