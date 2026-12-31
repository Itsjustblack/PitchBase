import { createHandler } from "@/core/server";
import { writeDraft } from "@/services/draft/write";

export default createHandler({
  method: "post",
  path: "/proposals/:id/draft",
  async handler(rc, deps) {
    await writeDraft(deps, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
