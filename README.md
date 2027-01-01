# PitchBase

A web app that turns the notes from a sales call into a client proposal. A salesperson enters the details, Claude drafts the wording, an admin approves it, and only then can it go to the client.

## How a proposal moves

```
Draft  ->  In review  ->  Approved  ->  Sending  ->  Delivered
  ^            |                           |
  +-- changes -+                           +------->  Failed (can be sent again)
```

1. **Intake**: fill in the form, or paste call notes and let Claude copy the details across. Add supporting files (PDF, DOCX, TXT or pasted text).
2. **Draft**: Claude writes the proposal. Edit it by hand, or regenerate one section and keep or discard the result.
3. **Review**: the salesperson picks one or more admins. Every one of them must approve the same version.
4. **Send**: the client gets an email with a link to the proposal page, which they can print or save as PDF.

## Who can do what

| Role | Can |
|---|---|
| Salesperson | Create, edit, submit and send their own proposals |
| Admin | Review proposals, manage the team, see the dashboard, AI spend and system health |
| Client | Open one proposal through its link, with no login |

Accounts are invite-only.

## Built with

| Part | Tools |
|---|---|
| Client | Next.js 16, React 19, Tailwind, shadcn, TanStack Query |
| Server | Node 24, Express 5, TypeScript, Zod |
| Data | Postgres, login and file storage on Supabase; Prisma 7 |
| Queues and rate limits | Redis, BullMQ |
| AI | Claude Haiku (reading notes), Claude Sonnet (writing the proposal) |
| Email, errors and analytics | Resend, Sentry, Vercel Analytics |

Haiku handles copying details into the form because it is cheap. Sonnet writes the proposal because the client reads it.

## Rules the server enforces

- **Nothing sends without approval.** The check runs in the same database transaction that starts the send. Changing a proposal cancels its approvals.
- **A double click does nothing twice.** Creating, approving and sending are safe to repeat.
- **Facts are not made up.** Numbers in the draft are checked against the form and files.
- **Failures show.** A file that can't be read, an email that bounces or a draft that fails says so on screen.
- **Requests are limited**, per address per minute: 300 to one endpoint and 1000 in total, with tighter limits on sign-in. If Redis is down, requests are let through.

## Run it locally

You need Node 24+, pnpm 11, Docker (for Redis), and accounts with Supabase, Anthropic and Resend.

```sh
pnpm install
cp server/.env.example server/.env          # fill in
cp client/.env.example client/.env.local    # fill in
docker run -d --name pitchbase-redis -p 127.0.0.1:6390:6379 redis:6.2-alpine redis-server --appendonly yes --maxmemory-policy noeviction
pnpm db:migrate
pnpm dev:server                             # first terminal, port 4000
pnpm dev:client                             # second terminal, port 3000
```

In Supabase:

1. Create a **private** storage bucket called `supporting-files`, with a 10 MB file limit.
2. Turn **off** new user sign-ups.
3. Set **Email OTP Expiration** to `86400`, so invite and password links last a day.
4. Turn **on** IP address forwarding under Authentication > Rate Limits.

Then make the first admin:

```sh
ADMIN_PASSWORD='choose-a-password' pnpm create-admin you@example.com "Your Name"
```

## Settings

Each `.env.example` says where to find every value.

| Server variable | What it is |
|---|---|
| `CLIENT_URL` | Address of the client; used for CORS and emailed links |
| `DATABASE_URL` | Supabase session pooler address |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Login and file storage |
| `REDIS_URL` | `redis://` or `rediss://` |
| `ANTHROPIC_API_KEY` | Claude |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email |
| `RESEND_WEBHOOK_SECRET` | Proves delivery reports come from Resend |
| `SENTRY_DSN` | Optional; errors and logs |
| `NODE_ENV`, `PORT` | `production` when live; the port defaults to 4000 |
| `ANTHROPIC_EXTRACT_MODEL`, `ANTHROPIC_DRAFT_MODEL` | Optional; change the two Claude models |
| `DATABASE_CA_CERT` | Optional; checks the database's certificate |
| `AI_SPEND_ALERT_USD` | Monthly AI spend that triggers an alert (default 20) |

