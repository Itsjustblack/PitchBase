import { createHandler } from "@/core/server";
import { markApproachChecked } from "@/services/draft/mark-approach-checked";

export default createHandler({
  method: "post",
  path: "/proposals/:id/draft/approach-checked",
  async handler(rc, { db }) {
    await markApproachChecked(db, rc.user, rc.params.id, rc.body);
    return { status: 204 };
  },
});
