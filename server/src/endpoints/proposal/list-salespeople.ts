import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { listSalespeople } from "@/services/proposal/list-salespeople";

export default createHandler({
  method: "get",
  path: "/salespeople",
  middlewares: [requireRole("admin")],
  async handler(_rc, { db }) {
    return { status: 200, data: await listSalespeople(db) };
  },
});
