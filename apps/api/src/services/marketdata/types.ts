export interface Quote {
  instrumentId: string;
  symbol: string;
  price: number;
  source: string;
  ts: Date;
  isVerified: boolean;
}

export interface Candle {
  time: number; // unix seconds (Lightweight Charts format)
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MarketDataProvider {
  name: string;
  /** Returns quotes for the instruments it supports. Throws on transport/parse failure. */
  fetchQuotes(instruments: ProviderInstrument[]): Promise<Quote[]>;
  fetchCandles?(instrument: ProviderInstrument, interval: ChartInterval): Promise<Candle[]>;
}

export interface ProviderInstrument {
  id: string;
  symbol: string;
  providerSymbol: string;
  dataSource: string;
  pricePrecision: number;
}

export const CHART_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
export type ChartInterval = (typeof CHART_INTERVALS)[number];
