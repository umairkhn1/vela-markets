import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import { log } from '../lib/logger.js';
import { onTicks, getSnapshot } from '../services/marketdata/index.js';
import type { Quote } from '../services/marketdata/types.js';

/**
 * Live market stream. Clients authenticate with a 5-minute stream token (browsers
 * cannot attach headers to a WebSocket). Only public market data is broadcast.
 */
export function attachMarketSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const token = url.searchParams.get('token') ?? '';
    try {
      const payload = jwt.verify(token, env.JWT_SECRET, { issuer: 'vela-markets' }) as jwt.JwtPayload;
      if (payload.typ !== 'stream') throw new Error('wrong token');
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', async (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'snapshot', instruments: await getSnapshot() }));
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  const unsubscribe = onTicks((quotes: Quote[]) => {
    const payload = JSON.stringify({ type: 'ticks', ts: new Date().toISOString(), quotes });
    for (const client of clients) {
      if (client.readyState === 1) client.send(payload);
    }
  });

  const ping = setInterval(() => {
    for (const client of clients) if (client.readyState === 1) client.ping();
  }, 30_000);

  wss.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });

  log.info('ws.attached', { path: '/ws' });
  return wss;
}
