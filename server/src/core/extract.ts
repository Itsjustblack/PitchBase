import { fileTypeFromBuffer } from "file-type";
import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { MaterialMessages } from "@/messages/material";

export const FILE_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};
export type FileType = keyof typeof FILE_TYPES;

// A small Word file is a zip, so what it unpacks to is capped before it is opened.
const MAX_UNPACKED = 100 * 1024 * 1024;
const MAX_UNPACKED_TEXT = 10 * 1024 * 1024;

/** A file we will not take; the message is for the user. */
export class Refusal extends Error {}

/** Text from bytes, or null if they are not text. */
function decode(data: Buffer) {
  const bom = data.subarray(0, 2).toString("hex");
  const encoding = bom === "fffe" ? "utf-16le" : bom === "feff" ? "utf-16be" : "utf-8";
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** Judged by the content, never by the file's name. */
export async function detectType(data: Buffer): Promise<FileType> {
  const found: string | undefined = (await fileTypeFromBuffer(data).catch(() => undefined))?.ext;
  if (found === "pdf") return "pdf";
  // A damaged Word file looks like a plain zip; reading it settles which.
  if (found === "docx" || found === "zip") return "docx";
  if (found === "cfb") throw new Refusal(MaterialMessages.OLD_OR_LOCKED_WORD);
  if (found !== "rtf" && decode(data) !== null) return "txt";
  throw new Refusal(MaterialMessages.WRONG_TYPE);
}

async function readPdf(data: Buffer) {
  try {
    // A copy, because the reader takes over the bytes it is given.
    const pdf = await getDocumentProxy(new Uint8Array(data), { verbosity: 0 });
    try {
      return (await extractText(pdf)).text.join("\n\n");
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (error) {
    if ((error as Error).name === "PasswordException") throw new Refusal(MaterialMessages.LOCKED_PDF);
    throw new Refusal(MaterialMessages.BROKEN_PDF);
  }
}

/** Unpacks every part without keeping it, and stops at the cap; sizes the zip declares can lie. */
async function checkUnpackedSize(zip: JSZip) {
  let all = 0;
  let text = 0;
  for (const part of Object.values(zip.files)) {
    await new Promise<void>((resolve, reject) => {
      const stream = part.nodeStream();
      stream.on("data", (chunk: Buffer) => {
        all += chunk.length;
        if (/\.(xml|rels)$/i.test(part.name)) text += chunk.length;
        if (all <= MAX_UNPACKED && text <= MAX_UNPACKED_TEXT) return;
        stream.pause();
        reject(new Refusal(MaterialMessages.WORD_TOO_LARGE));
      });
      stream.on("error", reject);
      stream.on("end", resolve);
    });
  }
}

async function readDocx(data: Buffer) {
  try {
    await checkUnpackedSize(await JSZip.loadAsync(data));
    return (await mammoth.extractRawText({ buffer: data })).value;
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(MaterialMessages.BROKEN_WORD);
  }
}

/** The file's cleaned text. Throws Refusal if there is none to be had. */
export async function readFile(type: FileType, data: Buffer) {
  const raw = type === "pdf" ? await readPdf(data) : type === "docx" ? await readDocx(data) : (decode(data) ?? "");
  const text = cleanText(raw);
  if (text) return text;
  throw new Refusal(type === "pdf" ? MaterialMessages.SCANNED_PDF : MaterialMessages.NO_TEXT_IN_FILE);
}

/** The stored form of all pasted and extracted text. */
export function cleanText(raw: string) {
  return (
    raw
      // Half of a two-part character cannot be stored.
      .replace(/\p{Surrogate}/gu, "\ufffd")
      .replace(/\r\n?|[\f\v\u2028\u2029]/g, "\n")
      // Control characters; Postgres cannot store some of them.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u200b\ufeff]/g, "")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}
