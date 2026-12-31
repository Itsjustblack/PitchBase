import { createHandler } from "@/core/server";
import { getSendState } from "@/services/sending/get";

export default createHandler({
  method: "get",
  path: "/proposals/:id/send",
  async handler(rc, { db }) {
    return { status: 200, data: await getSendState(db, rc.user, rc.params.id!) };
  },
});
