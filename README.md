# Vela Markets

A dual-mode fixed-time trading platform: a **fully simulated demo desk** that anyone can use, and a **real-money rail that is built but switched off** until licensing, jurisdictional permission and payment-provider approval exist.

Built with Next.js + TypeScript + Tailwind on the front, Express + Prisma on the back, integer-money ledger accounting, signed webhooks, and a settlement engine whose rules are published in the product.

![Landing](docs/screenshots/landing.jpg)

---

## Read this first

Fixed-time (binary) options are **restricted or prohibited for retail customers** in many jurisdictions, including the EEA, the United Kingdom, the United States, Israel, and Pakistan. This repository is a software build, not a licence, and not an offer to trade.

Real-money deposits, trading and withdrawals are therefore **hard-disabled by default** through three server-side flags. They are not hidden UI, they are refused by the API:

```
REAL_TRADING_ENABLED=false
REAL_DEPOSITS_ENABLED=false
REAL_WITHDRAWALS_ENABLED=false
```

Flipping those flags without the legal and provider groundwork would not make the product lawful, it would only make the API stop refusing requests. See [docs/COMPLIANCE.md](docs/COMPLIANCE.md) for the specific obligations before you touch them.

---

## What actually works

| Area | State |
| --- | --- |
| Registration, email verification, password reset, TOTP 2FA, sessions, login history | Working |
| Separate demo and real accounts, one ledger, mode switch | Working |
| Live prices from Kraken's public exchange API (crypto) | Working |
| FX / metals / indices via TwelveData | Wired, needs an API key |
| Candlestick chart, 6 timeframes, live tick stream | Working |
| Trade placement, entry stamping, expiry, automatic settlement | Working |
| Demo balance, self-service reset, demo ledger isolation | Working |
| Append-only ledger, integer minor units, idempotency keys, reconciliation | Working |
| Sandbox deposits with HMAC-signed webhooks and replay protection | Working |
| Withdrawals with fund reservation and manual review | Working, gated |
| KYC capture, duplicate-document detection, age + jurisdiction checks | Working |
| Sanctions / PEP attestation before real-money unlock | Working |
| Admin queues, instrument config, audit log, reports | Working |
| Real-money trading, deposits, withdrawals | **Disabled by policy** |

Nothing in this repo is a mock button. Every figure on screen comes from the database or a price feed.

![Terminal](docs/screenshots/terminal.jpg)

---

## Quick start

```bash
git clone <your-repo> vela-markets
cd vela-markets
npm install

# API: generate the client, create the SQLite database, seed instruments + accounts
npm --workspace apps/api run setup

# Web: point the app at the API
cp apps/api/.env.example apps/api/.env      # defaults are fine for local
cp apps/web/.env.example apps/web/.env.local

# Two terminals
npm --workspace apps/api run dev            # http://localhost:4000
npm --workspace apps/web run dev            # http://localhost:3000
```

Seeded accounts:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@vela.markets` | `AdminPass123!` |
| Demo trader | `demo@vela.markets` | `DemoPass123!` |

Change both before deploying anything public.

---

## How a trade settles

The rule is the same for every account and is enforced in `apps/api/src/services/trading.ts`:

1. **Entry** is the last stored market tick when the order is accepted. Ticks are written by the price worker, never by the browser.
2. **Exit** is the first tick stamped at or after the expiry time, within a 180-second grace window.
3. **Up** wins if exit > entry. **Down** wins if exit < entry. A **tie voids** the contract and refunds the stake.
4. The payout rate is copied onto the trade when it opens. It cannot be revised afterwards.
5. No endpoint lets an administrator change a trade's direction, entry, exit or outcome. There is deliberately no such route.

Settlement is idempotent: a trade is claimed with a guarded `UPDATE ... WHERE status = 'OPEN'`, so a duplicate worker run cannot pay twice.

---

## Architecture

```
apps/
  api/                     Express + TypeScript + Prisma
    prisma/schema.prisma   18 models: users, sessions, accounts, ledger, trades,
                           instruments, ticks, deposits, withdrawals, KYC, audit…
    src/routes/            auth, account, markets, trades, wallet, kyc, admin, webhooks, cron
    src/services/          ledger, trading, marketdata (kraken / twelvedata / synthetic), payments
    src/workers/           settlement loop (in-process, or cron on serverless)
    tests/                 49 tests: auth, ledger concurrency, settlement, webhooks, RBAC
  web/                     Next.js App Router + Tailwind v4 + Lightweight Charts
