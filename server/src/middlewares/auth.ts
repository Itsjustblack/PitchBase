import { Me, Role } from "@/contracts/account";
import type { RequestHandler } from "express";
import { HttpError } from "@/core/errors";
import { log, safeError } from "@/core/logger";
import type { Db } from "@/core/db";
import type { Auth } from "@/core/integrations/auth";
import { within } from "@/core/within";
import { AuthMessages } from "@/messages/auth";

declare global {
  // Express types are extended through their namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      /** Set by requireUser. */
      user: Me;
    }
  }
}

/** The verified Supabase login behind a request, whether or not it has joined. */
export async function tokenLogin(authorization: string | undefined, auth: Auth) {
  const [scheme, token] = authorization?.split(" ") ?? [];
  return scheme === "Bearer" && token ? auth.verifyToken(token) : null;
}

/** Checks the login token, then reads role and status from our own table. */
export function requireUser({ db, auth }: { db: Db; auth: Auth }): RequestHandler {
  return async (req, res, next) => {
    const login = await tokenLogin(req.headers.authorization, auth);
    if (!login) return void res.status(401).json({ error: AuthMessages.SIGN_IN_REQUIRED });

    // Every screen starts here, so say plainly when it is the database that is down.
    const user = await within(db.user.findUnique({ where: { id: login.id } }), 5000, "the database did not answer").catch((error) => {
      log.error({ error: safeError(error) }, "could not read the signed-in user");
      throw new HttpError(503, AuthMessages.DATABASE_UNREACHABLE);
    });
    if (user?.status !== "joined") throw new HttpError(403, AuthMessages.NO_ACCESS);

    res.locals.user = { id: user.id, email: user.email, name: user.name, role: user.role };
    next();
  };
}

/** Use after requireUser. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    if (!roles.includes(res.locals.user.role)) return void res.status(403).json({ error: AuthMessages.ROLE_NOT_ALLOWED });
    next();
  };
}
