import { settleDueTrades } from '../services/trading.js';
import { log } from '../lib/logger.js';

/**
 * Trade expiry worker. Runs in-process for a single-node deployment; in production run
 * it as a separate process (`npm run worker:settlement`) or a scheduled job so API
 * latency is unaffected, and guard with a Redis lock when more than one instance runs.
 */
let timer: NodeJS.Timeout | null = null;

export function startSettlementWorker(intervalMs = 5000) {
  if (timer) return;
  const run = async () => {
    try {
      const result = await settleDueTrades(200);
      if (result.settled || result.failed) log.info('settlement.tick', result);
    } catch (e) {
      log.error('settlement.worker_failed', { err: String(e) });
    }
  };
  run();
  timer = setInterval(run, intervalMs);
  log.info('settlement.worker_started', { intervalMs });
}

export function stopSettlementWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
