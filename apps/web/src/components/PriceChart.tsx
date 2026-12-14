'use client';

import { useEffect, useRef, useState } from 'react';
import { createChart, CrosshairMode, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { get, type Candle } from '@/lib/api';
import { Segmented, Spinner } from '@/components/ui';
import { classNames } from '@/lib/format';

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
type Interval = (typeof INTERVALS)[number];

export function PriceChart({
  symbol,
  livePrice,
  precision = 2,
  height = 380,
}: {
  symbol: string;
  livePrice?: number | null;
  precision?: number;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const lastCandleRef = useRef<Candle | null>(null);
  const [interval, setInterval] = useState<Interval>('1m');
  const [meta, setMeta] = useState<{ source: string; verified: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // create chart once
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      height,
      layout: {
        background: { type: 'solid' as never, color: 'transparent' },
        textColor: '#8b8173',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: { vertLines: { color: 'rgba(23,20,15,0.05)' }, horzLines: { color: 'rgba(23,20,15,0.05)' } },
      rightPriceScale: { borderColor: '#dcd2bf', scaleMargins: { top: 0.12, bottom: 0.12 } },
      timeScale: { borderColor: '#dcd2bf', timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#17140f', width: 1, style: 3, labelBackgroundColor: '#17140f' },
        horzLine: { color: '#17140f', width: 1, style: 3, labelBackgroundColor: '#17140f' },
      },
      handleScale: { axisPressedMouseMove: true },
    });
    const series = chart.addCandlestickSeries({
      upColor: '#1d6b4c',
      downColor: '#a83e2b',
      wickUpColor: '#1d6b4c',
      wickDownColor: '#a83e2b',
      borderVisible: false,
      priceFormat: { type: 'price', precision, minMove: Math.pow(10, -precision) },
    });
    chartRef.current = chart;
    seriesRef.current = series;

    const onResize = () => chart.applyOptions({ width: containerRef.current?.clientWidth ?? 0 });
    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [height, precision]);

  // load candles on symbol/interval change
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    get<{ candles: Candle[]; source: string; verified: boolean }>(`/markets/instruments/${encodeURIComponent(symbol)}/candles?interval=${interval}`)
      .then((data) => {
        if (!alive || !seriesRef.current) return;
        seriesRef.current.setData(data.candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        lastCandleRef.current = data.candles[data.candles.length - 1] ?? null;
        setMeta({ source: data.source, verified: data.verified });
        chartRef.current?.timeScale().fitContent();
      })
      .catch((e) => alive && setError(e?.message ?? 'Chart unavailable'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [symbol, interval]);

  // fold live ticks into the newest candle
  useEffect(() => {
    if (!livePrice || !seriesRef.current || !lastCandleRef.current) return;
    const step = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[interval];
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = nowSec - (nowSec % step);
    const last = lastCandleRef.current;

    const next: Candle =
      bucket > last.time
        ? { time: bucket, open: last.close, high: livePrice, low: livePrice, close: livePrice }
        : {
            time: last.time,
            open: last.open,
            high: Math.max(last.high, livePrice),
            low: Math.min(last.low, livePrice),
            close: livePrice,
          };
    lastCandleRef.current = next;
    seriesRef.current.update({ ...next, time: next.time as UTCTimestamp });
  }, [livePrice, interval]);

  return (
    <div className="relative">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="flex items-center gap-2">
          <Segmented
            size="sm"
            options={INTERVALS.map((i) => ({ value: i, label: i }))}
            value={interval}
            onChange={(v) => setInterval(v)}
          />
          {meta && (
            <span className={classNames('text-[10.5px] uppercase tracking-[0.12em]', meta.verified ? 'text-ink-faint' : 'text-gold')}>
              {meta.source}
              {meta.verified ? '' : ' · simulated'}
            </span>
          )}
        </div>
        {loading && <Spinner className="h-3.5 w-3.5 text-ink-faint" />}
      </div>
      <div ref={containerRef} className="w-full" />
      {error && <div className="absolute inset-0 grid place-items-center rounded-xl bg-card/80 text-[12.5px] text-ink-soft">{error}</div>}
    </div>
  );
}
