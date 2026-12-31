import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { statusReport } from "@/services/health/status-report";

export default createHandler({
  method: "get",
  path: "/status",
  middlewares: [requireRole("admin")],
  // The status page: the same ground as the health report, hour by hour.
  async handler(_rc, { db }) {
    return { status: 200, data: await statusReport(db) };
  },
});
