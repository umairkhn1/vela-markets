# Deployment

The demo is designed to run in two pieces: a static-ish Next.js front end and a Node API with a database. That split is what lets the front end sit on Vercel's CDN while the API keeps a real database connection.

## 1. Local

```bash
npm install
npm --workspace apps/api run setup     # prisma generate + db push + seed
npm --workspace apps/api run dev       # :4000
npm --workspace apps/web run dev       # :3000
```

`setup` creates `apps/api/prisma/dev.db` with 10 instruments and two accounts.

## 2. Web on Vercel

1. Push the repo to GitHub.
2. In Vercel: **Add New → Project → import the repo**.
3. Set **Root Directory** to `apps/web`. Framework preset: Next.js.
4. Environment variables:

   | Key | Value |
   | --- | --- |
   | `API_URL` | `https://<your-api-host>` |
   | `NEXT_PUBLIC_WS_URL` | `wss://<your-api-host>/ws` (leave blank on a serverless API) |

5. Deploy.

The build runs `next build` inside `apps/web`; nothing else is needed. `/api/*` requests are proxied server-side to `API_URL`, so the browser never sees a cross-origin call.

## 3. API on Render

> Free tier note: a free web service sleeps after about 15 minutes idle and the next
> request pays a ~40 second cold start, which the desk shows as a spinner. Fine for
> sharing a demo, not for a real desk.


`render.yaml` provisions Postgres and the API container together.

1. Render → **New → Blueprint** → pick the repo.
2. After the first deploy, set:

   | Key | Value |
   | --- | --- |
   | `APP_URL` | `https://<your-vercel-app>` |
   | `JWT_SECRET` | a 32+ byte random string |
   | `SANDBOX_WEBHOOK_SECRET` | a 32+ byte random string |

3. Switch the datasource to Postgres before the first boot:

   ```bash
   node scripts/set-db-provider.mjs postgresql
   git commit -am "use postgres" && git push
   ```

The container runs `prisma db push` on start, then seeds nothing — run the seed once from the Render shell:

```bash
npx tsx prisma/seed.ts
```

### Fly.io / Railway / ECS

Same Dockerfile. Set `DATABASE_URL`, `JWT_SECRET`, `APP_URL`, `SANDBOX_WEBHOOK_SECRET`, and leave the three `REAL_*` gates `false`.

## 4. API on Vercel (serverless)

`apps/api/vercel.json` deploys the Express app as one Node function.

- Root directory: `apps/api`.
- Set `SERVERLESS=true` so background intervals are skipped.
- Use Postgres (`neon`, `supabase`, `vercel-postgres`). **SQLite will not work** — the filesystem is read-only and not shared between invocations.
- Set `CRON_SECRET` and add a cron job hitting `GET /api/cron/tick?secret=…`. On Vercel Hobby the minimum cron interval is daily; due trades also settle lazily whenever a user loads their book, so the desk stays correct between runs.
- WebSockets are not available. The client detects this and polls.

## 5. Docker Compose

```bash
docker compose up --build
```

Brings up Postgres, Redis, the API and the web app. Useful for testing the Postgres path before a hosted deploy.

## 6. Checklist before a public link

- [ ] `JWT_SECRET` and `SANDBOX_WEBHOOK_SECRET` are random, not the defaults
- [ ] Seeded accounts (`admin@vela.markets`, `demo@vela.markets`) have new passwords, or were deleted
- [ ] `REAL_*` gates are still `false`
- [ ] `APP_URL` matches the deployed origin so email links resolve
- [ ] Database backups are on
- [ ] `TWELVEDATA_API_KEY` set if you want FX/metals/indices to show live prices instead of `sim`

## Troubleshooting

**Prices show `sim` on every row.** No verified provider is configured for that asset class. Crypto needs nothing; FX/metals/indices need `TWELVEDATA_API_KEY`.

**"Could not load" on the desk.** The web app cannot reach `API_URL`. Check the API health endpoint at `/api/health` and that the Vercel env var is set for the *Production* environment.

**Trades stay OPEN.** No settlement process is running. Locally the in-process worker handles it; on serverless, call `/api/cron/tick` or rely on lazy settlement when the user opens the desk.

**401 loops after deploy.** Cookies are `Secure` in production. Serve both apps over HTTPS; a mixed http/https setup will drop them.