| Client variable | What it is |
|---|---|
| `NEXT_PUBLIC_API_URL` | Address of the server |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Lets the browser upload to a link the server signed |

Never put a secret key in a `NEXT_PUBLIC_` variable: it reaches the browser.

## Test and check

```sh
pnpm test        # needs Redis on port 6390
pnpm typecheck
pnpm lint
pnpm build
```

Tests use an in-memory Postgres and stand-ins for login, files, Claude and email, so they cost nothing and touch no live service.

## Layout

```
client/app/            screens: (auth) signed out, (app) signed in, p/[code] the client's page
server/src/
  endpoints/           one file per route
  services/            the rules, one file per action
  repository/          database calls shared between actions
  middlewares/         login, roles, rate limits
  workers/             file reading, email sending, clean-up, reports
  messages/            error messages people see
  core/                settings, logger, queues, outside services
  contracts/           shapes shared with client/lib/contracts
server/prisma/         schema and migrations
assets/                intake fields and templates
```

## API

All routes except `/health` start with `/api`. Errors reply with `{ "error": "message" }`.

| Area | Routes | Access |
|---|---|---|
| Sign in | `/auth/*`, `/join` | Public |
| Client page | `POST /client-page` | Public, needs the link code |
| Delivery reports | `POST /webhooks/resend` | Signed by Resend |
| Uptime | `/health`, `/health/live` | Public |
| Proposals | `/proposals`, with `/draft`, `/material`, `/review` and `/send` under each | Signed in |
| New proposal form | `/forms/:formKey/*` | Salesperson |
| Admin | `/team`, `/dashboard`, `/status`, `/health-report`, `/ai-spend` | Admin |
| Yours | `/me`, `/notices`, `/activity` | Signed in |

## Deploy

The server runs on Brimble, the client on Vercel, and Redis on redis.io. Keep them, and Supabase, close together (for example, all in Europe).

**Brimble (server)**: create a **Web service** and leave the root directory empty.

| Setting | Value |
|---|---|
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/server...` |
| Build command | `pnpm --filter @pitchbase/server build` |
| Start command | `pnpm --filter @pitchbase/server db:migrate && pnpm --filter @pitchbase/server start` |
| Health check path | `/health/live` (not `/health`, which fails on a stuck email) |
| Watch paths | `server/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.node-version` |
| Variables | everything in `server/.env.example`, with `NODE_ENV=production`; leave `PORT` out |

**Vercel (client)**

| Setting | Value |
|---|---|
| Root directory | `client`, with files outside it included |
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/client...` |
| Variables | everything in `client/.env.example`, plus `ENABLE_EXPERIMENTAL_COREPACK=1` |

Set `NEXT_PUBLIC_API_URL` on Vercel to the server's address, and `CLIENT_URL` on Brimble to the client's. Redeploy after changing either. Turn on **Analytics** in the Vercel project.

**Redis**: set the eviction policy to `noeviction`, or queued jobs can be dropped. Use a different database from your local one.

**Supabase**: use a different project for live. A local server sharing the live database can pick up and send its waiting emails.

**Resend**: verify your domain, then add a webhook to `<server>/api/webhooks/resend` for `email.sent`, `email.delivered`, `email.bounced`, `email.failed` and `email.suppressed`. Put its signing secret in `RESEND_WEBHOOK_SECRET`.

**Sentry**: keeps the server's logs, and emails you when an error occurs or a service goes down.

1. Create a project (**Express**) and put its DSN in `SENTRY_DSN` on Brimble. Leave it blank locally, or your own errors use up the plan.
2. Add an alert that emails you when **an event or issue activity is captured**. The same fault is sent at most once an hour.
3. Add an uptime monitor on `<server>/health`, every minute, and connect it to the alert. It fails when the server or database is down, or a client email has waited over 5 minutes.

Reports cover Claude, Resend, Redis and Supabase. They never include client details or error messages.

**Check after deploying**: sign in, then look at Supabase > Logs > Auth. The address shown should be yours, not the server host's. Rate limits read it from the `x-real-ip` header.

## Brief

The project brief is in [PRD.md](PRD.md).
