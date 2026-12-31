import { createHandler } from "@/core/server";
import { resendInvite } from "@/services/team/resend-invite";

export default createHandler({
  method: "post",
  path: "/team/:id/resend",
  async handler(rc, deps) {
    await resendInvite(deps, rc.user.id, rc.params.id!);
    return { status: 204 };
  },
});
