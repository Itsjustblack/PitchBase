import type { AiSpend } from "@/contracts/spend";
import type { Db } from "@/core/db";
import { known, monthRange, spend } from "@/services/report/utils";

export async function getAiSpend(db: Db): Promise<AiSpend> {
  return { month: await known(spend(db, monthRange(new Date()))), allTime: await known(spend(db)) };
}
