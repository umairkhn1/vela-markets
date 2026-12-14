import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ensureAccounts } from '../services/accounts.js';
import { tradeStats, listTrades } from '../services/trading.js';
import { checkRealMoneyEligibility } from '../services/compliance.js';
import { audit } from '../lib/audit.js';

export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.patch(
  '/profile',
  validate(
    z.object({
      firstName: z.string().max(60).optional(),
      lastName: z.string().max(60).optional(),
      country: z.string().length(2).toUpperCase().optional(),
      phone: z.string().max(30).optional(),
      addressLine1: z.string().max(160).optional(),
      city: z.string().max(80).optional(),
      postalCode: z.string().max(20).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const data = req.body as Record<string, string | undefined>;
      const profile = await prisma.profile.upsert({
        where: { userId: req.user!.id },
        create: { userId: req.user!.id, ...data },
        update: data,
      });
      await audit({ actorId: req.user!.id, action: 'profile.updated', targetType: 'profile', targetId: profile.id, ip: req.ip });
      res.json({ profile });
    } catch (e) {
      next(e);
    }
  },
);

/** Single dashboard payload: balances, stats, recent trades, notifications. */
accountRouter.get('/overview', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    await ensureAccounts(userId);
    const [accounts, demoStats, realStats, recentTrades, notifications, eligibility, openTrades] = await Promise.all([
      prisma.tradingAccount.findMany({ where: { userId } }),
      tradeStats(userId, 'DEMO'),
      tradeStats(userId, 'REAL'),
      listTrades(userId, { take: 8 }),
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      checkRealMoneyEligibility(userId),
      prisma.trade.findMany({
        where: { userId, status: 'OPEN' },
        orderBy: { expiryTs: 'asc' },
        take: 20,
        include: { instrument: { select: { symbol: true, pricePrecision: true } } },
      }),
    ]);

    res.json({
      accounts: accounts.map((a) => ({ id: a.id, mode: a.mode, currency: a.currency, balanceMinor: a.balanceMinor, locked: a.locked })),
      stats: { demo: demoStats, real: realStats },
      recentTrades,
      openTrades: openTrades.map((t) => ({
        id: t.id, symbol: t.instrument.symbol, direction: t.direction, stakeMinor: t.stakeMinor,
        entryPrice: t.entryPrice, expiryTs: t.expiryTs, mode: t.mode, payoutBps: t.payoutBps,
        pricePrecision: t.instrument.pricePrecision,
      })),
      notifications,
      unreadNotifications: notifications.filter((n) => !n.readAt).length,
      eligibility,
      gates: {
        realTrading: process.env.REAL_TRADING_ENABLED === 'true',
        realDeposits: process.env.REAL_DEPOSITS_ENABLED === 'true',
        realWithdrawals: process.env.REAL_WITHDRAWALS_ENABLED === 'true',
      },
    });
  } catch (e) {
    next(e);
  }
});

accountRouter.get('/notifications', async (req, res, next) => {
  try {
    const rows = await prisma.notification.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    res.json({ notifications: rows, unread: rows.filter((n) => !n.readAt).length });
  } catch (e) {
    next(e);
  }
});

accountRouter.post('/notifications/:id/read', async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data: { readAt: new Date() },
    });
    if (!result.count) throw notFound('NOTIFICATION_NOT_FOUND');
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

accountRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
