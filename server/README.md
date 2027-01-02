# PitchBase server

The API. It saves proposals, asks Claude to write them, checks approval and sends the emails.

Run `pnpm install` once in the main folder, and every command below from there too.

## Set it up

**1. Supabase.** Create a project, then:

- Create a **private** storage bucket called `supporting-files`, with a 10 MB file limit.
- Turn **off** new user sign-ups.
- Set **Email OTP Expiration** to `86400`, so emailed links last a day.
- Turn **on** IP address forwarding under Authentication > Rate Limits.

**2. Settings.** Copy the settings file:

```sh
cp server/.env.example server/.env
```

Fill in these in `server/.env`. The file says where to find each one.

| Setting | What it is |
|---|---|
| `DATABASE_URL` | Supabase database address |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Supabase project address and secret key |
| `REDIS_URL` | Redis address; see step 3 |
| `ANTHROPIC_API_KEY` | Claude key |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email key, and the address emails come from |

The rest are optional or already filled in. Never commit `server/.env`.

**3. Redis.** Redis keeps the list of jobs waiting to be done, such as sending an email. The server won't work without it. Pick one:

- **You already have a Redis address:** put it in `REDIS_URL` in `server/.env`. Don't use the live app's one. Skip to step 4.
- **You don't have one:** run Redis on your computer. Open Docker, then run this once:

  ```sh
  docker run -d --name pitchbase-redis -p 127.0.0.1:6390:6379 redis:6.2-alpine redis-server --appendonly yes --maxmemory-policy noeviction
  ```

  Then set `REDIS_URL=redis://localhost:6390` in `server/.env`. After you restart your computer, start it again with `docker start pitchbase-redis`.

**4. Database tables.** A new database is empty. This command creates the tables the app saves to:

```sh
pnpm db:migrate
```

Run it once now, and again whenever you pull new code. It skips anything it has already done.

**5. Your admin account.** The app is invite-only, so you can't sign up. This command makes the first account. Put in your own password (at least 8 characters), email and name:

```sh
ADMIN_PASSWORD='choose-a-password' pnpm create-admin you@example.com "Your Name"
```

Once the [web app](../client/README.md) is running, sign in with that email and password. You only do this once, as you can invite everyone else from the **Team** page.

## Start it

```sh
pnpm dev:server
```

It's ready when you see `listening on port 4000`. If a setting is missing, it stops and names it in the terminal.

## Logs

A local run writes its logs to the terminal and to **`server/logs/app.log`**. Times are in UTC. On the live server, logs go to Brimble and Sentry instead of a file.

Two samples from actual local runs, with made-up data and local stand-ins for Supabase, Claude and Resend:

- [Normal run](sample-logs/normal-run.log): a proposal goes from sign-in to sent.
- [Failed run](sample-logs/failed-run.log): Claude refuses the key, so the draft fails.

## Put it live

**1. Supabase and Redis.** Repeat the Supabase steps for a live project. Create a database on redis.io and set its eviction policy to `noeviction`, or queued jobs can be lost.

**2. Brimble.** Create a **Web service** and leave the root directory empty.

| Setting | Value |
|---|---|
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/server...` |
| Build command | `pnpm --filter @pitchbase/server build` |
| Start command | `pnpm --filter @pitchbase/server db:migrate && pnpm --filter @pitchbase/server start` |
| Health check path | `/health/live` |
| Watch paths | `server/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.node-version` |
| Variables | Everything in `server/.env.example`, with `NODE_ENV=production`, `CLIENT_URL` set to the web app's address, and no `PORT` |

**3. First admin.** Point `server/.env` at the live project, run `create-admin` as above, then point it back.

**4. Resend.** Verify your domain. Add a webhook to `<server>/api/webhooks/resend` for `email.sent`, `email.delivered`, `email.bounced`, `email.failed` and `email.suppressed`. Put its signing secret in `RESEND_WEBHOOK_SECRET`.

**5. Sentry.** Create an **Express** project and put its DSN in `SENTRY_DSN`. To get emails, add an alert for when **an event or issue activity is captured**, and an uptime monitor on `<server>/health`.
