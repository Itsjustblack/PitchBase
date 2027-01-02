# PitchBase server

The API behind PitchBase. It saves proposals, asks Claude to write them, enforces approval and sends the email.

## What you need

- Node 24 or later, pnpm 11 and Docker
- Accounts with Supabase (database, login, files), Anthropic (Claude) and Resend (email)

Run every command below from the **root of the repo**, not from `server/`.

## 1. Install

```sh
pnpm install
cp server/.env.example server/.env
```

## 2. Set up Supabase

- Create a **private** storage bucket called `supporting-files`, with a 10 MB file limit.
- Turn **off** new user sign-ups.
- Set **Email OTP Expiration** to `86400`, so emailed links last a day.
- Turn **on** IP address forwarding under Authentication > Rate Limits.

## 3. Fill in `server/.env`

`server/.env.example` says where to find each value. Never commit `server/.env`.

| Variable | Needed? | What it is |
|---|---|---|
| `CLIENT_URL` | Yes | Address of the web app; `http://localhost:3000` locally |
| `DATABASE_URL` | Yes | Supabase database address, with its password |
| `SUPABASE_URL` | Yes | Supabase project address |
| `SUPABASE_SECRET_KEY` | Yes | Starts `sb_secret_` |
| `REDIS_URL` | Yes | `redis://localhost:6390` for the Redis in step 4 |
| `ANTHROPIC_API_KEY` | Yes | Claude key |
| `RESEND_API_KEY` | Yes | Email key |
| `EMAIL_FROM` | Yes | Sender, on a domain you verified in Resend |
| `NODE_ENV` | No | `development` by default; `production` on the live server |
| `PORT` | No | `4000` by default |
| `DATABASE_CA_CERT` | No | Path to Supabase's certificate file |
| `ANTHROPIC_EXTRACT_MODEL` | No | Reads the notes; `claude-haiku-5-5` by default |
| `ANTHROPIC_DRAFT_MODEL` | No | Writes the proposal; `claude-sonnet-5-6` by default |
| `RESEND_WEBHOOK_SECRET` | No | Lets Resend report delivered and bounced emails |
| `SENTRY_DSN` | No | Blank turns Sentry off |
| `AI_SPEND_ALERT_USD` | No | Monthly Claude spend that alerts the admins; `20` by default |

## 4. Start it

```sh
# Redis, for queues and rate limits. First time only; later: docker start pitchbase-redis
docker run -d --name pitchbase-redis -p 127.0.0.1:6390:6379 redis:6.2-alpine redis-server --appendonly yes --maxmemory-policy noeviction

# Create the tables, then the first admin. First time only.
pnpm db:migrate
ADMIN_PASSWORD='choose-a-password' pnpm create-admin you@example.com "Your Name"

# Start the server
pnpm dev:server
```

It is ready when you see `listening on port 4000`. To check, open http://localhost:4000/health/live, which answers `{"status":"ok"}`.

If a setting is missing, the server stops and names it in the terminal. That message is not in the log file.

## Logs

When you run the server locally, it writes the same lines to the terminal and to **`server/logs/app.log`**. The server makes the folder itself, and each run adds to the end of the file. Git ignores it. Times are in UTC.

To watch it as it runs:

```sh
tail -f server/logs/app.log
```

To see only the failures:

```sh
grep -A 8 "ERROR" server/logs/app.log
```

| Where it runs | Where the logs go |
|---|---|
| Locally | Terminal and `server/logs/app.log`, plus Sentry if `SENTRY_DSN` is set |
| Live (`NODE_ENV=production`) | Brimble's log page and Sentry; no file |

### Sample logs

Both are from actual local runs of this server, copied from `server/logs/app.log`. The data is made up, and small local stand-ins answered for Supabase, Claude and Resend. Only the folder paths were changed, to shorten them.

**A normal run**: sign in, create a proposal, draft, approve and send. Every line is `INFO`. File: [normal-run.log](sample-logs/normal-run.log)

```text
[2027-01-02 00:01:56 UTC] INFO: listening on port 4107
[2027-01-02 00:01:56 UTC] INFO: GET /health/live 200 14ms
[2027-01-02 00:01:56 UTC] INFO: POST /api/auth/sign-in 200 21ms
[2027-01-02 00:01:56 UTC] INFO: POST /api/proposals 201 34ms
[2027-01-02 00:01:59 UTC] INFO: GET /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5/draft 200 20ms
[2027-01-02 00:01:59 UTC] INFO: GET /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5 200 6ms
[2027-01-02 00:01:59 UTC] INFO: POST /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5/review 204 17ms
[2027-01-02 00:01:59 UTC] INFO: GET /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5 200 4ms
[2027-01-02 00:01:59 UTC] INFO: POST /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5/review/approve 204 12ms
[2027-01-02 00:01:59 UTC] INFO: GET /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5 200 4ms
[2027-01-02 00:01:59 UTC] INFO: POST /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5/send 202 12ms
[2027-01-02 00:02:00 UTC] INFO: GET /api/proposals/1df6bc54-b248-486d-a04b-6db9d9e212c5/send 200 26ms
```

**A failed run**: Claude refuses the API key, so the draft fails. The `ERROR` line says what went wrong, and the lines under it say where. Shortened here; full file: [failed-run.log](sample-logs/failed-run.log)

```text
[2027-01-02 00:02:03 UTC] INFO: listening on port 4107
[2027-01-02 00:02:03 UTC] INFO: GET /health/live 200 11ms
[2027-01-02 00:02:03 UTC] INFO: POST /api/auth/sign-in 200 18ms
[2027-01-02 00:02:03 UTC] INFO: POST /api/proposals 201 38ms
[2027-01-02 00:02:03 UTC] ERROR: claude refused the key
    error: {
      "name": "AuthenticationError",
      "message": "401 invalid x-api-key (path: /v1/messages, type: authentication_error)",
      "stack":
              ...
              at async call (/pitchbase/server/src/services/drafting/write.ts:40:13)
              ...
    }
[2027-01-02 00:02:06 UTC] INFO: GET /api/proposals/02876633-fd7e-40a4-bf91-6cc56603c460/draft 200 29ms
```

## Checks

```sh
pnpm test
pnpm typecheck
pnpm lint
```

Tests need Redis running (step 4), but call no live service.
