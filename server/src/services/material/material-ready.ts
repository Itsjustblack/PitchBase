import { materialProblem } from "@/contracts/material";
import type { Db } from "@/core/db";

/** Called before both Draft and Regenerate. */
export async function materialReady(db: Db, proposalId: string): Promise<{ ready: true } | { ready: false; reason: string }> {
  const items = await db.material.findMany({
    where: { proposalId, status: { not: "removing" } },
    select: { name: true, status: true, chars: true },
    orderBy: { createdAt: "asc" },
  });
  const reason = materialProblem(items);
  return reason ? { ready: false, reason } : { ready: true };
}
