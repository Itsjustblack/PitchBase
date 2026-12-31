import { z } from "zod";
import type { Db } from "@/core/db";
import { HttpError } from "@/core/errors";
import { NoticeMessages } from "@/messages/notice";

export async function markNoticeRead(db: Db, userId: string, rawId: string) {
  const id = z.uuid().safeParse(rawId);
  // Matching on the owner makes someone else's notice look missing.
  const { count } = id.success ? await db.notice.updateMany({ where: { id: id.data, userId }, data: { readAt: new Date() } }) : { count: 0 };
  if (!count) throw new HttpError(404, NoticeMessages.NOT_FOUND);
}
