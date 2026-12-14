'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Badge, Button, Empty, Input, Segmented, Spinner, useToast } from '@/components/ui';
import { PriceChart } from '@/components/PriceChart';
import { ApiClientError, get, post, type Instrument, type Trade } from '@/lib/api';
import { classNames, durationLabel, money, price, signedMoney, timeLeft } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';
import { useTicks } from '@/lib/useTicks';

const CLASSES = ['ALL', 'CRYPTO', 'FOREX', 'COMMODITY', 'INDEX'] as const;

function ResultBadge({ status }: { status: string }) {
  const tone = status === 'WON' ? 'up' : status === 'LOST' ? 'down' : status === 'OPEN' ? 'ink' : 'neutral';
  return <Badge tone={tone}>{status.toLowerCase()}</Badge>;
}

function Terminal() {
  const params = useSearchParams();
  const { me, refresh } = useAuth();
  const { mode, setMode } = useMode();
  const { quotes, connected } = useTicks();
  const { push } = useToast();

  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [assetClass, setAssetClass] = useState<(typeof CLASSES)[number]>('ALL');
  const [selected, setSelected] = useState<string>(params.get('symbol') ?? 'BTC/USD');
  const [direction, setDirection] = useState<'UP' | 'DOWN'>('UP');
  const [stake, setStake] = useState('25');
  const [duration, setDuration] = useState(60);
  const [openTrades, setOpenTrades] = useState<Trade[]>([]);
  const [recent, setRecent] = useState<Trade[]>([]);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [chartHeight, setChartHeight] = useState(380);

  const account = me?.accounts.find((a) => a.mode === mode);
  const instrument = instruments.find((i) => i.symbol === selected);
  const livePrice = quotes[selected]?.price ?? instrument?.price ?? null;
  const precision = instrument?.pricePrecision ?? 2;
  const loadInstruments = useCallback(() => {
    get<{ instruments: Instrument[] }>('/markets/instruments').then((d) => setInstruments(d.instruments)).catch(() => {});
  }, []);

  const loadTrades = useCallback(() => {
    get<{ trades: Trade[] }>('/trades?take=12').then((d) => setRecent(d.trades)).catch(() => {});
    get<{ trades: Trade[] }>(`/trades?status=OPEN&take=20`).then((d) => setOpenTrades(d.trades)).catch(() => {});
  }, []);

  useEffect(() => {
    loadInstruments();
    loadTrades();
    const a = window.setInterval(loadInstruments, 15000);
    const b = window.setInterval(loadTrades, 4000);
    const c = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(a);
      window.clearInterval(b);
      window.clearInterval(c);
    };
  }, [loadInstruments, loadTrades]);

  useEffect(() => {
    const fit = () => setChartHeight(window.innerWidth < 640 ? 240 : 380);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    if (instrument && !instrument.durationsSeconds.includes(duration)) {
      setDuration(instrument.durationsSeconds[0] ?? 60);
    }
  }, [instrument, duration]);

  const stakeMinor = useMemo(() => {
    const n = Number(stake);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  }, [stake]);

  const payout = instrument ? Math.floor((stakeMinor * instrument.payoutBps) / 10000) : 0;
  const total = stakeMinor + payout;
  const balanceMinor = account?.balanceMinor ?? 0;
  const insufficient = stakeMinor > balanceMinor;
  const belowMin = instrument ? stakeMinor < instrument.minStakeMinor : false;
  const realBlocked = mode === 'REAL' && (!me?.gates.realTrading || account?.locked);

  async function place() {
    if (!instrument) return;
    setBusy(true);
    try {
      await post<{ trade: Trade }>('/trades', {
        instrumentId: instrument.id,
        mode,
        direction,
        stakeMinor,
        durationSeconds: duration,
        clientRequestId: crypto.randomUUID(),
      });
      push(`${direction} ${instrument.symbol} opened · ${money(stakeMinor)} staked`, 'success');
      await Promise.all([refresh(), loadTrades()]);
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Could not place the trade', 'error');
    } finally {
      setBusy(false);
    }
  }

  const visible = instruments.filter((i) => assetClass === 'ALL' || i.assetClass === assetClass);
  const myOpen = openTrades.filter((t) => t.mode === mode);
  const myRecent = recent.filter((t) => t.mode === mode);
  const disabled = busy || !instrument || insufficient || belowMin || realBlocked || !instrument.tradeable;

  return (
    <div className="grid gap-3 xl:grid-cols-[204px_minmax(0,1fr)_318px]">
      {/* ------------------------------------------------------- market rail */}
      <aside className="order-2 border border-rule bg-card xl:order-1">
        <div className="flex flex-wrap gap-1 border-b border-rule p-2">
          {CLASSES.map((c) => (
            <button
              key={c}
              onClick={() => setAssetClass(c)}
              className={classNames(
                'border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] transition-colors',
                assetClass === c ? 'border-ink bg-ink text-cream' : 'border-transparent text-ink-faint hover:text-ink',
              )}
            >
              {c === 'ALL' ? 'all' : c === 'COMMODITY' ? 'metals' : c.toLowerCase()}
            </button>
          ))}
        </div>
        <div className="max-h-[560px] overflow-y-auto">
          {visible.map((i) => {
            const live = quotes[i.symbol]?.price ?? i.price;
            const active = i.symbol === selected;
            return (
              <button
                key={i.id}
                onClick={() => setSelected(i.symbol)}
                className={classNames(
                  'flex w-full items-center justify-between border-b border-rule-soft px-2.5 py-2 text-left transition-colors',
                  active ? 'border-l-2 border-l-ink bg-sand/70' : 'border-l-2 border-l-transparent hover:bg-sand/40',
                )}
              >
                <span>
                  <span className="block text-[11.5px] font-medium tracking-wide">{i.symbol}</span>
                  <span className="block text-[9px] uppercase tracking-[0.1em] text-ink-faint">
                    {(i.payoutBps / 100).toFixed(0)}% · {i.isVerified ? 'live' : 'sim'}
                  </span>
                </span>
                <span className="num text-[11px] text-ink-soft">
                  {live != null ? live.toFixed(i.pricePrecision ?? 2) : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* ------------------------------------------------------------ chart */}
      <section className="order-1 min-w-0 space-y-3 xl:order-2">
        <div className="border border-rule bg-card">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule px-4 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="font-display text-[18px] leading-none tracking-tight">{instrument?.symbol ?? '—'}</h1>
                <Badge tone={instrument?.isVerified ? 'up' : 'warn'} className="text-[9px]">
                  {instrument?.isVerified ? instrument.tickSource : 'simulated'}
                </Badge>
                {!connected && <Badge tone="neutral" className="text-[9px]">polling</Badge>}
              </div>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="num text-[24px] font-medium leading-none tracking-tight sm:text-[27px]">
                  {livePrice != null ? livePrice.toFixed(precision) : '—'}
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="label mb-1">Payout</div>
              <div className="num text-[15px] font-medium">{instrument ? `${(instrument.payoutBps / 100).toFixed(0)}%` : '—'}</div>
            </div>
          </div>
          <div className="p-2">
            <PriceChart symbol={selected} livePrice={livePrice} precision={precision} height={chartHeight} />
          </div>
        </div>

        {/* open positions on this market */}
        <div className="border border-rule bg-card">
          <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
            <h2 className="label label-ink">Your open positions</h2>
            <span className="num text-[10.5px] text-ink-faint">{myOpen.length} live</span>
          </div>
          {myOpen.length === 0 ? (
            <Empty title="No open positions">
              Stake a contract on the right. It settles automatically at expiry and posts to the ledger.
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
                  <th className="num text-right">Return</th>
                  <th className="num text-right">Expires</th>
                </tr>
              </thead>
              <tbody>
                {myOpen.map((t) => {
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
                      <td className="num text-right text-ink-soft">{money(t.potentialReturnMinor)}</td>
                      <td className="num text-right font-medium">{timeLeft(t.expiryTs, now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
</div>
          )}
        </div>

        {/* recent */}
        <div className="border border-rule bg-card">
          <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
            <h2 className="label label-ink">Recent trades</h2>
          </div>
          {myRecent.length === 0 ? (
            <Empty title="No trade history yet" />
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
                {myRecent.slice(0, 6).map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium tracking-wide">{t.symbol}</td>
                    <td className="text-ink-soft">{t.direction}</td>
                    <td className="num text-right text-ink-soft">{price(t.entryPrice, t.pricePrecision)}</td>
                    <td className="num text-right text-ink-soft">{price(t.exitPrice, t.pricePrecision)}</td>
                    <td>
                      <ResultBadge status={t.status} />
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
        </div>
      </section>

      {/* ----------------------------------------------------------- ticket */}
      <aside className="order-3 space-y-3">
        <div className="border border-rule bg-card">
          <div className="flex items-center justify-between border-b border-rule px-3 py-2">
            <span className="label label-ink">Order ticket</span>
            <div className="flex border border-rule">
              {(['DEMO', 'REAL'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={classNames(
                    'px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.1em]',
                    mode === m ? 'bg-ink text-cream' : 'text-ink-faint hover:text-ink',
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 p-3">
            {realBlocked && (
              <Alert tone="warn">Real-money trading is disabled on this deployment.</Alert>
            )}

            {/* side */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setDirection('UP')}
                className={classNames(
                  'border py-2.5 text-[11.5px] font-medium uppercase tracking-[0.14em] transition-all',
                  direction === 'UP'
                    ? 'border-up bg-up text-cream'
                    : 'border-rule bg-card text-ink-soft hover:border-up hover:text-up',
                )}
              >
                Higher ↑
              </button>
              <button
                onClick={() => setDirection('DOWN')}
                className={classNames(
                  'border py-2.5 text-[11.5px] font-medium uppercase tracking-[0.14em] transition-all',
                  direction === 'DOWN'
                    ? 'border-down bg-down text-cream'
                    : 'border-rule bg-card text-ink-soft hover:border-down hover:text-down',
                )}
              >
                Lower ↓
              </button>
            </div>

            {/* stake */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="label">Stake</span>
                <span className="num text-[10.5px] text-ink-faint">balance {money(balanceMinor)}</span>
              </div>
              <div className="flex items-center border border-rule bg-card">
                <span className="border-r border-rule px-2.5 text-[12px] text-ink-faint">$</span>
                <Input
                  value={stake}
                  onChange={(e) => setStake(e.target.value.replace(/[^0-9.]/g, ''))}
                  inputMode="decimal"
                  className="num border-0 py-2 text-[14px] focus:border-0"
                />
              </div>
              <div className="mt-1.5 grid grid-cols-4 gap-1">
                {[10, 25, 50, 100].map((v) => (
                  <button
                    key={v}
                    onClick={() => setStake(String(v))}
                    className={classNames(
                      'border py-1 text-[10.5px] transition-colors',
                      stake === String(v) ? 'border-ink bg-sand text-ink' : 'border-rule text-ink-faint hover:text-ink',
                    )}
                  >
                    ${v}
                  </button>
                ))}
              </div>
            </div>

            {/* duration */}
            <div>
              <span className="label mb-1.5 block">Expiry</span>
              <div className="grid grid-cols-3 gap-1">
                {(instrument?.durationsSeconds ?? [60, 180, 300]).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDuration(d)}
                    className={classNames(
                      'border py-1.5 text-[11px] transition-colors',
                      duration === d ? 'border-ink bg-ink text-cream' : 'border-rule text-ink-soft hover:border-ink hover:text-ink',
                    )}
                  >
                    {durationLabel(d)}
                  </button>
                ))}
              </div>
            </div>

            {/* summary */}
            <dl className="divide-y divide-rule-soft border-y border-rule text-[11.5px]">
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Payout rate</dt>
                <dd className="num">{instrument ? `${(instrument.payoutBps / 100).toFixed(0)}%` : '—'}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Potential profit</dt>
                <dd className="num text-up">+{money(payout)}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Total return</dt>
                <dd className="num">{money(total)}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Possible loss</dt>
                <dd className="num text-down">-{money(stakeMinor)}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Entry</dt>
                <dd className="num">{livePrice != null ? livePrice.toFixed(precision) : '—'}</dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-ink-soft">Expires at</dt>
                <dd className="num">
                  {new Date(now + duration * 1000).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </dd>
              </div>
            </dl>

            {insufficient && <Alert tone="down">Stake exceeds your {mode.toLowerCase()} balance.</Alert>}
            {belowMin && instrument && <Alert tone="neutral">Minimum stake is {money(instrument.minStakeMinor)}.</Alert>}

            <Button
              size="lg"
              variant={direction === 'UP' ? 'up' : 'down'}
              className="w-full"
              disabled={disabled}
              onClick={place}
            >
              {busy ? <Spinner /> : direction === 'UP' ? `Buy higher · ${money(stakeMinor)}` : `Buy lower · ${money(stakeMinor)}`}
            </Button>

            <p className="text-[9.5px] leading-relaxed text-ink-faint">
              Entry is the last stored tick when the order is accepted. Settlement uses the first tick at or after
              expiry. A tie voids the contract and refunds the stake.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default function TradePage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 text-[12.5px] text-ink-soft">
          <Spinner /> Loading terminal…
        </div>
      }
    >
      <Terminal />
    </Suspense>
  );
}
