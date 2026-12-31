import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { healthReport } from "@/services/health/health-report";

export default createHandler({
  method: "get",
  path: "/health-report",
  middlewares: [requireRole("admin")],
  async handler(_rc, { db }) {
    return { status: 200, data: await healthReport(db) };
  },
});
