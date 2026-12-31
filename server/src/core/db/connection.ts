import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const isLocal = (url: URL) => ["localhost", "127.0.0.1"].includes(url.hostname);

/** For the running app. Hosted connections are encrypted; with Supabase's CA file the server is checked too. */
export function poolConfig(raw: string, caFile?: string) {
  const url = new URL(raw);
  if (isLocal(url)) return { connectionString: raw };
  // An sslmode in the address would override the settings below.
  url.searchParams.delete("sslmode");
  const ssl = caFile ? { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true } : { rejectUnauthorized: false };
  return { connectionString: url.toString(), ssl };
}

/** The same rule written the way the Prisma command line reads it. */
export function cliUrl(raw: string, caFile?: string) {
  const url = new URL(raw);
  if (isLocal(url)) return raw;
  url.searchParams.set("sslmode", "require");
  if (caFile) {
    url.searchParams.set("sslcert", resolve(caFile));
    url.searchParams.set("sslaccept", "strict");
  }
  return url.toString();
}
