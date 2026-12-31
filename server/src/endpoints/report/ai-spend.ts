import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { getAiSpend } from "@/services/report/get-ai-spend";

export default createHandler({
  method: "get",
  path: "/ai-spend",
  middlewares: [requireRole("admin")],
  async handler(_rc, { db }) {
    return { status: 200, data: await getAiSpend(db) };
  },
});
