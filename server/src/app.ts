import cors from "cors";
import express, { Router, type Request } from "express";
import type { IncomingMessage, ServerResponse } from "node:http";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Db } from "@/core/db";
import { handleErrors } from "@/core/errors";
import type { Auth } from "@/core/integrations/auth";
import type { Claude } from "@/core/integrations/claude";
import type { Files } from "@/core/integrations/files";
import type { Mailer } from "@/core/integrations/mail";
import { log } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { countReply } from "@/core/requests";
import { createRouter } from "@/core/server";
import { privateRoutes, publicHealth, publicRoutes, webhooks } from "@/endpoints";
import { CommonMessages } from "@/messages/common";
import { requireRole, requireUser } from "@/middlewares/auth";
import { limitRequests } from "@/middlewares/rate-limit";

/** Everything outside the server, passed in so tests can use fakes. */
export type Deps = { db: Db; auth: Auth; files: Files; claude: Claude; mail: Mailer; queues: Queues; clientUrl: string; webhookSecret?: string; callerHeader?: string };

export function createApp(deps: Deps) {
  const app = express();
  app.use(helmet());
  // Counted before anything can refuse the request, so the status page sees every reply we send.
  app.use((_req, res, next) => {
    res.on("finish", () => countReply(res.statusCode));
    next();
  });
  app.use(cors({ origin: deps.clientUrl }));
  /** e.g. "GET /api/me 304 12ms" */
  const line = (req: IncomingMessage, res: ServerResponse, ms?: number) => `${req.method} ${(req as Request).originalUrl.split("?")[0]} ${res.statusCode} ${ms}ms`;
  app.use(
    pinoHttp({
      logger: log,
      // The handler that knows the cause logs the error; this line would report it twice.
      customLogLevel: (_req, res) => (res.statusCode >= 400 ? "warn" : "info"),
      customSuccessMessage: line,
      // pino-http also passes the time here, though its types leave it out.
      customErrorMessage: (req, res, _error, ...[ms]: number[]) => line(req, res, ms),
      // No headers, bodies or query strings: they can hold tokens and client details.
      serializers: { req: (req) => ({ id: req.id, method: req.method, path: req.url.split("?")[0] }), res: (res) => ({ status: res.statusCode }), err: () => undefined },
    }),
  );
  // After CORS and the log, so a refusal reaches the browser and is recorded.
  app.use(limitRequests(deps.queues, deps.callerHeader));
  app.use(createRouter(publicHealth, deps));
  // Above the JSON parser: the signature is checked on the raw body.
  app.use("/api", createRouter(webhooks, deps));
  app.use(express.json({ limit: "1mb" }));

  // Routes needing no login (client page, webhooks) go above the requireUser line.
  app.use("/api", createRouter(publicRoutes, deps));
  const api = Router();
  api.use(requireUser(deps));
  api.use("/team", requireRole("admin"));
  api.use(createRouter(privateRoutes, deps));
  app.use("/api", api);

  app.use((_req, res) => void res.status(404).json({ error: CommonMessages.NOT_FOUND }));
  app.use(handleErrors);
  return app;
}
