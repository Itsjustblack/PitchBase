import { createHandler } from "@/core/server";
import { signOut } from "@/services/auth/sign-out";

export default createHandler({
  method: "post",
  path: "/auth/sign-out",
  async handler(rc, deps) {
    await signOut(deps, rc.body, rc.ip);
    return { status: 204 };
  },
});