docs/                      architecture, compliance, deployment
```

Full detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Money

Every amount is an **integer in minor units**. Balances are cached on the account row and every read reconciles against the ledger:

```
GET /api/wallet/reconcile  ->  { cachedMinor, derivedMinor, ok: true }
```

Debits use a guarded atomic update (`UPDATE ... WHERE balance >= amount`) so concurrent requests cannot overdraw. The test suite fires ten parallel debits at a balance that can only cover one and asserts exactly one succeeds.

---

## Configuration

All variables are documented in [`apps/api/.env.example`](apps/api/.env.example) and [`apps/web/.env.example`](apps/web/.env.example).

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | `file:./dev.db` for SQLite, or a Postgres URL |
| `JWT_SECRET` | Signing key for access, stream and email tokens (32+ bytes) |
| `REAL_TRADING_ENABLED` / `REAL_DEPOSITS_ENABLED` / `REAL_WITHDRAWALS_ENABLED` | The three policy gates |
| `TWELVEDATA_API_KEY` | FX, metals and index quotes + candles |
| `KRAKEN_ENABLED` | Public crypto feed (no key required) |
| `SANDBOX_WEBHOOK_SECRET` | HMAC secret for sandbox payment callbacks |
| `SERVERLESS` | Skips background intervals; settlement runs on read and via cron |
| `CRON_SECRET` | Protects `/api/cron/tick` |
| `REDIS_URL` | Switches the cache/limiter driver from memory to Redis |
| `API_URL` (web) | Where the Next.js server proxies `/api/*` |
| `NEXT_PUBLIC_WS_URL` (web) | WebSocket price stream |

External services actually required:

- **Kraken public API** — free, no key. Used for crypto quotes and 1-minute candles.
- **TwelveData** — free tier key. Only needed for FX/metals/indices. Without it those instruments fall back to a clearly labelled synthetic feed that is **demo-only and rejected for real money**.
- **A payment provider** — none is integrated. The sandbox provider signs and verifies its own webhooks so the full flow is testable offline.

---

## Deploying

### Web on Vercel

```bash
vercel --cwd apps/web
```

Set `API_URL` to your deployed API origin and `NEXT_PUBLIC_WS_URL` to its WebSocket URL. `next.config.ts` proxies `/api/*` to `API_URL`, so cookies stay same-origin and no CORS dance is needed.

### API on Render (or Fly / Railway / any Node host)

`render.yaml` is a blueprint: it creates Postgres and the API container together.

```bash
node scripts/set-db-provider.mjs postgresql   # switch the Prisma datasource
```

Set `DATABASE_URL`, `JWT_SECRET`, `APP_URL` and `SANDBOX_WEBHOOK_SECRET`, then deploy. The container runs `prisma db push` on boot.

### API on Vercel (serverless)

`apps/api/vercel.json` deploys the same Express app as one Node function. Two things change on serverless:

- background intervals are skipped (`SERVERLESS=true`);
- due trades settle lazily on the next read, plus a scheduler can call `GET /api/cron/tick?secret=…`.

WebSockets are unavailable there; the client detects the failure and falls back to REST polling automatically.

### Docker

```bash
docker compose up --build     # postgres + redis + api + web
```

Full walkthrough with troubleshooting: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Tests

```bash
npm test
```

```
✓ tests/money.test.ts        (4)
✓ tests/ledger.test.ts       (5)   concurrent debits, idempotency, reconciliation
✓ tests/auth.test.ts         (10)  registration, verification, reset, 2FA, lockout
✓ tests/trading.test.ts      (12)  win, loss, tie-void, missing price, double settle
✓ tests/webhook.test.ts      (9)   signature, replay, amount mismatch, gates
✓ tests/access.test.ts       (7)   RBAC matrix, cross-user isolation, CSRF guard
✓ tests/kyc.test.ts          (2)   sanctions attestation required to unlock

49 passed
```

---

## Design

Warm paper, white panels, hairline rules, a serif masthead and a monospaced figure for every number. No gradients, no glow, no glass. The intent is a printed financial record rather than a dashboard template.

![Desk](docs/screenshots/desk.jpg)

---

## Licence

Source is provided as-is for evaluation and development. It is not a licensed financial product. See [docs/COMPLIANCE.md](docs/COMPLIANCE.md).
