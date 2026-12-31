import { createHandler } from "@/core/server";
import { listNotices } from "@/services/notice/list";

export default createHandler({
  method: "get",
  path: "/notices",
  async handler(rc, { db }) {
    return { status: 200, data: await listNotices(db, rc.user.id) };
  },
});
