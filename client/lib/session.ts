"use client";

import { sessionSchema, type SessionReply } from "@/lib/contracts/session";
import { useMemo, useSyncExternalStore } from "react";
import { env } from "./env";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const request = (path: string, init: RequestInit) =>
  fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, init).catch(() => {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  });

export const refusal = (res: Response, body: { error?: string } | null) => new ApiError(res.status, body?.error ?? "Something went wrong. Please try again.");

// The tokens live in localStorage, so a script injected into our page could read them.
const KEY = "pitchbase.session";
export type Session = { userId: string; accessToken: string; refreshToken: string; expiresAt: number };

function parse(stored: string | null): Session | null {
  try {
    const session = JSON.parse(stored ?? "null") as Partial<Session> | null;
    return session?.accessToken && session.refreshToken ? (session as Session) : null;
  } catch {
    return null;
  }
}
export const getSession = () => parse(localStorage.getItem(KEY));

const listeners = new Set<() => void>();
function store(session: Session | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
  listeners.forEach((tell) => tell());
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  // Fired by changes made in other tabs.
  window.addEventListener("storage", tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}

/** undefined while loading, null when signed out. */
export function useSession() {
  const stored = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY),
    () => undefined,
  );
  return useMemo(() => (stored === undefined ? undefined : parse(stored)), [stored]);
}

/** Calls a sign-in route, which takes no access token. */
async function post(path: string, body: object) {
  // The server may wait 30 seconds on Supabase before it answers.
  const res = await request(`/api/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(35_000) });
  const reply: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw refusal(res, reply as { error?: string } | null);
  return reply;
}

function keep(reply: unknown) {
  const { expiresIn, ...tokens }: SessionReply = sessionSchema.parse(reply);
  store({ ...tokens, expiresAt: Date.now() + expiresIn * 1000 });
}

export const signIn = async (values: { email: string; password: string }) => keep(await post("sign-in", values));
export const openLink = async (token: string) => keep(await post("link", { token }));
export const setPassword = async (values: { token: string; password: string; confirm: string }) => keep(await post("set-password", values));
export const forgotPassword = async (email: string) => void (await post("forgot-password", { email }));

export const clearSession = () => store(null);

/** Clears this browser at once, then tells the server, which may be down. */
export async function signOut() {
  const session = getSession();
  store(null);
  if (session) await post("sign-out", { refreshToken: session.refreshToken }).catch(() => {});
}

async function swap(used: string) {
  const current = getSession();
  // Another request or tab has already refreshed, or signed out.
  if (current?.refreshToken !== used) return;
  try {
    const reply = await post("refresh", { refreshToken: used });
    if (getSession()?.refreshToken === used) keep(reply);
  } catch (error) {
    // Only a clear refusal signs out; a fault leaves the session for the next try.
    if (!(error instanceof ApiError && (error.status === 401 || error.status === 403))) throw error;
    if (getSession()?.refreshToken === used) store(null);
  }
}

let refreshing: Promise<void> | undefined;

/** A refresh token works once, so all requests and tabs share one refresh. */
export function refresh(used: string) {
  refreshing ??= (async () => {
    // Without locks (an insecure address), Supabase's short reuse window covers two tabs.
    if (navigator.locks) await navigator.locks.request(KEY, () => swap(used));
    else await swap(used);
  })().finally(() => (refreshing = undefined));
  return refreshing;
}
