import type { Db } from "@/core/db";
import type { Files } from "@/core/integrations/files";

type Stored = { id: string; proposalId: string | null; formKey: string | null; fileType: string | null };

/** A file added on the new proposal form stays where it was put when it is linked. */
export const filePath = (item: Stored) => (item.formKey ? `forms/${item.id}` : `${item.proposalId}/${item.id}`);

/** Removes the stored file, then the record. Safe to repeat. */
export async function discard({ db, files }: { db: Db; files: Files }, item: Stored) {
  if (item.fileType) await files.remove(filePath(item));
  await db.material.deleteMany({ where: { id: item.id } });
}
