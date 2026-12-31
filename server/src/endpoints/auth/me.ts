import { createHandler } from "@/core/server";

export default createHandler({
  method: "get",
  path: "/me",
  handler(rc) {
    return { status: 200, data: rc.user };
  },
});
