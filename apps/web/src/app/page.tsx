'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button } from '@/components/ui';
import { get } from '@/lib/api';
import { payoutPct } from '@/lib/format';
import { useTicks } from '@/lib/useTicks';

interface Instrument {
  id: string;
  symbol: string;
  name: string;
  assetClass: string;
  price: number | null;
  tickSource: string | null;
  isVerified: boolean;
  payoutBps: number;
  pricePrecision: number;
  durationsSeconds: number[];
  tradeable: boolean;
}

const SETTLEMENT_RULES = [
  {
    n: '01',
    t: 'Entry is a recorded tick',
    d: 'The entry price is the last stored market tick at the moment the order is accepted. Ticks are written by the price worker, not by the browser.',
  },
  {
    n: '02',
    t: 'Exit is the first tick after expiry',
    d: 'At expiry the engine takes the first tick stamped at or after the expiry time. Nothing is inferred, rounded or re-quoted.',
  },
  {
    n: '03',
    t: 'The comparison is arithmetic',
    d: 'Up wins when exit is above entry, Down wins when it is below. A tie voids the contract and the stake is refunded in full.',
  },
  {
    n: '04',
    t: 'Money moves in one transaction',
    d: 'Stake, payout and refund post to an append-only ledger. The cached balance is reconciled against the ledger on every read.',
  },
];

const SPEC: Array<[string, string]> = [
  ['Authentication', 'Email + password, verification links, reset tokens, TOTP two-factor, session list, login history'],
  ['Accounts', 'Separate demo and real accounts per user, one ledger, explicit mode switch in the shell'],
  ['Market data', 'Kraken public exchange feed for crypto, TwelveData for FX and metals, synthetic feed for demo only'],
  ['Settlement', 'Background worker every 5s, idempotent claim on each trade, tie voids and refunds'],
  ['Ledger', 'Append-only entries, integer minor units, guarded atomic balance updates, idempotency keys'],
  ['Payments', 'Sandbox provider with HMAC-signed webhooks, replay protection, duplicate-charge guard'],
  ['Verification', 'Document capture, duplicate-document detection, age and jurisdiction checks, sanctions attestation'],
  ['Administration', 'Role-based queues for users, KYC, deposits, withdrawals, instruments and audit trail'],
];

