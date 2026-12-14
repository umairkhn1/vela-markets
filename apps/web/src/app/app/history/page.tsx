'use client';

import { useEffect, useState } from 'react';
import { Badge, Card, Empty, SectionTitle, Select, Stat, StatusBadge } from '@/components/ui';
import { get, type Trade } from '@/lib/api';
import { classNames, dateTime, money, price, signedMoney } from '@/lib/format';
import { useMode } from '@/lib/mode';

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

export default function HistoryPage() {
  const { mode } = useMode();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [status, setStatus] = useState('ALL');
  const [take, setTake] = useState(25);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = `mode=${mode}&take=${take}${status !== 'ALL' ? `&status=${status}` : ''}`;
    Promise.all([get<{ trades: Trade[] }>(`/trades?${qs}`), get<Stats>(`/trades/stats?mode=${mode}`)])
      .then(([t, s]) => {
        setTrades(t.trades);
        setStats(s);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [mode, status, take]);

  return (
    <div className="fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Trade history</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">{mode} account · every settlement is kept with its source price.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[130px] text-[12.5px]">
            <option value="ALL">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="WON">Won</option>
            <option value="LOST">Lost</option>
            <option value="VOID">Void</option>
          </Select>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 divide-rule border border-rule bg-card sm:grid-cols-4 sm:divide-x">
          <Stat label="Settled trades" value={stats.settledTrades} sub={`${stats.openTrades} open`} />
          <Stat label="Win rate" value={`${stats.winRate}%`} sub={`${stats.wins}W · ${stats.losses}L · ${stats.voids}V`} />
          <Stat label="Net P/L" value={signedMoney(stats.netPnlMinor)} tone={stats.netPnlMinor >= 0 ? 'up' : 'down'} />
          <Stat label="Volume staked" value={money(stats.stakedMinor)} />
        </div>
      )}

      <Card>
        <SectionTitle action={<span className="text-[11px] text-ink-faint">{trades.length} rows</span>}>Trades</SectionTitle>
        {loading ? (
          <div className="space-y-1.5 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton h-9 rounded-lg" />
            ))}
          </div>
        ) : trades.length === 0 ? (
          <Empty title="No trades match this filter">Try a different status or place a trade in the terminal.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
                  <th className="px-5 py-2 font-medium">Opened</th>
                  <th className="px-3 py-2 font-medium">Market</th>
                  <th className="px-3 py-2 font-medium">Dir</th>
                  <th className="px-3 py-2 text-right font-medium">Stake</th>
                  <th className="px-3 py-2 text-right font-medium">Entry</th>
                  <th className="px-3 py-2 text-right font-medium">Exit</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="px-3 py-2 text-right font-medium">Status</th>
                  <th className="px-5 py-2 text-right font-medium">P/L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule-soft">
                {trades.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-sand/40">
                    <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft">{dateTime(t.entryTs)}</td>
                    <td className="px-3 py-2.5 font-medium">{t.symbol}</td>
                    <td className="px-3 py-2.5"><Badge tone={t.direction === 'UP' ? 'up' : 'down'}>{t.direction}</Badge></td>
                    <td className="tabular px-3 py-2.5 text-right text-ink-soft">{money(t.stakeMinor)}</td>
                    <td className="tabular px-3 py-2.5 text-right">{price(t.entryPrice, t.pricePrecision)}</td>
                    <td className="tabular px-3 py-2.5 text-right">{price(t.exitPrice, t.pricePrecision)}</td>
                    <td className="px-3 py-2.5">
                      <span className={classNames('text-[10.5px] uppercase tracking-wider', t.dataVerified ? 'text-ink-faint' : 'text-gold')}>
                        {t.settlementSource ?? '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right"><StatusBadge status={t.status} /></td>
                    <td className={classNames('tabular px-5 py-2.5 text-right font-semibold', (t.pnlMinor ?? 0) > 0 ? 'text-up' : (t.pnlMinor ?? 0) < 0 ? 'text-down' : 'text-ink-faint')}>
                      {t.pnlMinor === null ? '—' : signedMoney(t.pnlMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {trades.length >= take && (
          <div className="border-t border-rule-soft p-3 text-center">
            <button onClick={() => setTake((t) => t + 25)} className="text-[12px] text-accent hover:underline">
              Load more
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
