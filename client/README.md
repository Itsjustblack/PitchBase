# PitchBase client

The web app. Salespeople write and send proposals here, admins approve them, and clients read them.

Run `pnpm install` once in the main folder, and every command below from there too. Start the [server](../server/README.md) first, as the app needs it.

## Set it up

Copy the settings file:

```sh
cp client/.env.example client/.env.local
```

Check both settings in `client/.env.local`:

| Setting | What it is |
|---|---|
| `NEXT_PUBLIC_API_URL` | The server's address; `http://localhost:4000` locally |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase's publishable key, used to upload files |

Anyone using the app can see these, so never put a secret key here.

## Start it

```sh
pnpm dev:client
```

Open http://localhost:3000 and sign in as the admin you made when setting up the server. If a setting is missing, the error names it.

## Put it live

Create a project on Vercel:

| Setting | Value |
|---|---|
| Root directory | `client`, with files outside it included |
| Install command | `pnpm install --frozen-lockfile --filter @pitchbase/client...` |
| Variables | Both settings above, plus `ENABLE_EXPERIMENTAL_COREPACK=1` |

Set `NEXT_PUBLIC_API_URL` to the live server's address, and `CLIENT_URL` on the server to this app's address. Redeploy after changing either.
