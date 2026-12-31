import { createHandler } from "@/core/server";
import { requestChanges } from "@/services/review/request-changes";

export default createHandler({
  method: "post",
  path: "/proposals/:id/review/changes",
  async handler(rc, deps) {
    await requestChanges(deps, rc.user, rc.params.id!, rc.body);
    return { status: 204 };
  },
});
