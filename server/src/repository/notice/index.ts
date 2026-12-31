import type { Db } from "@/core/db";

export const wasTold = async (db: Db, userIds: string[], eventKey: string) => !!(await db.notice.findFirst({ where: { userId: { in: userIds }, eventKey } }));
