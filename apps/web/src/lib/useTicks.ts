'use client';

import { useEffect, useRef, useState } from 'react';
import { get, post } from '@/lib/api';

export interface LiveQuote {
  instrumentId: string;
  symbol: string;
  price: number;
  source: string;
  isVerified: boolean;
  ts: string;
}

/**
 * Live price stream over WebSocket. The socket needs a short-lived token, fetched
 * once and refreshed on reconnect. Falls back to polling if the socket cannot open.
 */
export function useTicks() {
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const debug = (patch: Record<string, unknown>) => {
      if (typeof window === 'undefined') return;
      const w = window as unknown as { __velaWs?: Record<string, unknown> };
      w.__velaWs = { ...(w.__velaWs ?? {}), ...patch };
    };

    // Serverless hosts cannot hold a socket, so after two failed attempts we poll REST
    const startPolling = () => {
      if (pollRef.current) return;
      pollRef.current = setInterval(async () => {
        try {
          const data = await get<{ instruments: Array<Record<string, unknown>> }>('/markets/instruments');
          setQuotes((prev) => {
            const next = { ...prev };
            for (const i of data.instruments) {
              const p = i.price as number | null;
              if (p !== null && p !== undefined) {
                next[i.symbol as string] = {
                  instrumentId: i.id as string,
                  symbol: i.symbol as string,
                  price: p,
                  source: (i.tickSource as string) ?? 'rest',
                  isVerified: Boolean(i.isVerified),
                  ts: (i.tickTs as string) ?? new Date().toISOString(),
                };
              }
            }
            return next;
          });
        } catch {
          /* keep polling */
        }
      }, 6000);
    };

    const connect = async () => {
      if (closed) return;
      try {
        const { token } = await post<{ token: string }>('/auth/stream-token');
        const base = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://127.0.0.1:4000/ws';
        debug({ stage: 'token-ok', url: `${base}` });
        const ws = new WebSocket(`${base}?token=${token}`);
        socketRef.current = ws;

        ws.onopen = () => {
          retryRef.current = 0;
          setConnected(true);
          debug({ stage: 'open' });
        };
        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data as string);
          if (msg.type === 'snapshot' && Array.isArray(msg.instruments)) {
            // seed prices immediately so the UI never shows a blank price while waiting for the first tick
            setQuotes((prev) => {
              const next = { ...prev };
              for (const i of msg.instruments) {
                if (i.price !== null && i.price !== undefined) {
                  next[i.symbol] = {
                    instrumentId: i.id,
                    symbol: i.symbol,
                    price: i.price,
                    source: i.tickSource ?? 'rest',
                    isVerified: Boolean(i.isVerified),
                    ts: i.tickTs ?? new Date().toISOString(),
                  };
                }
              }
              return next;
            });
          }
          if (msg.type === 'ticks' && Array.isArray(msg.quotes)) {
            setQuotes((prev) => {
              const next = { ...prev };
              for (const q of msg.quotes as LiveQuote[]) next[q.symbol] = q;
              return next;
            });
          }
        };
        ws.onclose = (ev) => {
          setConnected(false);
          debug({ stage: 'closed', code: ev.code, reason: ev.reason, wasClean: ev.wasClean });
          if (closed) return;
          retryRef.current = Math.min(retryRef.current + 1, 6);
          if (retryRef.current >= 2) startPolling();
          timer = setTimeout(connect, 1000 * retryRef.current);
        };
        ws.onerror = () => {
          debug({ stage: 'error' });
          ws.close();
        };
      } catch (e) {
        debug({ stage: 'fetch-failed', error: String(e) });
        if (!closed) timer = setTimeout(connect, 4000);
      }
    };

    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (pollRef.current) clearInterval(pollRef.current);
      socketRef.current?.close();
    };
  }, []);

  return { quotes, connected };
}
