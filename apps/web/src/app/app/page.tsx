'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Badge, Button, Empty, Spinner, useToast } from '@/components/ui';
import { get, post, type Account, type Instrument, type Trade } from '@/lib/api';
import { classNames, money, pct, price, signedMoney, timeLeft } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';
import { useTicks } from '@/lib/useTicks';

interface Overview {
  accounts: Account[];
  stats: {
    demo: Stats;
    real: Stats;
  };
  recentTrades: Trade[];
  openTrades: {
    id: string;
    symbol: string;
    direction: string;
    stakeMinor: number;
    entryPrice: number;
    expiryTs: string;
    mode: string;
    payoutBps: number;
    pricePrecision: number;
  }[];
  eligibility: { eligible: boolean; reasons: string[]; kycStatus: string };
  gates: { realTrading: boolean; realDeposits: boolean; realWithdrawals: boolean };
}

interface Stats {
  wins: number;
  losses: number;
  voids: number;
  openTrades: number;
  netPnlMinor: number;
  stakedMinor: number;
  winRate: number;
  settledTrades: number;
}

export default function DashboardPage() {
  const { me, refresh } = useAuth();
  const { mode } = useMode();
  const { quotes } = useTicks();
  const { push } = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [now, setNow] = useState(Date.now());
  const [resetting, setResetting] = useState(false);

  const load = useCallback(() => {
    get<Overview>('/account/overview').then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    get<{ instruments: Instrument[] }>('/markets/instruments').then((d) => setInstruments(d.instruments)).catch(() => {});
    const t = window.setInterval(load, 6000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(tick);
    };
  }, [load]);

  async function resetDemo() {
    setResetting(true);
    try {
      const res = await post<{ balanceMinor: number }>('/wallet/demo/reset');
      push(`Demo balance reset to ${money(res.balanceMinor)}`, 'success');
      load();
      refresh();
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not reset demo balance', 'error');
    } finally {
      setResetting(false);
    }
  }

  if (!data) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-ink-soft">
        <Spinner /> Loading desk…
      </div>
    );
  }

  const account = data.accounts.find((a) => a.mode === mode)!;
  const stats = mode === 'DEMO' ? data.stats.demo : data.stats.real;
  const firstName = me?.user.profile?.firstName ?? 'Trader';
  const open = data.openTrades.filter((t) => t.mode === mode);
  const realBlocked = mode === 'REAL' && !data.gates.realTrading;

  const cells: Array<{ label: string; value: React.ReactNode; sub: string; tone?: 'up' | 'down' }> = [
    {
      label: mode === 'DEMO' ? 'Demo balance' : 'Real balance',
      value: money(account?.balanceMinor ?? 0),
      sub: mode === 'DEMO' ? 'virtual funds, non-withdrawable' : account?.locked ? 'locked pending verification' : 'available to trade',
    },
    {
      label: 'Net profit / loss',
      value: signedMoney(stats.netPnlMinor),
      sub: `${stats.settledTrades} settled`,
      tone: stats.netPnlMinor > 0 ? 'up' : stats.netPnlMinor < 0 ? 'down' : undefined,
    },
    {
      label: 'Win rate',
      value: `${stats.winRate.toFixed(0)}%`,
      sub: `${stats.wins}W · ${stats.losses}L · ${stats.voids}V`,
    },
    {
      label: 'Open positions',
      value: String(open.length),
      sub: `volume staked ${money(stats.stakedMinor)}`,
    },
  ];

  return (
    <div className="space-y-5">
      {/* masthead */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5 flex items-center gap-2">
            <span className={classNames('inline-block h-1.5 w-1.5 rounded-full text-up live-dot', mode === 'DEMO' ? 'bg-gold text-gold' : 'bg-up')} />
            {mode === 'DEMO' ? 'demo desk · virtual funds' : 'real-money desk'}
          </div>
          <h1 className="font-display text-[27px] leading-none tracking-[-0.02em]">
            {firstName}, the book is {stats.settledTrades === 0 ? 'empty' : stats.netPnlMinor >= 0 ? 'up' : 'down'}.
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {mode === 'DEMO' && (
            <Button size="sm" variant="secondary" onClick={resetDemo} disabled={resetting}>
              {resetting ? 'Resetting…' : 'Reset demo balance'}
            </Button>
          )}
          <Link href="/app/trade">
            <Button size="sm">Open terminal</Button>
          </Link>
        </div>
      </div>

      {realBlocked && (
        <Alert
          tone="warn"
          title="Real-money trading is switched off on this deployment"
          action={
            <Link href="/app/verify">
              <Button size="sm" variant="secondary">Verify identity</Button>
            </Link>
          }
        >
          Deposits, trading and payouts unlock only after licensing, jurisdictional permission and payment-provider
          approval are in place. The demo desk is fully operational.
        </Alert>
      )}

      {mode === 'REAL' && data.gates.realTrading && !data.eligibility.eligible && (
        <Alert tone="warn" title="Verification required before your real account unlocks">
          {data.eligibility.reasons.join(' · ').toLowerCase().replace(/_/g, ' ')}
        </Alert>
      )}

      {/* stat strip: one block, hairline dividers */}
      <div className="grid grid-cols-2 divide-rule border border-rule bg-card sm:grid-cols-4 sm:divide-x">
        {cells.map((c, i) => (
          <div key={c.label} className={classNames('px-4 py-3.5', i < 2 && 'border-b border-rule sm:border-b-0')}>
            <div className="label mb-2">{c.label}</div>
            <div
              className={classNames(
                'num text-[20px] font-medium leading-none tracking-tight',
                c.tone === 'up' && 'text-up',
                c.tone === 'down' && 'text-down',
              )}
            >
              {c.value}
            </div>
            <div className="mt-1.5 text-[10.5px] leading-snug text-ink-faint">{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <div className="space-y-4">
          {/* open positions */}
          <section className="border border-rule bg-card">
            <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <h2 className="label label-ink">Open positions</h2>
              <span className="num text-[10.5px] text-ink-faint">{open.length} live</span>
            </div>
            {open.length === 0 ? (
              <Empty title="No open positions">
                Place a trade in the terminal and it appears here with a live countdown and mark-to-market price.
              </Empty>
            ) : (
              <div className="overflow-x-auto">
<table className="ledger">
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Side</th>
                    <th className="num text-right">Stake</th>
                    <th className="num text-right">Entry</th>
                    <th className="num text-right">Last</th>
                    <th className="num text-right">Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {open.map((t) => {
                    const live = quotes[t.symbol]?.price ?? null;
                    const winning = live !== null && (t.direction === 'UP' ? live > t.entryPrice : live < t.entryPrice);
                    return (
                      <tr key={t.id}>
                        <td className="font-medium tracking-wide">{t.symbol}</td>
                        <td>
                          <Badge tone={t.direction === 'UP' ? 'up' : 'down'}>{t.direction}</Badge>
                        </td>
                        <td className="num text-right">{money(t.stakeMinor)}</td>
                        <td className="num text-right text-ink-soft">{price(t.entryPrice, t.pricePrecision)}</td>
                        <td className={classNames('num text-right', winning ? 'text-up' : 'text-ink-soft')}>
                          {live !== null ? price(live, t.pricePrecision) : '—'}
                        </td>
                        <td className="num text-right">{timeLeft(t.expiryTs, now)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
</div>
            )}
          </section>

          {/* recent settlements */}
          <section className="border border-rule bg-card">
            <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <h2 className="label label-ink">Recent settlements</h2>
              <Link href="/app/history" className="text-[10.5px] text-accent hover:underline">
                Full history
              </Link>
            </div>
            {data.recentTrades.length === 0 ? (
              <Empty title="Nothing settled yet">
                Settled contracts land here with entry, exit and the tick that decided them.
              </Empty>
            ) : (
              <div className="overflow-x-auto">
<table className="ledger">
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Side</th>
                    <th className="num text-right">Entry</th>
                    <th className="num text-right">Exit</th>
                    <th>Result</th>
                    <th className="num text-right">P / L</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentTrades.slice(0, 6).map((t) => (
                    <tr key={t.id}>
                      <td className="font-medium tracking-wide">{t.symbol}</td>
                      <td className="text-ink-soft">{t.direction}</td>
                      <td className="num text-right text-ink-soft">{price(t.entryPrice, t.pricePrecision)}</td>
                      <td className="num text-right text-ink-soft">{price(t.exitPrice, t.pricePrecision)}</td>
                      <td>
                        <Badge tone={t.status === 'WON' ? 'up' : t.status === 'LOST' ? 'down' : 'neutral'}>
                          {t.status.toLowerCase()}
                        </Badge>
                      </td>
                      <td
                        className={classNames(
                          'num text-right font-medium',
                          (t.pnlMinor ?? 0) > 0 ? 'text-up' : (t.pnlMinor ?? 0) < 0 ? 'text-down' : 'text-ink-faint',
                        )}
                      >
                        {t.pnlMinor === null ? '—' : signedMoney(t.pnlMinor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
</div>
            )}
          </section>
        </div>

        {/* right rail */}
        <div className="space-y-4">
          <section className="border border-rule bg-card">
            <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <h2 className="label label-ink">Market board</h2>
              <Link href="/app/trade" className="text-[10.5px] text-accent hover:underline">
                Terminal
              </Link>
            </div>
            <div className="overflow-x-auto">
<table className="ledger">
              <tbody>
                {instruments.slice(0, 6).map((i) => {
                  const live = quotes[i.symbol]?.price ?? i.price;
                  return (
                    <tr key={i.id}>
                      <td>
                        <Link href={`/app/trade?symbol=${encodeURIComponent(i.symbol)}`} className="block hover:text-accent">
                          <span className="font-medium tracking-wide">{i.symbol}</span>
                          <span className="ml-2 text-[10px] text-ink-faint">{pct(i.payoutBps)} payout</span>
                        </Link>
                      </td>
                      <td className="num text-right font-medium">
                        {live != null ? live.toFixed(i.pricePrecision ?? 2) : '—'}
                      </td>
                      <td className="w-12 text-right">
                        <Badge tone={i.isVerified ? 'up' : 'warn'}>{i.isVerified ? 'live' : 'sim'}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
</div>
          </section>

          <section className="border border-rule bg-card p-4">
            <h2 className="label mb-3">Account standing</h2>
            <dl className="space-y-2.5 text-[12px]">
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Identity</dt>
                <dd>
                  <Badge tone={data.eligibility.kycStatus === 'APPROVED' ? 'up' : data.eligibility.kycStatus === 'PENDING' ? 'warn' : 'neutral'}>
                    {data.eligibility.kycStatus.toLowerCase().replace('_', ' ')}
                  </Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Real-money trading</dt>
                <dd>
                  <Badge tone={data.gates.realTrading ? 'up' : 'warn'}>{data.gates.realTrading ? 'enabled' : 'disabled'}</Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Deposits</dt>
                <dd>
                  <Badge tone={data.gates.realDeposits ? 'up' : 'warn'}>{data.gates.realDeposits ? 'open' : 'closed'}</Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Jurisdiction</dt>
                <dd className="num text-[11px] text-ink-soft">{me?.jurisdiction?.country ?? '—'}</dd>
              </div>
            </dl>
            <div className="mt-3 border-t border-rule-soft pt-3">
              <p className="text-[10.5px] leading-relaxed text-ink-faint">
                Payout rates are frozen at the moment a trade opens and cannot be revised afterwards.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
