import { createHandler } from "@/core/server";
import { isHealthy } from "@/services/health/is-healthy";

export default createHandler({
  method: "get",
  path: "/health",
  // No login, so it says as little as possible. For the uptime monitor, which emails on a 503.
  async handler(_rc, { db }) {
    const ok = await isHealthy(db);
    return { status: ok ? 200 : 503, data: { status: ok ? "ok" : "broken" } };
  },
});
