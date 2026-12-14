import { prisma } from '../../db.js';
import { log } from '../../lib/logger.js';
import { cache } from '../../lib/cache.js';
import { env } from '../../env.js';
import { krakenProvider } from './kraken.js';
import { twelveDataProvider, twelveDataAvailable } from './twelvedata.js';
import { syntheticProvider } from './synthetic.js';
import type { Candle, ChartInterval, ProviderInstrument, Quote } from './types.js';

export const STALE_TICK_MS = 90_000;

type InstrumentRow = Awaited<ReturnType<typeof loadInstruments>>[number];

async function loadInstruments() {
  return prisma.instrument.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
}

function toProviderInstrument(i: InstrumentRow): ProviderInstrument {
  return {
    id: i.id,
    symbol: i.symbol,
    providerSymbol: i.providerSymbol,
    dataSource: i.dataSource,
    pricePrecision: i.pricePrecision,
  };
}

export type TickListener = (quotes: Quote[]) => void;
const listeners = new Set<TickListener>();
export function onTicks(fn: TickListener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Pull one round of prices and persist them as MarketTick rows.
 * Provider failure falls back to the synthetic feed with isVerified=false — such ticks
 * can settle demo trades but are never accepted for real money.
 */
export async function refreshTicks(): Promise<{ inserted: number; verified: number; errors: string[] }> {
  const instruments = await loadInstruments();
  if (!instruments.length) return { inserted: 0, verified: 0, errors: [] };

  const quotes: Quote[] = [];
  const errors: string[] = [];

  const krakenRows = instruments.filter((i) => i.dataSource === 'kraken');
  if (krakenRows.length && env.KRAKEN_ENABLED) {
    try {
      quotes.push(...(await krakenProvider.fetchQuotes(krakenRows.map(toProviderInstrument))));
    } catch (e) {
      errors.push(`kraken: ${String(e)}`);
      for (const row of krakenRows) {
        quotes.push(...(await syntheticProvider.fetchQuotes([toProviderInstrument(row)])));
      }
    }
  }

  const tdRows = instruments.filter((i) => i.dataSource === 'twelvedata');
  if (tdRows.length) {
    if (twelveDataAvailable()) {
      try {
        quotes.push(...(await twelveDataProvider.fetchQuotes(tdRows.map(toProviderInstrument))));
      } catch (e) {
        errors.push(`twelvedata: ${String(e)}`);
        for (const row of tdRows) quotes.push(...(await syntheticProvider.fetchQuotes([toProviderInstrument(row)])));
      }
    } else {
      errors.push('twelvedata: API key not configured — falling back to synthetic (demo only)');
      for (const row of tdRows) quotes.push(...(await syntheticProvider.fetchQuotes([toProviderInstrument(row)])));
    }
  }

  const synthRows = instruments.filter((i) => i.dataSource === 'synthetic');
  if (synthRows.length) {
    quotes.push(...(await syntheticProvider.fetchQuotes(synthRows.map(toProviderInstrument))));
  }

  if (quotes.length) {
    await prisma.marketTick.createMany({
      data: quotes.map((q) => ({
        instrumentId: q.instrumentId,
        price: q.price,
        source: q.source,
        isVerified: q.isVerified,
        ts: q.ts,
      })),
    });
    for (const fn of listeners) {
      try {
        fn(quotes);
      } catch (e) {
        log.error('ticker.listener_failed', { err: String(e) });
      }
    }
  }

  const verified = quotes.filter((q) => q.isVerified).length;
  if (errors.length) log.warn('ticker.partial', { errors });
  return { inserted: quotes.length, verified, errors };
}

let timer: NodeJS.Timeout | null = null;
/**
 * Serverless hosts have no interval timer. Before serving a snapshot we make sure the
 * newest stored tick is recent, refreshing inline when it is not.
 */
let refreshing: Promise<unknown> | null = null;
export async function ensureFreshTicks(maxAgeMs = 45_000) {
  const newest = await prisma.marketTick.findFirst({ orderBy: { ts: 'desc' }, select: { ts: true } });
  if (newest && Date.now() - newest.ts.getTime() < maxAgeMs) return;
  if (!refreshing) {
    refreshing = refreshTicks().finally(() => {
      refreshing = null;
    });
  }
  await refreshing;
}

export function startTicker() {
  if (timer) return;
  const run = () => {
    refreshTicks().catch((e) => log.error('ticker.failed', { err: String(e) }));
  };
  run();
  timer = setInterval(run, env.MARKET_POLL_MS);
  log.info('ticker.started', { intervalMs: env.MARKET_POLL_MS });
}
export function stopTicker() {
  if (timer) clearInterval(timer);
  timer = null;
}

export async function latestTick(instrumentId: string) {
  return prisma.marketTick.findFirst({ where: { instrumentId }, orderBy: { ts: 'desc' } });
}

/** Latest tick at or before a timestamp — the auditable entry/exit price rule. */
export async function tickAtOrBefore(instrumentId: string, at: Date) {
  return prisma.marketTick.findFirst({
    where: { instrumentId, ts: { lte: at } },
    orderBy: { ts: 'desc' },
  });
}

export async function firstTickAfter(instrumentId: string, at: Date) {
  return prisma.marketTick.findFirst({
    where: { instrumentId, ts: { gte: at } },
    orderBy: { ts: 'asc' },
  });
}

export async function getCandles(instrumentId: string, interval: ChartInterval): Promise<{ candles: Candle[]; source: string; verified: boolean }> {
  const cacheKey = `candles:${instrumentId}:${interval}`;
  const cached = await cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const instrument = await prisma.instrument.findUnique({ where: { id: instrumentId } });
  if (!instrument) throw new Error('INSTRUMENT_NOT_FOUND');
  const p = toProviderInstrument(instrument);

  let result: { candles: Candle[]; source: string; verified: boolean };
  try {
    if (instrument.dataSource === 'kraken') {
      result = { candles: await krakenProvider.fetchCandles!(p, interval), source: 'kraken', verified: true };
    } else if (instrument.dataSource === 'twelvedata' && twelveDataAvailable()) {
      result = { candles: await twelveDataProvider.fetchCandles!(p, interval), source: 'twelvedata', verified: true };
    } else {
      result = { candles: await syntheticProvider.fetchCandles!(p, interval), source: 'synthetic', verified: false };
    }
  } catch (e) {
    log.warn('candles.fallback', { instrument: instrument.symbol, err: String(e) });
    result = { candles: await syntheticProvider.fetchCandles!(p, interval), source: 'synthetic', verified: false };
  }

  if (result.candles.length) await cache.set(cacheKey, JSON.stringify(result), 15);
  return result;
}

export interface MarketSnapshotItem {
  id: string;
  symbol: string;
  name: string;
  assetClass: string;
  pricePrecision: number;
  payoutBps: number;
  minStakeMinor: number;
  maxStakeMinor: number;
  durationsSeconds: number[];
  demoEnabled: boolean;
  realTradingEnabled: boolean;
  dataSource: string;
  price: number | null;
  changePct: number | null;
  tickTs: string | null;
  tickSource: string | null;
  isVerified: boolean;
  isStale: boolean;
  tradeable: boolean;
}

export async function getSnapshot(): Promise<MarketSnapshotItem[]> {
  const instruments = await loadInstruments();
  const out: MarketSnapshotItem[] = [];
  for (const i of instruments) {
    const [tick, first] = await Promise.all([
      latestTick(i.id),
      prisma.marketTick.findFirst({ where: { instrumentId: i.id }, orderBy: { ts: 'asc' } }),
    ]);
    const price = tick?.price ?? null;
    const changePct = first && price ? ((price - first.price) / first.price) * 100 : null;
    const stale = !tick || Date.now() - tick.ts.getTime() > STALE_TICK_MS;
    out.push({
      id: i.id,
      symbol: i.symbol,
      name: i.name,
      assetClass: i.assetClass,
      pricePrecision: i.pricePrecision,
      payoutBps: i.payoutBps,
      minStakeMinor: i.minStakeMinor,
      maxStakeMinor: i.maxStakeMinor,
      durationsSeconds: JSON.parse(i.durationsSeconds) as number[],
      demoEnabled: i.demoEnabled,
      realTradingEnabled: i.realTradingEnabled,
      dataSource: i.dataSource,
      price,
      changePct: changePct === null ? null : Number(changePct.toFixed(2)),
      tickTs: tick?.ts.toISOString() ?? null,
      tickSource: tick?.source ?? null,
      isVerified: tick?.isVerified ?? false,
      isStale: stale,
      tradeable: Boolean(tick) && !stale && (i.dataSource === 'synthetic' ? i.demoEnabled : true),
    });
  }
  return out;
}
