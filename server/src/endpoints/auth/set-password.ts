import { createHandler } from "@/core/server";
import { setPassword } from "@/services/auth/set-password";

export default createHandler({
  method: "post",
  path: "/auth/set-password",
  async handler(rc, deps) {
    return { status: 200, data: await setPassword(deps, rc.body, rc.ip) };
  },
});
