import { createHandler } from "@/core/server";
import { refreshSession } from "@/services/auth/refresh";

export default createHandler({
  method: "post",
  path: "/auth/refresh",
  async handler(rc, deps) {
    return { status: 200, data: await refreshSession(deps, rc.body, rc.ip) };
  },
});
