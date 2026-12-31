import { createHandler } from "@/core/server";
import { listActivity } from "@/services/activity/list";

export default createHandler({
  method: "get",
  path: "/activity",
  async handler(rc, { db }) {
    return { status: 200, data: await listActivity(db, rc.user, rc.query) };
  },
});
