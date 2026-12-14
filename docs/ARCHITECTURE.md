# Architecture

## Shape

Two deployables, one repository.

```
browser ──► Next.js (apps/web) ──/api/*──► Express (apps/api) ──► Prisma ──► SQLite | Postgres
                    │                                  │
                    └── ws /ws (price stream) ◄────────┘
```

`next.config.ts` proxies `/api/*` to `API_URL`, so the browser only ever talks to one origin. That keeps the httpOnly auth cookies same-origin and removes CORS from the equation.

## Data model

Prisma, 18 models. Money is `Int` in minor units; timestamps are `DateTime`; JSON-ish columns are text so the same schema runs on SQLite and Postgres.

```
User ─┬─ Profile
      ├─ Session          (hashed refresh token, ip, user agent, revokedAt)
      ├─ LoginEvent       (success/failure history)
      ├─ TradingAccount ─┬─ LedgerEntry      (append-only)
      │                  ├─ Trade
      │                  ├─ Deposit
      │                  └─ Withdrawal
      ├─ KycRecord
      ├─ Notification
      └─ AuditLog

Instrument ─┬─ MarketTick     (price, source, isVerified)
            └─ MarketCandle   (interval, ohlc, source)

SystemSetting, OutboxMessage (dev mailbox), WebhookEvent (idempotency)
```

`TradingAccount` carries a **cached** balance for fast reads. `LedgerEntry` is the source of truth. `GET /api/wallet/reconcile` compares the two and the test suite asserts they match after every mutation.

## Ledger invariants

1. **Append-only.** Entries are never updated or deleted. Corrections are new entries.
2. **Integer minor units.** No floats anywhere in money paths.
3. **Guarded atomic updates.** A debit is

   ```sql
   UPDATE TradingAccount SET balanceMinor = balanceMinor - :amt
   WHERE id = :id AND balanceMinor >= :amt
   ```

   and a zero-row result is `INSUFFICIENT_FUNDS`. This is atomic on SQLite and Postgres without relying on row locks.
4. **Idempotency keys.** Every entry that can be retried carries a unique key (`trade:stake:<id>`, `deposit:<id>`, `wd:reserve:<id>`). A duplicate insert is caught on the unique constraint and returns the existing entry.
5. **One transaction per money event.** Stake + trade row, or payout + trade status, commit together or not at all.

## Settlement

```
placeTrade()
  ├─ validate instrument, mode, stake, duration
  ├─ compliance check (real only)
  ├─ entry = latest tick, expiry = entry + duration
  └─ tx: create trade OPEN + debit stake (idempotent)

settleTrade(id)
  ├─ tx: UPDATE trades SET status='SETTLING' WHERE id=? AND status='OPEN'   ← claim
  ├─ exit = first tick with ts >= expiry (within 180s grace)
  ├─ compare, compute payout, credit if won, refund if void
  └─ commit; on any error the claim rolls back and the trade stays OPEN
```

The claim makes double settlement impossible even with two workers. There is no admin endpoint that can change an outcome.

Grace window: if no tick exists after expiry, the contract **voids and refunds** rather than settling on a stale price.

## Market data

`services/marketdata` exposes one interface with three drivers:

| Driver | Used for | Verified |
| --- | --- | --- |
| `kraken` | crypto spot + 1m candles, public API, no key | yes |
| `twelvedata` | FX, metals, indices (needs `TWELVEDATA_API_KEY`) | yes |
| `synthetic` | fallback so the demo still works without keys | **no** |

`isVerified=false` ticks can never settle or price a real-money trade; the engine refuses with `UNVERIFIED_PRICE_SOURCE`.

The ticker writes a `MarketTick` every `MARKET_POLL_MS` (default 10s). On serverless there is no timer, so `ensureFreshTicks()` refreshes inline when the newest tick is older than 45s.

## Real-time

WebSocket at `/ws`, authenticated with a 5-minute stream token from `POST /api/auth/stream-token`. On connect the client gets a snapshot, then a `ticks` frame per poll. The hook falls back to REST polling after two failed socket attempts, which is what makes the same client work on a serverless API.

## Security

- bcrypt (cost 10) for passwords; constant-time comparisons for tokens.
- Access JWT 15 min, refresh token opaque + hashed, 30 days, revocable per session.
- TOTP two-factor with a one-step window; enabling requires a valid code.
- Login lockout: 8 failures → 15 minutes.
- Rate limits on login, register, reset and trade placement, keyed by IP **and** email where it matters.
- CSRF: mutations from a cookie session must send `Content-Type: application/json`, and a same-origin check rejects cross-site origins.
- Helmet security headers, strict JSON body limit, zod validation on every body.
- RBAC: `USER < SUPPORT < COMPLIANCE < ADMIN`, enforced per route, with an audit row for privileged actions.
- Webhook signatures: HMAC-SHA256 over the raw body, timestamped, 5-minute replay window, event-id dedupe.

## Failure behaviour

| Failure | Result |
| --- | --- |
| Provider down | Instruments fall back to synthetic (demo) or stop trading (real) |
| No tick after expiry | Void + full refund |
| Duplicate webhook | `200`, no second credit |
| Duplicate trade submit | Same trade returned (`idempotent: true`) |
| Worker crash mid-settle | Claim rolls back; trade retried next tick |
| Redis unavailable | Cache/limiter degrade to in-memory |

## Scaling notes

- API is stateless; scale horizontally behind a load balancer.
- Move settlement to its own process (`workers/settlement.ts`) or a queue when running more than one instance, and guard with a Redis lock.
- `REDIS_URL` switches the cache and rate limiter to shared state.
- Postgres + PgBouncer for connection pooling on serverless.
- Ticks grow linearly: partition `MarketTick` by month and drop old partitions once settlement grace has passed.
