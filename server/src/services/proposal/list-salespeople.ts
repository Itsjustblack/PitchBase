import type { Db } from "@/core/db";
import { worker } from "@/services/proposal/utils";

/** Who a proposal can be assigned to. */
export const listSalespeople = (db: Db) => db.user.findMany({ where: worker, select: { id: true, name: true }, orderBy: { name: "asc" } });
