import type { Db } from "@/core/db";

export const listTeam = (db: Db) =>
  db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, name: true, role: true, status: true, joinedAt: true },
  });
