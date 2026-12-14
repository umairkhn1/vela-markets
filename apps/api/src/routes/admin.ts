import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { notFound, badRequest, forbidden } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { audit } from '../lib/audit.js';
import { allSettings, setSetting } from '../services/settings.js';
import { reviewWithdrawal } from '../services/wallet.js';
import { settleDueTrades } from '../services/trading.js';
import { reconcileAccount } from '../services/ledger.js';
import { refreshTicks, getSnapshot, STALE_TICK_MS } from '../services/marketdata/index.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);
adminRouter.use(requireRole('ADMIN', 'COMPLIANCE', 'SUPPORT'));

const adminOnly = requireRole('ADMIN');
const adminOrCompliance = requireRole('ADMIN', 'COMPLIANCE');

adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 24 * 3600_000);
    const [
      users, verifiedUsers, kycPending, depositsPending, withdrawalsPending,
      realDeposited, realWithdrawn, trades24h, openTrades, volume24h, lastTick, settings,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { emailVerifiedAt: { not: null } } }),
      prisma.kycRecord.count({ where: { status: 'PENDING' } }),
      prisma.deposit.count({ where: { status: 'PENDING' } }),
      prisma.withdrawal.count({ where: { status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
      prisma.deposit.aggregate({ where: { status: 'CONFIRMED' }, _sum: { amountMinor: true } }),
      prisma.withdrawal.aggregate({ where: { status: 'PAID' }, _sum: { amountMinor: true } }),
      prisma.trade.count({ where: { createdAt: { gte: since } } }),
      prisma.trade.count({ where: { status: 'OPEN' } }),
      prisma.trade.aggregate({ where: { createdAt: { gte: since } }, _sum: { stakeMinor: true } }),
      prisma.marketTick.findFirst({ orderBy: { ts: 'desc' } }),
      allSettings(),
    ]);

    const accounts = await prisma.tradingAccount.findMany({ select: { mode: true, balanceMinor: true } });
    const demoBalance = accounts.filter((a) => a.mode === 'DEMO').reduce((s, a) => s + a.balanceMinor, 0);
    const realBalance = accounts.filter((a) => a.mode === 'REAL').reduce((s, a) => s + a.balanceMinor, 0);

    res.json({
      users: { total: users, emailVerified: verifiedUsers },
      queues: { kycPending, depositsPending, withdrawalsPending },
      money: {
        totalDepositsMinor: realDeposited._sum.amountMinor ?? 0,
        totalWithdrawalsMinor: realWithdrawn._sum.amountMinor ?? 0,
        realBalancesMinor: realBalance,
        demoBalancesMinor: demoBalance,
        platformLiabilityMinor: realBalance,
      },
      trading: { trades24h, openTrades, volume24hMinor: volume24h._sum.stakeMinor ?? 0 },
      system: {
        lastTickAt: lastTick?.ts ?? null,
        lastTickSource: lastTick?.source ?? null,
        marketDataStale: !lastTick || Date.now() - lastTick.ts.getTime() > STALE_TICK_MS,
        gates: {
          realTrading: process.env.REAL_TRADING_ENABLED === 'true',
          realDeposits: process.env.REAL_DEPOSITS_ENABLED === 'true',
          realWithdrawals: process.env.REAL_WITHDRAWALS_ENABLED === 'true',
        },
      },
      settings,
    });
  } catch (e) {
    next(e);
  }
});

// ---- Users ----

adminRouter.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const users = await prisma.user.findMany({
      where: q ? { OR: [{ email: { contains: q } }, { profile: { firstName: { contains: q } } }] } : {},
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        profile: true,
        accounts: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { trades: true } },
      },
    });
    res.json({
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        status: u.status,
        emailVerified: Boolean(u.emailVerifiedAt),
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        name: [u.profile?.firstName, u.profile?.lastName].filter(Boolean).join(' ') || null,
        country: u.profile?.country ?? null,
        accounts: u.accounts.map((a) => ({ mode: a.mode, balanceMinor: a.balanceMinor, locked: a.locked })),
        kycStatus: u.kycRecords[0]?.status ?? 'NOT_STARTED',
        tradeCount: u._count.trades,
      })),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.post(
  '/users/:id/status',
  adminOnly,
  validate(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'CLOSED']), reason: z.string().max(300).optional() })),
  async (req, res, next) => {
    try {
      const { status, reason } = req.body as { status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; reason?: string };
      const user = await prisma.user.findUnique({ where: { id: req.params.id } });
      if (!user) throw notFound('USER_NOT_FOUND');
      if (user.id === req.user!.id) throw badRequest('SELF_TARGET', 'You cannot change your own status');
      await prisma.user.update({ where: { id: user.id }, data: { status } });
      if (status !== 'ACTIVE') {
        await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: 'admin.user_status_changed', targetType: 'user', targetId: user.id, meta: { status, reason }, ip: req.ip });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);

