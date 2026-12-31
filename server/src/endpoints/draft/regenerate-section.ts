import { createHandler } from "@/core/server";
import { regenerateSection } from "@/services/draft/regenerate-section";

export default createHandler({
  method: "post",
  path: "/proposals/:id/draft/regenerate",
  async handler(rc, deps) {
    await regenerateSection(deps, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
