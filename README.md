# PitchBase

A web app that turns the notes from a sales call into a client proposal. Claude drafts the wording, an admin approves it, and only then can it go to the client.

## How it works

1. **Intake**: the salesperson fills in a form, or pastes call notes and lets Claude fill it in. They can add supporting files (PDF, DOCX, TXT).
2. **Draft**: Claude writes the proposal. The salesperson can edit it or regenerate one section.
3. **Review**: every admin they pick must approve the same version.
4. **Send**: the client gets an email with a link to the proposal, which opens without a login.

Admins also manage the team and see the dashboard, AI spend and system status. Accounts are invite-only.

## Rules the server enforces

- **Nothing sends without approval.** Changing a proposal cancels its approvals.
- **A double click does nothing twice.** Creating, approving and sending are safe to repeat.
- **Numbers are not made up.** Those in the draft are checked against the form and files.
- **Failures show.** A bad file, a failed draft or a bounced email says so on screen.

## Built with

| Part | Tools |
|---|---|
| Client | Next.js, React, Tailwind, shadcn |
| Server | Node, Express, TypeScript, Prisma |
| Database, login and files | Supabase |
| Queues and rate limits | Redis, BullMQ |
| AI | Claude Haiku reads notes (cheap); Claude Sonnet writes the proposal (better wording) |
| Email | Resend |
| Logs and alerts | Sentry |

## Run it locally

You need Node 24+, pnpm 11, Docker, and accounts with Supabase, Anthropic and Resend.

1. In Supabase:
   - Create a **private** storage bucket called `supporting-files`, with a 10 MB file limit.
   - Turn **off** new user sign-ups.
   - Set **Email OTP Expiration** to `86400`, so emailed links last a day.
   - Turn **on** IP address forwarding under Authentication > Rate Limits.
2. Install, and copy the settings files. Each one says where to find its values.

   ```sh
   pnpm install
   cp server/.env.example server/.env
   cp client/.env.example client/.env.local
   ```

3. Fill in both files, with `REDIS_URL=redis://localhost:6390`. Then start Redis, create the tables and make the first admin:

   ```sh
   docker run -d --name pitchbase-redis -p 127.0.0.1:6390:6379 redis:6.2-alpine redis-server --appendonly yes --maxmemory-policy noeviction
   pnpm db:migrate
   ADMIN_PASSWORD='choose-a-password' pnpm create-admin you@example.com "Your Name"
   ```

4. Start each part in its own terminal, then open http://localhost:3000.

   ```sh
   pnpm dev:server
   pnpm dev:client
   ```

The server also writes its logs to `server/logs/app.log`. See a [normal run](server/sample-logs/normal-run.log), a [failed run](server/sample-logs/failed-run.log) and the [server README](server/README.md#logs).

To check a change, run `pnpm test`, `pnpm typecheck` and `pnpm lint`. Tests need Redis running, but call no live service.

## Deploy

Use a separate Supabase project and Redis database for live. A local server sharing them can send live emails.

**1. Supabase and Redis**: repeat the Supabase steps above for the live project. Create a database on redis.io and set its eviction policy to `noeviction`, or queued jobs can be lost.

**2. Brimble (server)**: create a **Web service** and leave the root directory empty.

| Setting | Value |
|---|---|
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/server...` |
| Build command | `pnpm --filter @pitchbase/server build` |
| Start command | `pnpm --filter @pitchbase/server db:migrate && pnpm --filter @pitchbase/server start` |
| Health check path | `/health/live` (not `/health`, which fails on a stuck email) |
| Watch paths | `server/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.node-version` |
| Variables | everything in `server/.env.example`, with `NODE_ENV=production`; leave `PORT` out |

**3. Vercel (client)**

| Setting | Value |
|---|---|
| Root directory | `client`, with files outside it included |
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/client...` |
| Variables | everything in `client/.env.example`, plus `ENABLE_EXPERIMENTAL_COREPACK=1` |

Set `NEXT_PUBLIC_API_URL` to the server's address, and `CLIENT_URL` on Brimble to the client's. Redeploy after changing either.

**4. First admin**: run `create-admin` as above, with `server/.env` pointing at the live project. Point it back to your local one afterwards.

**5. Resend**: verify your domain. Add a webhook to `<server>/api/webhooks/resend` for `email.sent`, `email.delivered`, `email.bounced`, `email.failed` and `email.suppressed`, and put its signing secret in `RESEND_WEBHOOK_SECRET`.

**6. Sentry**: keeps the server's logs, and emails you when an error occurs or a service goes down.

- Create an **Express** project and put its DSN in `SENTRY_DSN` on Brimble only.
- Add an alert that emails you when **an event or issue activity is captured**.
- Add an uptime monitor on `<server>/health`, and connect it to the alert.

## Brief

The project brief is in [PRD.md](PRD.md).
