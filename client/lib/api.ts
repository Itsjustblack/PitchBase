import { ApiError, clearSession, getSession, refresh, refusal, request } from "./session";

export { ApiError };

const EARLY_MS = 60_000;

async function send(path: string, init: RequestInit) {
  let session = getSession();
  // Refresh shortly before expiry; if that fails, the old token may still do.
  if (session && session.expiresAt - Date.now() < EARLY_MS) {
    await refresh(session.refreshToken).catch(() => {});
    session = getSession();
  }

  const attempt = (token?: string) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (typeof init.body === "string") headers.set("Content-Type", "application/json");
    return request(path, { ...init, headers });
  };

  const res = await attempt(session?.accessToken);
  if (res.status !== 401 || !session) return res;

  // Once: use a newer token if there is one, else get one.
  if (getSession()?.accessToken === session.accessToken) await refresh(session.refreshToken);
  const next = getSession();
  if (!next) return res;
  const again = await attempt(next.accessToken);
  if (again.status === 401) clearSession();
  return again;
}

/** Calls our server as the signed-in user. Throws ApiError with a message fit to show. */
export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, init);
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw refusal(res, body);
  return body as T;
}

/** Fetches a private file and hands it to the browser to save. */
export async function downloadFile(path: string, name: string) {
  const res = await send(path, {});
  if (!res.ok) throw refusal(res, await res.json().catch(() => null));
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
