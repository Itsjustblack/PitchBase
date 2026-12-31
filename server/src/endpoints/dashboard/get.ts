import { createHandler } from "@/core/server";
import { requireRole } from "@/middlewares/auth";
import { dashboardReport } from "@/services/dashboard/get-report";

export default createHandler({
  method: "get",
  path: "/dashboard",
  middlewares: [requireRole("admin")],
  async handler(_rc, { db }) {
    return { status: 200, data: await dashboardReport(db) };
  },
});
