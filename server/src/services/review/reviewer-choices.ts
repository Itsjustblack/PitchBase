import type { Db } from "@/core/db";
import { joinedAdmin } from "@/services/review/people";

export function listReviewerChoices(db: Db, userId: string) {
  const where = { ...joinedAdmin, id: { not: userId } };
  return db.user.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } });
}
