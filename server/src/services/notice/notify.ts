import type { Db } from "@/core/db";
import { log } from "@/core/logger";
import type { Email, Mailer } from "@/core/integrations/mail";
import { within } from "@/core/within";

type NoticeDeps = { db: Db; mail: Mailer; clientUrl: string };

/** `eventKey` names the event (e.g. "tagged:<proposal>:<round>"); each person hears of it once. */
export type NewNotice = { eventKey: string; message: string; path: `/${string}`; email?: EmailBody };
/** For a notice whose email says more than the bell: an opening line, then the facts, one per line. */
export type EmailBody = { subject: string; intro: string; facts?: [string, string][] };

/** How long the caller's action waits for Resend. */
const EMAIL_WAIT_MS = 5000;

/** Saves a bell notice for each joined person, then emails them; a failed email is only logged. */
export async function notify({ db, mail, clientUrl }: NoticeDeps, userIds: string[], { eventKey, message, path, email }: NewNotice) {
  const people = await db.user.findMany({ where: { id: { in: userIds }, status: "joined" } });
  // The unique key skips people already told, even when two calls race.
  const created = await db.notice.createManyAndReturn({
    data: people.map((person) => ({ userId: person.id, eventKey, message, path })),
    skipDuplicates: true,
  });

  const link = new URL(path, clientUrl).href;
  await Promise.all(
    created.map(async (notice) => {
      const to = people.find((person) => person.id === notice.userId)!.email;
      const failure = await send(mail, noticeEmail(to, message, link, email), `notice/${notice.id}`);
      // Resend's error message can quote addresses, so only its name is logged.
      if (failure) log.error({ noticeId: notice.id, reason: failure }, "notice email failed");
    }),
  );
}

/** Returns why the email did not go, or nothing if it went. */
async function send(mail: Mailer, email: Email, idempotencyKey: string) {
  try {
    return (await within(mail(email, idempotencyKey), EMAIL_WAIT_MS, "no_answer")).error?.name;
  } catch (error) {
    const { name, message } = error as Error;
    return message === "no_answer" ? message : name;
  }
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

/** One line per fact, no blank line between them. */
const factLines = (facts: [string, string][]) => facts.map(([label, value]) => `${label}: ${value}`).join("\n");

function noticeEmail(to: string, message: string, link: string, body?: EmailBody): Email {
  // A subject is one line.
  const line = message.replace(/\s+/g, " ").trim();
  const intro = body?.intro ?? line;
  const facts = body?.facts ?? [];
  const text = [intro, ...(facts.length ? [factLines(facts)] : []), `Open in Pitch Base: ${link}`, "Pitch Base"].join("\n\n");
  const factBlock = facts.length ? `<pre>${escapeHtml(factLines(facts))}</pre>` : "";
  const html = `<p>${escapeHtml(intro)}</p>${factBlock}<p><a href="${escapeHtml(link)}">Open in Pitch Base</a></p>`;
  return { to, subject: body?.subject ?? line, html, text };
}
