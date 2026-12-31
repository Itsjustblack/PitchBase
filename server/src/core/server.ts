import type { IncomingHttpHeaders } from "node:http";
import { Router, type RequestHandler } from "express";
import type { Deps } from "@/app";
import type { Me } from "@/contracts/account";
import { callerOf } from "@/middlewares/rate-limit";

export type RequestComponents = {
  body: unknown;
  query: unknown;
  params: Record<string, string>;
  headers: IncomingHttpHeaders;
  /** The caller's address. */
  ip: string;
  /** Only set on routes behind requireUser. */
  user: Me;
};

/** No data means an empty reply; a file is sent as a download. */
export type Reply = { status: number; data?: unknown; file?: { name: string; type: string; data: Buffer } };

export type Handler = {
  method: "get" | "post" | "put" | "delete";
  path: string;
  middlewares?: RequestHandler[];
  handler(rc: RequestComponents, deps: Deps): Reply | Promise<Reply>;
};

export const createHandler = (handler: Handler) => handler;

/** Registers the handlers in the order given. Errors go to handleErrors. */
export function createRouter(handlers: Handler[], deps: Deps) {
  const router = Router();
  for (const { method, path, middlewares = [], handler } of handlers) {
    router[method](path, ...middlewares, async (req, res) => {
      const { status, data, file } = await handler(
        {
          body: req.body,
          query: req.query,
          params: req.params as Record<string, string>,
          headers: req.headers,
          ip: callerOf(req, deps.callerHeader),
          user: res.locals.user,
        },
        deps,
      );
      if (file) return void res.status(status).attachment(file.name).type(file.type).send(file.data);
      if (data === undefined) return void res.status(status).end();
      res.status(status).json(data);
    });
  }
  return router;
}
