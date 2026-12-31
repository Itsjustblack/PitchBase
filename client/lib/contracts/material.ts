import { z } from "zod";

export const MAX_FILES = 5;
export const MAX_FILE_MB = 10;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
export const CHAR_LIMIT = 200_000;
export const CHAR_WARNING = 160_000;
// Above the limit, so an over-long paste is shown with its count; still within the 1 MB body limit.
export const MAX_PASTE = 300_000;

const MATERIAL_KINDS = ["CLIENT_INFO", "PAST_EXAMPLE"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export const kind = z.enum(MATERIAL_KINDS, "Say what this is");

/** uploading: the browser is sending the bytes. reading: a worker is getting the text out of them. */
export type MaterialStatus = "uploading" | "reading" | "ready" | "failed";

/** One item of GET .../material, on a proposal or on a new form. */
export type MaterialItem = {
  id: string;
  name: string;
  kind: MaterialKind;
  status: MaterialStatus;
  isFile: boolean;
  chars: number;
  /** Why it could not be read; empty unless the status is failed. */
  error: string;
};

/** What the reader is told while an item is not yet readable. */
export const STATUS_WORDS: Record<Exclude<MaterialStatus, "ready">, string> = {
  uploading: "Uploading...",
  reading: "Reading...",
  failed: "Could not be read",
};

export const totalChars = (items: { chars: number }[]) => items.reduce((sum, item) => sum + item.chars, 0);

/** Why Draft and Regenerate must wait, or null if they may go ahead. */
export function materialProblem(items: { name: string; status: string; chars: number; error?: string }[]) {
  // A failure needs a person: it never clears itself, so it is named before anything that only needs time.
  const failed = items.find((item) => item.status === "failed");
  if (failed) return `"${failed.name}" could not be read.${failed.error ? ` ${failed.error}` : ""} Remove it to go on.`;
  const waiting = items.find((item) => item.status !== "ready");
  if (waiting) return `"${waiting.name}" is still ${waiting.status === "reading" ? "being read" : "uploading"}. Try again in a moment.`;
  const over = totalChars(items) - CHAR_LIMIT;
  if (over > 0) return `Supporting material is ${over.toLocaleString("en-US")} characters over the ${CHAR_LIMIT.toLocaleString("en-US")} limit. Remove something.`;
  return null;
}
