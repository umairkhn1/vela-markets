import { Router } from 'express';
import { env, isProd } from '../env.js';
import { forbidden, ApiError } from '../lib/errors.js';
import { refreshTicks } from '../services/marketdata/index.js';
import { settleDueTrades } from '../services/trading.js';
import { log } from '../lib/logger.js';

export const cronRouter = Router();

/**
 * Scheduled maintenance endpoint for serverless deployments: refresh prices, then
 * settle every contract whose expiry has passed. Protect it with CRON_SECRET.
 */
cronRouter.all('/tick', async (req, res, next) => {
  try {
    const provided = String(req.query.secret ?? req.header('x-cron-secret') ?? '');
    if (env.CRON_SECRET) {
      if (provided !== env.CRON_SECRET) throw forbidden('Invalid cron secret');
    } else if (isProd) {
      throw new ApiError(503, 'CRON_NOT_CONFIGURED', 'Set CRON_SECRET before enabling scheduled maintenance');
    }
    const ticks = await refreshTicks();
    const settlement = await settleDueTrades(500);
    log.info('cron.tick', { ticks: ticks.inserted, settlement });
    res.json({ ok: true, ticks: ticks.inserted, ...settlement });
  } catch (e) {
    next(e);
  }
});
