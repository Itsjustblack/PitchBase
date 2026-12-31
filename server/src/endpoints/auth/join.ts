import { createHandler } from "@/core/server";
import { join } from "@/services/auth/join";

export default createHandler({
  method: "post",
  path: "/join",
  // The one route an invited person may call: they have a login but have not joined.
  async handler(rc, deps) {
    await join(deps, rc.headers.authorization, rc.body);
    return { status: 204 };
  },
});
