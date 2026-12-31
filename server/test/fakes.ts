import type Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import type { ErrorResponse } from "resend";
import { HttpError } from "@/core/errors";
import type { Auth } from "@/core/integrations/auth";
import type { Claude, ClaudeRequest } from "@/core/integrations/claude";
import type { Files } from "@/core/integrations/files";
import type { Email, Mailer } from "@/core/integrations/mail";

/** Fake Supabase login. A user's token is "token-<their id>", with "~n" on one given by signing in. */
export function fakeAuth() {
  const logins = new Map<string, { id: string; password?: string; banned?: boolean }>();
  const settings = { down: false };
  /** Live sessions by refresh token, emailed links not yet used, and access tokens past their time. */
  const sessions = new Map<string, string>();
  const links = new Map<string, string>();
  const expired = new Set<string>();
  let made = 0;
  const byId = (id: string) => [...logins].find(([, login]) => login.id === id);
  const up = () => {
    if (settings.down) throw new Error("Login service is down");
  };
  const start = (id: string) => {
    const n = ++made;
    sessions.set(`refresh-${n}`, id);
    return { userId: id, email: byId(id)![0], accessToken: `token-${id}~${n}`, refreshToken: `refresh-${n}`, expiresIn: 3600 };
  };
  const auth: Auth = {
    async verifyToken(token) {
      if (!token.startsWith("token-") || expired.has(token)) return null;
      const id = token.slice("token-".length).split("~")[0]!;
      return { id, email: byId(id)?.[0] ?? "" };
    },
    async signIn(email, password) {
      up();
      const login = logins.get(email);
      if (!login || login.password !== password) return null;
      if (login.banned) throw new HttpError(403, "Your account does not have access.");
      return start(login.id);
    },
    async refresh(refreshToken) {
      up();
      const id = sessions.get(refreshToken);
      sessions.delete(refreshToken);
      return id && !byId(id)![1].banned ? start(id) : null;
    },
    async signOut(refreshToken) {
      up();
      sessions.delete(refreshToken);
    },
    async openLink(token) {
      up();
      const email = links.get(token);
      links.delete(token);
      const login = email ? logins.get(email) : undefined;
      return login && !login.banned ? start(login.id) : null;
    },
    async findOrCreateUser(email, password) {
      up();
      const found = logins.get(email);
      if (found) return { id: found.id, created: false };
      const id = randomUUID();
      logins.set(email, { id, password });
      return { id, created: true };
    },
    async linkToken(email) {
      up();
      links.set(`hash-of-${email}`, email);
      return `hash-of-${email}`;
    },
    async setPassword(id, password) {
      up();
      byId(id)![1].password = password;
      // As Supabase does: a new password ends every session.
      for (const [token, owner] of sessions) if (owner === id) sessions.delete(token);
    },
    async setBanned(id, banned) {
      up();
      const login = byId(id);
      if (login) login[1].banned = banned;
    },
  };
  return Object.assign(settings, auth, { logins, sessions, expired });
}

export function fakeFiles() {
  const stored = new Map<string, Buffer>();
  /** Set `urlFailsWith` to make storage refuse to open an upload, the way Supabase does on a missing bucket. */
  const settings: { urlFailsWith?: Error & { status?: number } } = {};
  const files: Files = {
    async download(path) {
      const data = stored.get(path);
      if (!data) throw new Error(`No such file: ${path}`);
      return data;
    },
    async remove(path) {
      stored.delete(path);
    },
    // A real signed URL is for the browser to PUT to directly; tests stand in for that PUT by writing to `stored`.
    async createSignedUploadUrl(path) {
      if (settings.urlFailsWith) throw settings.urlFailsWith;
      return { signedUrl: `https://fake-storage.example/${encodeURIComponent(path)}`, token: `token-${path}` };
    },
  };
  return Object.assign(settings, files, { stored });
}

/** Records each request. Set `reply` to choose the text, make it wait, or make it throw. */
export function fakeClaude() {
  const calls: ClaudeRequest[] = [];
  const settings = {
    reply: (_request: ClaudeRequest): string | Promise<string> => "Fake reply",
    stopReason: "end_turn" as Anthropic.Message["stop_reason"],
  };
  const MODELS = { extract: "claude-haiku-5-5", draft: "claude-sonnet-5-6" };
  const claude: Claude = async (request) => {
    calls.push(request);
    const number = calls.length;
    const { stopReason } = settings;
    return {
      id: `msg_${number}`,
      type: "message",
      role: "assistant",
      model: MODELS[request.purpose],
      content: [{ type: "text", text: await settings.reply(request), citations: null }],
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 1000, output_tokens: 2000 },
    } as unknown as Anthropic.Message;
  };
  return Object.assign(settings, { calls, claude });
}

type MailError = { name: ErrorResponse["name"]; message: string; statusCode: number | null };

/** Records each email. Set `failWith` to make Resend refuse every call, or `answer` to choose per call. */
export function fakeMail() {
  const sent: (Email & { idempotencyKey?: string })[] = [];
  /** Every call, whether it went or not. */
  const tried: (Email & { idempotencyKey?: string })[] = [];
  const settings = {
    failWith: null as null | MailError,
    /** The error for this call, or null to accept it. May wait for ever or throw. */
    answer: null as null | ((idempotencyKey: string) => MailError | null | Promise<MailError | null>),
  };
  const mail: Mailer = async (email, idempotencyKey) => {
    tried.push({ ...email, idempotencyKey });
    const error = settings.answer ? await settings.answer(idempotencyKey ?? "") : settings.failWith;
    if (error) return { data: null, error: error as ErrorResponse, headers: null };
    sent.push({ ...email, idempotencyKey });
    return { data: { id: `email_${sent.length}` }, error: null, headers: null };
  };
  return Object.assign(settings, { sent, tried, mail });
}
