import type { Db } from "@/core/db";

export const listAdminIds = async (db: Db) => (await db.user.findMany({ where: { role: "admin" }, select: { id: true } })).map((admin) => admin.id);
