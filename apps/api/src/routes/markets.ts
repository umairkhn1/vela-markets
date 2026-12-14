import { Router } from 'express';
import { env } from '../env.js';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound, badRequest } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { getSnapshot, getCandles, latestTick, ensureFreshTicks, STALE_TICK_MS } from '../services/marketdata/index.js';
import { CHART_INTERVALS } from '../services/marketdata/types.js';
import { twelveDataAvailable } from '../services/marketdata/twelvedata.js';

export const marketsRouter = Router();

// Public: which real-money rails are switched on for this deployment.
marketsRouter.get('/gates', (_req, res) => {
  res.json({
    realTrading: env.REAL_TRADING_ENABLED,
    realDeposits: env.REAL_DEPOSITS_ENABLED,
    realWithdrawals: env.REAL_WITHDRAWALS_ENABLED,
    provider: env.PAYMENTS_PROVIDER,
  });
});

marketsRouter.get('/instruments', async (_req, res, next) => {
  try {
    if (env.SERVERLESS) await ensureFreshTicks().catch(() => {});
    res.json({ instruments: await getSnapshot() });
  } catch (e) {
    next(e);
  }
});

marketsRouter.get('/status', async (_req, res, next) => {
  try {
    const last = await prisma.marketTick.findFirst({ orderBy: { ts: 'desc' } });
    const counts = await prisma.marketTick.count();
    res.json({
      tickCount: counts,
      lastTickAt: last?.ts ?? null,
      lastSource: last?.source ?? null,
      stale: !last || Date.now() - last.ts.getTime() > STALE_TICK_MS,
      providers: {
        kraken: process.env.KRAKEN_ENABLED !== 'false',
        twelvedata: twelveDataAvailable(),
        syntheticFallback: true,
      },
    });
  } catch (e) {
    next(e);
  }
});

marketsRouter.get(
  '/instruments/:symbol',
  validate(z.object({ symbol: z.string().min(3).max(20) }), 'params'),
  async (req, res, next) => {
    try {
      const instrument = await prisma.instrument.findUnique({ where: { symbol: req.params.symbol.toUpperCase() } });
      if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND');
      const tick = await latestTick(instrument.id);
      res.json({
        instrument: {
          ...instrument,
          durationsSeconds: JSON.parse(instrument.durationsSeconds) as number[],
        },
        tick: tick ? { price: tick.price, ts: tick.ts, source: tick.source, isVerified: tick.isVerified } : null,
      });
    } catch (e) {
      next(e);
    }
  },
);

marketsRouter.get(
  '/instruments/:symbol/candles',
  validate(z.object({ symbol: z.string().min(3).max(20) }), 'params'),
  validate(z.object({ interval: z.enum(CHART_INTERVALS).default('1m') }), 'query'),
  async (req, res, next) => {
    try {
      const instrument = await prisma.instrument.findUnique({ where: { symbol: req.params.symbol.toUpperCase() } });
      if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND');
      const interval = (req.query as { interval: (typeof CHART_INTERVALS)[number] }).interval;
      const result = await getCandles(instrument.id, interval);
      if (!result.candles.length) throw badRequest('NO_CANDLE_DATA', 'No chart data available for this instrument');
      res.json({ symbol: instrument.symbol, interval, source: result.source, verified: result.verified, candles: result.candles });
    } catch (e) {
      next(e);
    }
  },
);
