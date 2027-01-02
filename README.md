# PitchBase

PitchBase turns sales call notes into a client proposal. Claude writes the draft, and nothing goes to the client until an admin approves it.

## How it works

1. **Add the details.** The salesperson fills in a form, or pastes call notes and Claude fills it in.
2. **Draft.** Claude writes the proposal. The salesperson can edit it or regenerate any part.
3. **Approve.** Every admin they pick must approve it. Any change after that cancels the approval.
4. **Send.** The client gets an email with a link to the proposal.

## What's inside

| Folder | What it is | Built with | Setup |
|---|---|---|---|
| `server/` | The API: saves, drafts, approves and sends | Express, Prisma, Supabase, Redis, Claude, Resend | [Server README](server/README.md) |
| `client/` | The web app people use | Next.js, React, Tailwind | [Client README](client/README.md) |

## Set it up

You need Node 24+, pnpm 11, and accounts with Supabase, Anthropic and Resend. You also need Docker, unless you already have a Redis address.

1. Run `pnpm install` in this folder. It installs both parts.
2. Set up and start the [server](server/README.md).
3. Set up and start the [client](client/README.md) in a second terminal.
4. Open http://localhost:3000 and sign in as the admin you made in step 2. Invite a salesperson from **Team**, since only they can create proposals.

## Check a change

```sh
pnpm test
pnpm typecheck
pnpm lint
```

The tests need the Docker Redis from the [server setup](server/README.md#set-it-up), even if the app uses another one. They don't call any live service.

## Put it live

Deploy the [server](server/README.md#put-it-live) first, then the [client](client/README.md#put-it-live). Use a separate Supabase project and Redis database for live, or your local server could change live data and email real clients.
