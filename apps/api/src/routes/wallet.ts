import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound, forbidden } from '../lib/errors.js';
import { isProd } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { rateLimit } from '../lib/rateLimit.js';
import { deposit, requestWithdrawal, walletSummary } from '../services/wallet.js';
import { listEntries, reconcileAccount } from '../services/ledger.js';
import { resetDemoAccount } from '../services/accounts.js';
import { getSetting } from '../services/settings.js';
import { cache } from '../lib/cache.js';
import { audit } from '../lib/audit.js';

export const walletRouter = Router();
walletRouter.use(requireAuth);

walletRouter.get('/', async (req, res, next) => {
  try {
    res.json(await walletSummary(req.user!.id));
  } catch (e) {
    next(e);
  }
});

walletRouter.post(
  '/deposits',
  rateLimit({ key: 'deposit', limit: 10, windowSeconds: 300 }),
  validate(
    z.object({
      amountMinor: z.number().int().positive().max(100_000_000),
      method: z.enum(['SANDBOX_CARD', 'SANDBOX_CRYPTO', 'MANUAL_REVIEW']).default('SANDBOX_CARD'),
      idempotencyKey: z.string().min(8).max(80).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const body = req.body as { amountMinor: number; method: string; idempotencyKey?: string };
      const intent = await deposit({ userId: req.user!.id, ...body });
      res.status(201).json(intent);
    } catch (e) {
      next(e);
    }
  },
);

walletRouter.get('/deposits/:id', async (req, res, next) => {
  try {
    const row = await prisma.deposit.findUnique({ where: { id: req.params.id } });
    if (!row || (row.userId !== req.user!.id && req.user!.role === 'USER')) throw notFound('DEPOSIT_NOT_FOUND');
    res.json({ deposit: row });
  } catch (e) {
    next(e);
  }
});

walletRouter.post(
  '/withdrawals',
  rateLimit({ key: 'withdrawal', limit: 5, windowSeconds: 3600 }),
  validate(
    z.object({
      amountMinor: z.number().int().positive().max(100_000_000),
      method: z.enum(['SANDBOX_BANK', 'SANDBOX_CRYPTO']).default('SANDBOX_BANK'),
      destination: z.string().min(6).max(120),
    }),
  ),
  async (req, res, next) => {
    try {
      const body = req.body as { amountMinor: number; method: string; destination: string };
      const withdrawal = await requestWithdrawal({ userId: req.user!.id, ...body });
      res.status(201).json({ withdrawal });
    } catch (e) {
      next(e);
    }
  },
);

walletRouter.get('/transactions', async (req, res, next) => {
  try {
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const account = await prisma.tradingAccount.findUnique({ where: { userId_mode: { userId: req.user!.id, mode } } });
    if (!account) throw notFound('ACCOUNT_NOT_FOUND');
    const take = Number(req.query.take ?? 50);
    const entries = await listEntries(account.id, take, req.query.cursor as string | undefined);
    res.json({
      account: { id: account.id, mode: account.mode, balanceMinor: account.balanceMinor, currency: account.currency },
      entries,
      nextCursor: entries.length ? entries[entries.length - 1].id : null,
    });
  } catch (e) {
    next(e);
  }
});

/** Integrity check: cached balance must equal the sum of ledger entries. */
walletRouter.get('/reconcile', async (req, res, next) => {
  try {
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const account = await prisma.tradingAccount.findUnique({ where: { userId_mode: { userId: req.user!.id, mode } } });
    if (!account) throw notFound('ACCOUNT_NOT_FOUND');
    res.json(await reconcileAccount(account.id));
  } catch (e) {
    next(e);
  }
});

walletRouter.post('/demo/reset', async (req, res, next) => {
  try {
    const limit = await getSetting<number>('demoResetPerDay');
    const used = await cache.incr(`demo-reset:${req.user!.id}`, 86_400);
    if (used > limit) throw forbidden('RESET_LIMIT', `You can reset the demo balance ${limit} times per day`);
    const result = await resetDemoAccount(req.user!.id);
    await audit({ actorId: req.user!.id, action: 'demo.reset', targetType: 'account', targetId: result.account.id });
    res.json({ ok: true, balanceMinor: result.account.balanceMinor, changed: result.changed });
  } catch (e) {
    next(e);
  }
});

walletRouter.get('/gates', async (_req, res) => {
  res.json({
    realTrading: process.env.REAL_TRADING_ENABLED === 'true',
    realDeposits: process.env.REAL_DEPOSITS_ENABLED === 'true',
    realWithdrawals: process.env.REAL_WITHDRAWALS_ENABLED === 'true',
    provider: process.env.PAYMENTS_PROVIDER ?? 'sandbox',
    sandbox: !isProd,
  });
});
