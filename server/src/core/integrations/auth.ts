import { createClient, isAuthRetryableFetchError, type AuthError, type Session as SupabaseSession } from "@supabase/supabase-js";
import { HttpError } from "@/core/errors";
import { log, safeError } from "@/core/logger";
import { AuthMessages } from "@/messages/auth";
import { CommonMessages } from "@/messages/common";

export type Session = { userId: string; email: string; accessToken: string; refreshToken: string; expiresIn: number };

/** The parts of Supabase login the server uses. */
export type Auth = {
  /** The signed-in user's id, or null for a bad or expired token. */
  verifyToken(token: string): Promise<{ id: string; email: string } | null>;
  /** Null for a wrong email or password. `ip` is the caller, for Supabase's own limits. */
  signIn(email: string, password: string, ip?: string): Promise<Session | null>;
  /** A new pair for an unused refresh token, or null when it is clearly refused. */
  refresh(refreshToken: string, ip?: string): Promise<Session | null>;
  /** Ends the session this refresh token belongs to. */
  signOut(refreshToken: string, ip?: string): Promise<void>;
  /** Spends a token from `linkToken`; null when it is used or too old. */
  openLink(token: string, type: "email" | "recovery", ip?: string): Promise<Session | null>;
  /** Makes a confirmed login, or returns the one this email already has. */
  findOrCreateUser(email: string, password?: string): Promise<{ id: string; created: boolean }>;
  /** A one-use token that signs this email in. Supabase sends no email. */
  linkToken(email: string, type: "magiclink" | "recovery"): Promise<string>;
  setPassword(id: string, password: string): Promise<void>;
  /** A banned login cannot sign in. */
  setBanned(id: string, banned: boolean): Promise<void>;
};

/** Error codes that mean "no", as opposed to a fault. */
const REFUSED = {
  signIn: ["invalid_credentials"],
  refresh: ["refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired", "user_not_found", "user_banned", "validation_failed"],
  link: ["otp_expired", "user_not_found", "user_banned", "validation_failed"],
};

/** Null for a refusal; anything else is a fault, so nobody is signed out or told they are wrong. */
function refused(error: AuthError, codes: string[]) {
  if (error.code && codes.includes(error.code)) return null;
  if (error.status === 429) throw new HttpError(429, CommonMessages.TOO_MANY);
  log.error({ error: safeError(error) }, "sign-in service failed");
  throw new HttpError(503, AuthMessages.SIGN_IN_SERVICE_UNREACHABLE);
}

function ours(session: SupabaseSession | null): Session {
  if (!session) throw new Error("Supabase gave no session");
  const { user, access_token, refresh_token, expires_in } = session;
  return { userId: user.id, email: user.email ?? "", accessToken: access_token, refreshToken: refresh_token, expiresIn: expires_in };
}

export function supabaseAuth(url: string, secretKey: string, fetch?: typeof globalThis.fetch): Auth {
  /** Signing in puts the person's session on the client, so each login call gets one of its own. */
  const connect = (ip?: string) =>
    createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      // Honoured with the secret key once "IP address forwarding" is on in Supabase.
      global: { fetch, headers: ip ? { "Sb-Forwarded-For": ip } : {} },
    });
  // For admin calls only: nobody is ever signed in on it.
  const supabase = connect();

  async function findByEmail(email: string) {
    for (let page = 1; ; page++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (user || data.users.length === 0) return user;
    }
  }

  return {
    async signIn(email, password, ip) {
      const { data, error } = await connect(ip).auth.signInWithPassword({ email, password });
      if (error?.code === "user_banned") throw new HttpError(403, AuthMessages.NO_ACCESS);
      return error ? refused(error, REFUSED.signIn) : ours(data.session);
    },
    async refresh(refreshToken, ip) {
      const { data, error } = await connect(ip).auth.refreshSession({ refresh_token: refreshToken });
      return error ? refused(error, REFUSED.refresh) : ours(data.session);
    },
    async signOut(refreshToken, ip) {
      const client = connect(ip);
      // Supabase ends a session by its access token, so get a live one first.
      const { error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error) return void refused(error, REFUSED.refresh);
      const { error: failed } = await client.auth.signOut({ scope: "local" });
      if (failed) refused(failed, []);
    },
    async openLink(token, type, ip) {
      const { data, error } = await connect(ip).auth.verifyOtp({ token_hash: token, type });
      return error ? refused(error, REFUSED.link) : ours(data.session);
    },
    async verifyToken(token) {
      try {
        const { data, error } = await supabase.auth.getClaims(token);
        // An unreachable login service is our failure, not a bad token.
        if (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)) throw error;
        return data?.claims.sub ? { id: data.claims.sub, email: data.claims.email ?? "" } : null;
      } catch (error) {
        if (error instanceof SyntaxError) return null;
        throw error;
      }
    },
    async findOrCreateUser(email, password) {
      const existing = await findByEmail(email);
      if (existing) return { id: existing.id, created: false };
      const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) {
        // Another request made it first.
        const made = error.code === "email_exists" ? await findByEmail(email) : undefined;
        if (made) return { id: made.id, created: false };
        throw error;
      }
      return { id: data.user.id, created: true };
    },
    async linkToken(email, type) {
      const { data, error } = await supabase.auth.admin.generateLink({ type, email });
      if (error) throw error;
      return data.properties.hashed_token;
    },
    async setPassword(id, password) {
      const { error } = await supabase.auth.admin.updateUserById(id, { password });
      // Supabase's own password rules are stricter if the owner turns them on.
      if (error?.code === "weak_password") throw new HttpError(400, error.message);
      if (error) throw error;
    },
    async setBanned(id, banned) {
      const { error } = await supabase.auth.admin.updateUserById(id, { ban_duration: banned ? "876000h" : "none" });
      if (error) throw error;
    },
  };
}
