import type { Candle, ChartInterval, MarketDataProvider, ProviderInstrument, Quote } from './types.js';

/**
 * Kraken public market data — an authorized exchange feed, no API key required.
 * Docs: https://docs.kraken.com/api/docs/rest-api/get-ticker-information
 * Used for crypto instruments only. Every quote from here is marked verified.
 */
const PAIR_MAP: Record<string, { request: string; result: string }> = {
  'BTC/USD': { request: 'XBTUSD', result: 'XXBTZUSD' },
  'ETH/USD': { request: 'ETHUSD', result: 'XETHZUSD' },
  'SOL/USD': { request: 'SOLUSD', result: 'SOLUSD' },
  'XRP/USD': { request: 'XRPUSD', result: 'XXRPZUSD' },
  'ADA/USD': { request: 'ADAUSD', result: 'ADAUSD' },
  'DOGE/USD': { request: 'XDGUSD', result: 'XXDGZUSD' },
};

const INTERVAL_MAP: Record<ChartInterval, number> = { '1m': 1, '5m': 5, '15m': 15, '1h': 60, '4h': 240, '1d': 1440 };

const BASE = 'https://api.kraken.com/0/public';

async function getJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`kraken http ${res.status}`);
    const json = (await res.json()) as { error?: string[]; result?: unknown };
    if (json.error && json.error.length) throw new Error(`kraken error: ${json.error.join(', ')}`);
    return json.result as T;
  } finally {
    clearTimeout(timer);
  }
}

function resolveResultKey(result: Record<string, unknown>, instrument: ProviderInstrument): string | null {
  const mapped = PAIR_MAP[instrument.symbol]?.result;
  if (mapped && result[mapped]) return mapped;
  const normalized = instrument.symbol.replace('/', '').toUpperCase();
  for (const key of Object.keys(result)) {
    const norm = key.replace(/^X(?=[A-Z]{3})/, '').replace(/Z(?=[A-Z]{3}$)/, '');
    if (norm === normalized || key === normalized) return key;
  }
  return null;
}

export const krakenProvider: MarketDataProvider = {
  name: 'kraken',

  async fetchQuotes(instruments: ProviderInstrument[]): Promise<Quote[]> {
    const supported = instruments.filter((i) => PAIR_MAP[i.symbol]);
    if (!supported.length) return [];
    const pairs = supported.map((i) => PAIR_MAP[i.symbol].request).join(',');
    const result = await getJson<Record<string, { c: [string, string] }>>(`${BASE}/Ticker?pair=${pairs}`);
    const now = new Date();
    const quotes: Quote[] = [];
    for (const instrument of supported) {
      const key = resolveResultKey(result as unknown as Record<string, unknown>, instrument);
      if (!key) continue;
      const last = Number((result as Record<string, { c: [string, string] }>)[key].c[0]);
      if (!Number.isFinite(last) || last <= 0) continue;
      quotes.push({
        instrumentId: instrument.id,
        symbol: instrument.symbol,
        price: last,
        source: 'kraken',
        ts: now,
        isVerified: true,
      });
    }
    return quotes;
  },

  async fetchCandles(instrument: ProviderInstrument, interval: ChartInterval): Promise<Candle[]> {
    const pair = PAIR_MAP[instrument.symbol]?.request;
    if (!pair) throw new Error('kraken: unsupported pair');
    const minutes = INTERVAL_MAP[interval];
    const result = await getJson<Record<string, unknown[]>>(`${BASE}/OHLC?pair=${pair}&interval=${minutes}`);
    const key = resolveResultKey(result as unknown as Record<string, unknown>, instrument);
    if (!key) throw new Error('kraken: no candle data');
    const rows = (result as unknown as Record<string, unknown[][]>)[key];
    return rows
      .filter((r) => r.length >= 5)
      .map((r) => ({
        time: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
      }))
      .filter((c) => Number.isFinite(c.close) && c.close > 0);
  },
};
