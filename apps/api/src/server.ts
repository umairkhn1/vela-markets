import http from 'node:http';
import { createApp } from './app.js';
import { env } from './env.js';
import { log } from './lib/logger.js';
import { attachMarketSocket } from './ws/hub.js';
import { startTicker, stopTicker } from './services/marketdata/index.js';
import { startSettlementWorker, stopSettlementWorker } from './workers/settlement.js';
import { prisma } from './db.js';

const app = createApp();
const server = http.createServer(app);
if (env.SERVERLESS) {
  log.warn('api.serverless_mode', { note: 'background intervals disabled; settlement runs on read and via /api/cron/tick' });
} else {
  attachMarketSocket(server);
  startTicker();
  startSettlementWorker();
}

server.listen(env.PORT, () => {
  log.info('api.listening', {
    port: env.PORT,
    appUrl: env.APP_URL,
    realTrading: env.REAL_TRADING_ENABLED,
    realDeposits: env.REAL_DEPOSITS_ENABLED,
    realWithdrawals: env.REAL_WITHDRAWALS_ENABLED,
  });
});

async function shutdown(signal: string) {
  log.info('api.shutdown', { signal });
  stopTicker();
  stopSettlementWorker();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
