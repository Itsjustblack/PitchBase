import { createHandler } from "@/core/server";
import { forgotPassword } from "@/services/auth/forgot-password";

export default createHandler({
  method: "post",
  path: "/auth/forgot-password",
  async handler(rc, deps) {
    await forgotPassword(deps, rc.body, rc.ip);
    return { status: 204 };
  },
});
