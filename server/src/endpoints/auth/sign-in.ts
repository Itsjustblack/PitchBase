import { createHandler } from "@/core/server";
import { signIn } from "@/services/auth/sign-in";

export default createHandler({
  // The sign-in routes are open to all. The browser never talks to Supabase itself.
  method: "post",
  path: "/auth/sign-in",
  async handler(rc, deps) {
    return { status: 200, data: await signIn(deps, rc.body, rc.ip) };
  },
});
