import type { Db } from "@/core/db";

export async function listNotices(db: Db, userId: string) {
  const [notices, unread] = await Promise.all([
    db.notice.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, message: true, path: true, readAt: true, createdAt: true },
    }),
    db.notice.count({ where: { userId, readAt: null } }),
  ]);
  return { unread, notices };
}