adminRouter.post(
  '/users/:id/role',
  adminOnly,
  validate(z.object({ role: z.enum(['USER', 'SUPPORT', 'COMPLIANCE', 'ADMIN']) })),
  async (req, res, next) => {
    try {
      const { role } = req.body as { role: 'USER' | 'SUPPORT' | 'COMPLIANCE' | 'ADMIN' };
      const user = await prisma.user.findUnique({ where: { id: req.params.id } });
      if (!user) throw notFound('USER_NOT_FOUND');
      if (user.id === req.user!.id) throw badRequest('SELF_TARGET', 'You cannot change your own role');
      await prisma.user.update({ where: { id: user.id }, data: { role } });
      await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: 'admin.role_changed', targetType: 'user', targetId: user.id, meta: { role }, ip: req.ip });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);

// ---- KYC queue ----

adminRouter.get('/kyc', adminOrCompliance, async (req, res, next) => {
  try {
    const status = String(req.query.status ?? 'PENDING');
    const records = await prisma.kycRecord.findMany({
      where: status === 'ALL' ? {} : { status },
      orderBy: { submittedAt: 'desc' },
      take: 100,
      include: { user: { select: { email: true, createdAt: true } } },
    });
    res.json({
      records: records.map((r) => ({
        id: r.id,
        userId: r.userId,
        email: r.user.email,
        status: r.status,
        legalName: r.legalName,
        country: r.country,
        documentType: r.documentType,
        dateOfBirth: r.dateOfBirth,
        ageVerified: r.ageVerified,
        jurisdictionOk: r.jurisdictionOk,
        sanctionsResult: r.sanctionsResult,
        submittedAt: r.submittedAt,
        reviewedAt: r.reviewedAt,
        rejectionReason: r.rejectionReason,
        hasFront: Boolean(r.documentFrontPath),
        hasBack: Boolean(r.documentBackPath),
        hasSelfie: Boolean(r.selfiePath),
      })),
    });
  } catch (e) {
    next(e);
  }
});

// ---- Money queues ----

