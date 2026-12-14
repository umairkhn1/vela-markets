import type { Candle, ChartInterval, MarketDataProvider, ProviderInstrument, Quote } from './types.js';
import { env } from '../../env.js';

/**
 * Twelve Data — licensed feed for FX, metals and indices.
 * Requires TWELVEDATA_API_KEY. Without a key this provider reports itself unavailable
 * and those instruments stay non-tradable rather than showing invented prices.
 */
const BASE = 'https://api.twelvedata.com';
const INTERVAL_MAP: Record<ChartInterval, string> = {
  '1m': '1min', '5m': '5min', '15m': '15min', '1h': '1h', '4h': '4h', '1d': '1day',
};

export const twelveDataAvailable = () => Boolean(env.TWELVEDATA_API_KEY);

async function getJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`twelvedata http ${res.status}`);
    const json = (await res.json()) as { status?: string; message?: string; code?: number };
    if (json.status === 'error' || (json.code && json.code !== 200)) {
      throw new Error(`twelvedata: ${json.message ?? 'error'}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export const twelveDataProvider: MarketDataProvider = {
  name: 'twelvedata',

  async fetchQuotes(instruments: ProviderInstrument[]): Promise<Quote[]> {
    if (!twelveDataAvailable() || !instruments.length) return [];
    const symbols = instruments.map((i) => i.providerSymbol).join(',');
    const url = `${BASE}/price?symbol=${encodeURIComponent(symbols)}&apikey=${env.TWELVEDATA_API_KEY}`;
    const raw = await getJson<Record<string, { price: string }>>(url);
    const now = new Date();
    const out: Quote[] = [];
    for (const instrument of instruments) {
      const entry = raw[instrument.providerSymbol];
      if (!entry?.price) continue;
      const price = Number(entry.price);
      if (!Number.isFinite(price) || price <= 0) continue;
      out.push({ instrumentId: instrument.id, symbol: instrument.symbol, price, source: 'twelvedata', ts: now, isVerified: true });
    }
    return out;
  },

  async fetchCandles(instrument: ProviderInstrument, interval: ChartInterval): Promise<Candle[]> {
    if (!twelveDataAvailable()) throw new Error('twelvedata: API key not configured');
    const url = `${BASE}/time_series?symbol=${encodeURIComponent(instrument.providerSymbol)}&interval=${INTERVAL_MAP[interval]}&outputsize=300&apikey=${env.TWELVEDATA_API_KEY}`;
    const raw = await getJson<{ values: { datetime: string; open: string; high: string; low: string; close: string }[] }>(url);
    return (raw.values ?? [])
      .map((v) => ({
        time: Math.floor(new Date(v.datetime.replace(' ', 'T') + 'Z').getTime() / 1000),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
      }))
      .filter((c) => Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);
  },
};
