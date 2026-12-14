import type { Candle, ChartInterval, MarketDataProvider, ProviderInstrument, Quote } from './types.js';
import { cache } from '../../lib/cache.js';

/**
 * Synthetic feed — a deterministic-ish random walk.
 *
 * This exists ONLY so demo accounts remain usable when no authorized provider covers
 * an instrument. Every quote is marked isVerified: false, which the trading engine
 * refuses for real-money trades. Synthetic prices must never be presented as live
 * market data.
 */
const SEEDS: Record<string, number> = {
  'EUR/USD': 1.085, 'GBP/USD': 1.272, 'USD/JPY': 157.4, 'AUD/USD': 0.662,
  'XAU/USD': 2412.5, 'XAG/USD': 30.15, 'US500': 5480, 'NAS100': 19850,
  'BTC/USD': 48000, 'ETH/USD': 1450, 'SOL/USD': 95, 'XRP/USD': 2.1,
};

const VOL: Record<string, number> = { FOREX: 0.0004, CRYPTO: 0.0015, COMMODITY: 0.0008, INDEX: 0.0006, STOCK: 0.001 };

function volFor(symbol: string) {
  if (['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD'].includes(symbol)) return VOL.CRYPTO;
  if (symbol.includes('XAU') || symbol.includes('XAG')) return VOL.COMMODITY;
  if (['US500', 'NAS100', 'GER40', 'UK100'].includes(symbol)) return VOL.INDEX;
  return VOL.FOREX;
}

export async function syntheticPrice(symbol: string): Promise<number> {
  const key = `synth:px:${symbol}`;
  const prev = Number((await cache.get(key)) ?? 0);
  const base = prev > 0 ? prev : (SEEDS[symbol] ?? 100);
  const drift = (Math.random() - 0.5) * 2 * volFor(symbol) * base;
  const next = Math.max(base + drift, base * 0.5);
  await cache.set(key, String(next), 3600);
  return Number(next.toFixed(6));
}

export const syntheticProvider: MarketDataProvider = {
  name: 'synthetic',
  async fetchQuotes(instruments: ProviderInstrument[]): Promise<Quote[]> {
    const now = new Date();
    const out: Quote[] = [];
    for (const instrument of instruments) {
      out.push({
        instrumentId: instrument.id,
        symbol: instrument.symbol,
        price: await syntheticPrice(instrument.symbol),
        source: 'synthetic',
        ts: now,
        isVerified: false,
      });
    }
    return out;
  },
  async fetchCandles(instrument: ProviderInstrument, interval: ChartInterval): Promise<Candle[]> {
    const stepSeconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[interval];
    const count = 180;
    const nowSec = Math.floor(Date.now() / 1000);
    const start = nowSec - (nowSec % stepSeconds) - count * stepSeconds;
    let price = SEEDS[instrument.symbol] ?? 100;
    const vol = volFor(instrument.symbol);
    const candles: Candle[] = [];
    for (let i = 0; i < count; i++) {
      const open = price;
      const moves = Array.from({ length: 6 }, () => (Math.random() - 0.5) * 2 * vol * price * 0.4);
      const close = open + moves.reduce((a, b) => a + b, 0);
      const high = Math.max(open, close) + Math.random() * vol * price * 0.3;
      const low = Math.min(open, close) - Math.random() * vol * price * 0.3;
      candles.push({
        time: start + i * stepSeconds,
        open: Number(open.toFixed(6)),
        high: Number(high.toFixed(6)),
        low: Number(low.toFixed(6)),
        close: Number(close.toFixed(6)),
      });
      price = close;
    }
    return candles;
  },
};