adminRouter.get('/deposits', adminOrCompliance, async (req, res, next) => {
  try {
    const status = String(req.query.status ?? 'ALL');
    const deposits = await prisma.deposit.findMany({
      where: status === 'ALL' ? {} : { status },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    res.json({ deposits: deposits.map((d) => ({ ...d, email: d.user.email, user: undefined })) });
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/withdrawals', adminOrCompliance, async (req, res, next) => {
  try {
    const status = String(req.query.status ?? 'ALL');
    const withdrawals = await prisma.withdrawal.findMany({
      where: status === 'ALL' ? {} : { status },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    res.json({ withdrawals: withdrawals.map((w) => ({ ...w, email: w.user.email, user: undefined })) });
  } catch (e) {
    next(e);
  }
});

adminRouter.post(
  '/withdrawals/:id/review',
  adminOnly,
  validate(z.object({ decision: z.enum(['APPROVE', 'REJECT', 'MARK_PAID']), note: z.string().max(300).optional() })),
  async (req, res, next) => {
    try {
      const { decision, note } = req.body as { decision: 'APPROVE' | 'REJECT' | 'MARK_PAID'; note?: string };
      const result = await reviewWithdrawal({
        withdrawalId: req.params.id,
        adminId: req.user!.id,
        adminRole: req.user!.role,
        decision,
        note,
      });
      res.json({ ok: true, withdrawal: result });
    } catch (e) {
      next(e);
    }
  },
);

// ---- Instruments & configuration ----

adminRouter.get('/instruments', async (_req, res, next) => {
  try {
    res.json({ instruments: await getSnapshot() });
  } catch (e) {
    next(e);
  }
});

adminRouter.patch(
  '/instruments/:id',
  adminOnly,
  validate(
    z.object({
      payoutBps: z.number().int().min(1000).max(9500).optional(),
      minStakeMinor: z.number().int().positive().optional(),
      maxStakeMinor: z.number().int().positive().optional(),
      durationsSeconds: z.array(z.number().int().min(15).max(86_400)).min(1).max(8).optional(),
      demoEnabled: z.boolean().optional(),
      realTradingEnabled: z.boolean().optional(),
      isActive: z.boolean().optional(),
      pricePrecision: z.number().int().min(0).max(8).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const before = await prisma.instrument.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound('INSTRUMENT_NOT_FOUND');
      if (body.realTradingEnabled === true && process.env.REAL_TRADING_ENABLED !== 'true') {
        throw forbidden('GATE_CLOSED', 'Enable REAL_TRADING_ENABLED first: instruments cannot be opened for real money while the platform gate is closed');
      }
      if (body.minStakeMinor && body.maxStakeMinor && Number(body.minStakeMinor) > Number(body.maxStakeMinor)) {
        throw badRequest('INVALID_RANGE', 'Minimum stake cannot exceed maximum stake');
      }
      const updated = await prisma.instrument.update({
        where: { id: before.id },
        data: {
          ...body,
          ...(body.durationsSeconds ? { durationsSeconds: JSON.stringify(body.durationsSeconds) } : {}),
        } as never,
      });
      await audit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'admin.instrument_updated',
        targetType: 'instrument',
        targetId: before.id,
        meta: { before: { payoutBps: before.payoutBps, minStakeMinor: before.minStakeMinor, maxStakeMinor: before.maxStakeMinor }, after: body },
        ip: req.ip,
      });
      res.json({ ok: true, instrument: updated });
    } catch (e) {
      next(e);
    }
  },
);

adminRouter.get('/settings', adminOnly, async (_req, res, next) => {
  try {
    res.json({ settings: await allSettings() });
  } catch (e) {
    next(e);
  }
});

adminRouter.put(
  '/settings',
  adminOnly,
  validate(z.object({ key: z.string().min(2).max(60), value: z.unknown() })),
  async (req, res, next) => {
    try {
      const { key, value } = req.body as { key: string; value: unknown };
      const allowed = ['demoStartingBalanceMinor', 'demoResetPerDay', 'defaultPayoutBps', 'minWithdrawalMinor', 'maxOpenTradesPerUser', 'maintenanceMode'];
      if (!allowed.includes(key)) throw badRequest('SETTING_NOT_ALLOWED', `${key} is not an editable setting`);
      await setSetting(key, value, req.user!.id);
      await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: 'admin.setting_updated', targetType: 'setting', targetId: key, meta: { value }, ip: req.ip });
      res.json({ ok: true, settings: await allSettings() });
    } catch (e) {
      next(e);
    }
  },
);

// ---- Monitoring ----

adminRouter.get('/trades', async (req, res, next) => {
  try {
    const status = String(req.query.status ?? 'ALL');
    const mode = String(req.query.mode ?? 'ALL');
    const trades = await prisma.trade.findMany({
      where: { ...(status === 'ALL' ? {} : { status }), ...(mode === 'ALL' ? {} : { mode }) },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { instrument: { select: { symbol: true } }, user: { select: { email: true } } },
    });
    res.json({
      trades: trades.map((t) => ({
        id: t.id, email: t.user.email, symbol: t.instrument.symbol, mode: t.mode, direction: t.direction,
        stakeMinor: t.stakeMinor, entryPrice: t.entryPrice, exitPrice: t.exitPrice, status: t.status,
        pnlMinor: t.pnlMinor, createdAt: t.createdAt, expiryTs: t.expiryTs, settlementSource: t.settlementSource,
      })),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/ledger/:accountId', adminOrCompliance, async (req, res, next) => {
  try {
    const entries = await prisma.ledgerEntry.findMany({
      where: { accountId: req.params.accountId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ entries, reconciliation: await reconcileAccount(req.params.accountId) });
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/audit', adminOnly, async (req, res, next) => {
  try {
    const action = String(req.query.action ?? '');
    const logs = await prisma.auditLog.findMany({
      where: action ? { action: { contains: action } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { actor: { select: { email: true } } },
    });
    res.json({ logs: logs.map((l) => ({ ...l, actorEmail: l.actor?.email ?? null, actor: undefined })) });
  } catch (e) {
    next(e);
  }
});

adminRouter.get('/reports/financial', adminOnly, async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 30 * 86400_000);
    const [deposits, withdrawals, payouts, stakes] = await Promise.all([
      prisma.deposit.findMany({ where: { status: 'CONFIRMED', createdAt: { gte: since } }, select: { amountMinor: true, createdAt: true } }),
      prisma.withdrawal.findMany({ where: { status: 'PAID', createdAt: { gte: since } }, select: { amountMinor: true, createdAt: true } }),
      prisma.ledgerEntry.findMany({ where: { entryType: 'TRADE_PAYOUT', createdAt: { gte: since } }, select: { amountMinor: true, createdAt: true, accountId: true } }),
      prisma.ledgerEntry.findMany({ where: { entryType: 'TRADE_STAKE', createdAt: { gte: since } }, select: { amountMinor: true, createdAt: true, accountId: true } }),
    ]);
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const buckets = new Map<string, { date: string; deposits: number; withdrawals: number; stakes: number; payouts: number }>();
    const add = (date: string, key: 'deposits' | 'withdrawals' | 'stakes' | 'payouts', amt: number) => {
      const row = buckets.get(date) ?? { date, deposits: 0, withdrawals: 0, stakes: 0, payouts: 0 };
      row[key] += amt;
      buckets.set(date, row);
    };
    for (const d of deposits) add(day(d.createdAt), 'deposits', d.amountMinor);
    for (const w of withdrawals) add(day(w.createdAt), 'withdrawals', w.amountMinor);
    for (const p of payouts) add(day(p.createdAt), 'payouts', p.amountMinor);
    for (const s of stakes) add(day(s.createdAt), 'stakes', s.amountMinor);
    res.json({ daily: [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date)) });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/maintenance/settle', adminOnly, async (_req, res, next) => {
  try {
    res.json(await settleDueTrades(500));
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/maintenance/refresh-prices', adminOnly, async (_req, res, next) => {
  try {
    res.json(await refreshTicks());
  } catch (e) {
    next(e);
  }
});
