import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound, forbidden } from '../lib/errors.js';
import { isProd } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { rateLimit } from '../lib/rateLimit.js';
import { placeTrade, listTrades, tradeStats, settleTrade, toTradeDTO, settleExpiredForUser } from '../services/trading.js';

export const tradesRouter = Router();
tradesRouter.use(requireAuth);

tradesRouter.post(
  '/',
  rateLimit({ key: 'trade-place', limit: 60, windowSeconds: 60 }),
  validate(
    z.object({
      instrumentId: z.string().min(10).max(40),
      mode: z.enum(['DEMO', 'REAL']),
      direction: z.enum(['UP', 'DOWN']),
      stakeMinor: z.number().int().positive().max(100_000_000),
      durationSeconds: z.number().int().positive().max(86_400),
      clientRequestId: z.string().min(8).max(80).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const body = req.body as {
        instrumentId: string; mode: 'DEMO' | 'REAL'; direction: 'UP' | 'DOWN';
        stakeMinor: number; durationSeconds: number; clientRequestId?: string;
      };
      const result = await placeTrade(req.user!.id, body);
      res.status(result.idempotent ? 200 : 201).json(result);
    } catch (e) {
      next(e);
    }
  },
);

tradesRouter.get('/', async (req, res, next) => {
  try {
    await settleExpiredForUser(req.user!.id);
    const q = req.query as { mode?: string; status?: string; take?: string; skip?: string };
    const trades = await listTrades(req.user!.id, {
      mode: q.mode === 'DEMO' || q.mode === 'REAL' ? q.mode : undefined,
      status: q.status,
      take: q.take ? Number(q.take) : 25,
      skip: q.skip ? Number(q.skip) : 0,
    });
    res.json({ trades });
  } catch (e) {
    next(e);
  }
});

tradesRouter.get('/stats', async (req, res, next) => {
  try {
    await settleExpiredForUser(req.user!.id);
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    res.json(await tradeStats(req.user!.id, mode));
  } catch (e) {
    next(e);
  }
});

tradesRouter.get('/:id', async (req, res, next) => {
  try {
    const trade = await prisma.trade.findUnique({
      where: { id: req.params.id },
      include: { instrument: { select: { symbol: true, pricePrecision: true } } },
    });
    if (!trade) throw notFound('TRADE_NOT_FOUND');
    if (trade.userId !== req.user!.id && req.user!.role === 'USER') throw forbidden('FORBIDDEN');
    res.json({ trade: toTradeDTO(trade as never) });
  } catch (e) {
    next(e);
  }
});

/** Dev helper: settle a due trade immediately instead of waiting for the worker tick. */
tradesRouter.post('/:id/settle-now', async (req, res, next) => {
  try {
    if (isProd) throw forbidden('NOT_AVAILABLE', 'Not available in production');
    const trade = await prisma.trade.findUnique({ where: { id: req.params.id } });
    if (!trade || trade.userId !== req.user!.id) throw notFound('TRADE_NOT_FOUND');
    res.json(await settleTrade(trade.id));
  } catch (e) {
    next(e);
  }
});