export default function LandingPage() {
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [gates, setGates] = useState<{ realTrading: boolean; realDeposits: boolean } | null>(null);
  const [feedDown, setFeedDown] = useState(false);
  const { quotes } = useTicks();

  useEffect(() => {
    get<{ instruments: Instrument[] }>('/markets/instruments')
      .then((d) => {
        setInstruments(d.instruments);
        setFeedDown(d.instruments.length === 0);
      })
      .catch(() => setFeedDown(true));
    get<{ realTrading: boolean; realDeposits: boolean }>('/markets/gates')
      .then(setGates)
      .catch(() => setGates({ realTrading: false, realDeposits: false }));
  }, []);

  const board = instruments.slice(0, 6);
  const strip = instruments.length ? [...instruments, ...instruments] : [];

  return (
    <div className="min-h-screen bg-paper">
      {/* live price strip */}
      <div className="overflow-hidden border-b border-rule bg-card">
        <div className="flex w-max ticker-track">
          {strip.length === 0 && (
            <span className="px-4 py-1.5 text-[11px] text-ink-faint">
              {feedDown ? 'Market feed unavailable — the API is not connected to this deployment' : 'Connecting to market feed…'}
            </span>
          )}
          {strip.map((i, idx) => (
            <span
              key={`${i.id}-${idx}`}
              className="flex items-center gap-2 border-r border-rule-soft px-4 py-1.5 text-[11px] whitespace-nowrap"
            >
              <span className="font-medium tracking-wide">{i.symbol}</span>
              <span className="num text-ink-soft">
                {quotes[i.symbol]?.price != null ? quotes[i.symbol].price.toFixed(i.pricePrecision ?? 2) : '—'}
              </span>
              <span className="label text-[9px]">{i.isVerified ? 'live' : 'sim'}</span>
            </span>
          ))}
        </div>
      </div>

      {/* header */}
      <header className="border-b border-rule bg-card">
        <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between px-5">
          <Link href="/" className="flex items-baseline gap-2">
            <span className="font-display text-[19px] font-semibold tracking-tight">Vela</span>
            <span className="label text-[9px] text-ink-faint">Markets</span>
          </Link>
          <nav className="hidden items-center gap-7 text-[12px] text-ink-soft md:flex">
            <a href="#platform" className="hover:text-ink">Platform</a>
            <a href="#settlement" className="hover:text-ink">Settlement</a>
            <a href="#accounts" className="hover:text-ink">Accounts</a>
            <a href="#status" className="hover:text-ink">Status</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login">
              <Button variant="ghost" size="sm">Sign in</Button>
            </Link>
            <Link href="/register">
              <Button size="sm">Open demo</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* hero */}
      <section className="mx-auto grid max-w-[1180px] gap-10 px-5 py-14 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
        <div>
          <div className="label mb-5 flex items-center gap-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-up live-dot text-up" />
            Dual-mode trading desk
          </div>
          <h1 className="max-w-[19ch] font-display text-[38px] leading-[1.06] tracking-[-0.025em] sm:text-[52px]">
            Trade the next sixty seconds. Keep the receipt.
          </h1>
          <p className="mt-5 max-w-[46ch] text-[14px] leading-relaxed text-ink-soft">
            A simulated desk you can hand to anyone, and a real-money rail built to the same ledger.
            Every settlement is stamped with the tick that decided it, so a trade can always be
            reconstructed after the fact.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/register">
              <Button size="lg">Open a demo account</Button>
            </Link>
            <Link href="/login">
              <Button size="lg" variant="secondary">Sign in to the desk</Button>
            </Link>
          </div>

          <dl className="mt-9 grid max-w-[520px] grid-cols-3 border-t border-rule pt-4">
            {[
              ['Demo balance', '$10,000.00'],
              ['Instruments', String(instruments.length || 10)],
              ['Settlement lag', '< 5s'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="label mb-1.5">{k}</dt>
                <dd className="num text-[15px] font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* live board */}
        <div className="border border-rule bg-card">
          <div className="flex items-center justify-between border-b border-rule px-4 py-3">
            <span className="label">Market board</span>
            <Badge tone={gates?.realTrading ? 'up' : 'warn'}>
              {gates === null ? 'checking' : gates.realTrading ? 'real money on' : 'real money off'}
            </Badge>
          </div>
          <div className="overflow-x-auto">
<table className="ledger">
            <thead>
              <tr>
                <th>Market</th>
                <th className="num text-right">Last</th>
                <th className="text-right">Payout</th>
                <th className="text-right">Feed</th>
              </tr>
            </thead>
            <tbody>
              {board.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[12px] text-ink-faint">
                    {feedDown ? 'Feed offline — point API_URL at a running API to stream prices.' : 'Waiting for the first tick…'}
                  </td>
                </tr>
              )}
              {board.map((i) => {
                const live = quotes[i.symbol]?.price ?? i.price;
                return (
                  <tr key={i.id}>
                    <td>
                      <div className="font-medium tracking-wide">{i.symbol}</div>
                      <div className="text-[10.5px] text-ink-faint">{i.assetClass.toLowerCase()}</div>
                    </td>
                    <td className="num text-right font-medium">
                      {live != null ? live.toFixed(i.pricePrecision ?? 2) : '—'}
                    </td>
                    <td className="num text-right text-ink-soft">{payoutPct(i.payoutBps)}</td>
                    <td className="text-right">
                      <Badge tone={i.isVerified ? 'up' : 'warn'}>{i.isVerified ? 'live' : 'sim'}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
</div>
          <div className="border-t border-rule bg-sand/60 px-4 py-2.5 text-[10.5px] leading-relaxed text-ink-faint">
            Live rows are pulled from a public exchange feed. Rows marked <span className="text-gold">sim</span> are a
            simulated feed and are restricted to demo accounts.
          </div>
        </div>
      </section>

      {/* settlement rules */}
      <section id="settlement" className="border-y border-rule bg-card">
        <div className="mx-auto max-w-[1180px] px-5 py-14">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <h2 className="max-w-[26ch] text-[26px] leading-tight">How a fixed-time trade settles</h2>
            <p className="max-w-[38ch] text-[12.5px] leading-relaxed text-ink-soft">
              The rules are published, deterministic and enforced in the settlement worker. No operator can move a
              single trade&apos;s outcome.
            </p>
          </div>
          <ol className="grid gap-px bg-rule sm:grid-cols-2 lg:grid-cols-4">
            {SETTLEMENT_RULES.map((r) => (
              <li key={r.n} className="bg-card p-5">
                <div className="num mb-3 text-[11px] text-ink-faint">{r.n}</div>
                <h3 className="mb-2 text-[14px] font-semibold leading-snug">{r.t}</h3>
                <p className="text-[11.5px] leading-relaxed text-ink-soft">{r.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* accounts */}
      <section id="accounts" className="mx-auto max-w-[1180px] px-5 py-14">
        <div className="grid gap-px bg-rule lg:grid-cols-2">
          <div className="bg-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <span className="label">Demo account</span>
              <Badge tone="ink">available now</Badge>
            </div>
            <h3 className="mb-2 text-[20px] leading-tight">Funded on signup, settled in full</h3>
            <p className="mb-4 text-[12.5px] leading-relaxed text-ink-soft">
              Ten thousand virtual dollars, the same settlement engine and the same charts. Trades are stored in a
              separate demo ledger and can never be withdrawn or converted.
            </p>
            <ul className="space-y-1.5 border-t border-rule-soft pt-4 text-[12px] text-ink-soft">
              <li className="flex justify-between"><span>Starting balance</span><span className="num">configurable</span></li>
              <li className="flex justify-between"><span>Reset</span><span className="num">self-service</span></li>
              <li className="flex justify-between"><span>Withdrawable</span><span className="num">never</span></li>
            </ul>
          </div>
          <div className="bg-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <span className="label">Real-money account</span>
              <Badge tone={gates?.realTrading ? 'up' : 'warn'}>
                {gates === null ? 'checking' : gates.realTrading ? 'enabled' : 'disabled'}
              </Badge>
            </div>
            <h3 className="mb-2 text-[20px] leading-tight">Built, wired, and switched off</h3>
            <p className="mb-4 text-[12.5px] leading-relaxed text-ink-soft">
              Deposits, trading and withdrawals are gated behind a server-side flag. They only unlock once licensing,
              jurisdictional permission and payment-provider approval are all in place.
            </p>
            <ul className="space-y-1.5 border-t border-rule-soft pt-4 text-[12px] text-ink-soft">
              <li className="flex justify-between"><span>Deposits</span><span className="num">{gates?.realDeposits ? 'open' : 'closed'}</span></li>
              <li className="flex justify-between"><span>Withdrawals</span><span className="num">manual review</span></li>
              <li className="flex justify-between"><span>Verification</span><span className="num">required</span></li>
            </ul>
          </div>
        </div>
      </section>

      {/* spec */}
      <section id="platform" className="border-y border-rule bg-card">
        <div className="mx-auto max-w-[1180px] px-5 py-14">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-[26px] leading-tight">What is actually built</h2>
            <p className="max-w-[40ch] text-[12.5px] leading-relaxed text-ink-soft">
              Every row below is running code in this repository, with tests behind it. Nothing on this page is a
              placeholder screen.
            </p>
          </div>
          <div className="overflow-x-auto">
<table className="ledger">
            <thead>
              <tr>
                <th className="w-[180px]">Layer</th>
                <th>Implementation</th>
              </tr>
            </thead>
            <tbody>
              {SPEC.map(([k, v]) => (
                <tr key={k}>
                  <td className="font-medium">{k}</td>
                  <td className="text-ink-soft">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
</div>
        </div>
      </section>

      {/* status */}
      <section id="status" className="mx-auto max-w-[1180px] px-5 py-14">
        <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
          <div>
            <h2 className="mb-3 text-[26px] leading-tight">Operating status</h2>
            <p className="max-w-[44ch] text-[12.5px] leading-relaxed text-ink-soft">
              Vela is deployed with the real-money rail closed. The demo desk runs on a public exchange feed and the
              sandbox payment provider, so nothing here moves real funds.
            </p>
          </div>
          <dl className="divide-y divide-rule-soft border border-rule bg-card">
            {[
              ['Real-money trading', gates?.realTrading ? 'enabled' : 'disabled by policy', gates?.realTrading ? 'up' : 'warn'],
              ['Deposits', gates?.realDeposits ? 'open' : 'closed — sandbox only', gates?.realDeposits ? 'up' : 'warn'],
              ['Price feed', 'kraken public api', 'up'],
              ['Payment provider', 'sandbox (hmac signed)', 'neutral'],
            ].map(([k, v, tone]) => (
              <div key={k as string} className="flex items-center justify-between px-4 py-3">
                <dt className="text-[12.5px] text-ink-soft">{k}</dt>
                <dd>
                  <Badge tone={tone as 'up' | 'warn' | 'neutral'}>{v}</Badge>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <footer className="border-t border-rule bg-card">
        <div className="mx-auto max-w-[1180px] px-5 py-8">
          <p className="max-w-[92ch] text-[11px] leading-relaxed text-ink-faint">
            Vela Markets is a software demonstration. Fixed-time (binary) options are restricted or prohibited for
            retail customers in many jurisdictions, including the EEA, the United Kingdom, the United States and
            Pakistan. Nothing here is investment advice, an offer, or a solicitation. Real-money features remain
            disabled until the operator holds every required licence and provider approval.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-rule-soft pt-4">
            <span className="label text-[9px]">© {new Date().getFullYear()} Vela Markets</span>
            <div className="flex gap-5 text-[11.5px] text-ink-soft">
              <Link href="/login" className="hover:text-ink">Sign in</Link>
              <Link href="/register" className="hover:text-ink">Open demo</Link>
              <a href="https://github.com/umairkhn1/vela-markets" className="hover:text-ink">Source</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
