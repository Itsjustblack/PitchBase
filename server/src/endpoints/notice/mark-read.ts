import { createHandler } from "@/core/server";
import { markNoticeRead } from "@/services/notice/mark-read";

export default createHandler({
  method: "post",
  path: "/notices/:id/read",
  async handler(rc, { db }) {
    await markNoticeRead(db, rc.user.id, rc.params.id!);
    return { status: 204 };
  },
});
