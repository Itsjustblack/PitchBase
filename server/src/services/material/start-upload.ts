import { z } from "zod";
import type { Me } from "@/contracts/account";
import { kind, MAX_FILE_BYTES, MAX_FILE_MB } from "@/contracts/material";
import type { Db } from "@/core/db";
import { HttpError, read } from "@/core/errors";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import { MaterialMessages } from "@/messages/material";
import { addItem } from "@/services/material/add-item";
import { editTarget, type Owner } from "@/services/material/editing";
import { discard, filePath } from "@/services/material/utils";

// Only the server checks this body: what it needs before the browser has sent any bytes.
const startUploadSchema = z.object({
  requestKey: z.uuid(),
  kind,
  name: z.string("Name this file").min(1, "Name this file").max(200),
  size: z.number("Say how big the file is").int().positive("The file is empty."),
});

/** Set while a file is uploading, before its real type is known; overwritten once it is read. */
const PENDING_FILE = "pending";

// eslint-disable-next-line no-control-regex
const sanitizeName = (raw: string) => raw.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 200) || "file";

/** Creates the row and hands back a URL the browser can PUT the file to directly; we never see the bytes here. */
export async function startUpload(deps: { db: Db; files: Files }, user: Me, owner: Owner, body: unknown) {
  const { db, files } = deps;
  const target = await editTarget(db, user, owner);
  const { requestKey, kind, name: rawName, size } = read(startUploadSchema, body);
  if (size > MAX_FILE_BYTES) throw new HttpError(413, MaterialMessages.fileTooBig(MAX_FILE_MB));
  const name = sanitizeName(rawName);
  const { saved, isNew } = await db.$transaction((tx) => addItem(tx, user, target, { requestKey, kind, status: "uploading", name, fileType: PENDING_FILE, text: "" }));
  if (saved.status === "ready") return { status: 200, data: { id: saved.id, status: "ready" as const } };
  let url: { signedUrl: string; token: string };
  try {
    url = await files.createSignedUploadUrl(filePath(saved));
  } catch (error) {
    // The row was made before the URL existed; leaving it would block drafting until the sweep clears it.
    await discard(deps, saved).catch((e) => log.warn({ materialId: saved.id, error: safeError(e) }, "could not clear an upload that never started"));
    log.error({ error: safeError(error) }, "could not open an upload URL");
    throw new HttpError(502, MaterialMessages.uploadNotStarted(name));
  }
  return { status: isNew ? 201 : 200, data: { id: saved.id, status: "uploading" as const, signedUrl: url.signedUrl, token: url.token } };
}
