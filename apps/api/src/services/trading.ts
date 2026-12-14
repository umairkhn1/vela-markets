import { prisma } from '../db.js';
import { ApiError, badRequest, notFound } from '../lib/errors.js';
import { log } from '../lib/logger.js';
import { payoutFor } from '../lib/money.js';
import { notify } from '../lib/notify.js';
import { audit } from '../lib/audit.js';
import { postEntry } from './ledger.js';
import { assertAccountUsable, getAccount, REAL_MONEY_GATE } from './accounts.js';
import { assertRealMoneyEligible, checkRealMoneyEligibility } from './compliance.js';
import { getSetting } from './settings.js';
import { latestTick, firstTickAfter, STALE_TICK_MS } from './marketdata/index.js';
import type { Direction, Mode } from '../types.js';

/** Settlement grace window: how long after expiry we wait for a post-expiry tick. */
export const SETTLEMENT_GRACE_MS = 180_000;

export interface PlaceTradeInput {
  instrumentId: string;
  mode: Mode;
  direction: Direction;
  stakeMinor: number;
  durationSeconds: number;
  clientRequestId?: string;
}

export interface TradeDTO {
  id: string;
  mode: string;
  direction: string;
  symbol: string;
  stakeMinor: number;
  payoutBps: number;
  potentialProfitMinor: number;
  potentialReturnMinor: number;
  entryPrice: number;
  entryTs: string;
  expiryTs: string;
  durationSeconds: number;
  status: string;
  exitPrice: number | null;
  exitTs: string | null;
  payoutMinor: number | null;
  pnlMinor: number | null;
  pricePrecision: number;
  settlementSource: string | null;
  dataVerified: boolean;
}

const include = { instrument: { select: { symbol: true, pricePrecision: true } } } as const;

type TradeRow = {
  id: string; mode: string; direction: string; stakeMinor: number; payoutBps: number;
  entryPrice: number; entryTs: Date; expiryTs: Date; durationSeconds: number; status: string;
  exitPrice: number | null; exitTs: Date | null; payoutMinor: number | null; pnlMinor: number | null;
  settlementSource: string | null;
  instrument: { symbol: string; pricePrecision: number };
};

export function toTradeDTO(t: TradeRow): TradeDTO {
  const { profitMinor, totalMinor } = payoutFor(t.stakeMinor, t.payoutBps);
  return {
    id: t.id,
    mode: t.mode,
    direction: t.direction,
    symbol: t.instrument.symbol,
    stakeMinor: t.stakeMinor,
    payoutBps: t.payoutBps,
    potentialProfitMinor: profitMinor,
    potentialReturnMinor: totalMinor,
    entryPrice: t.entryPrice,
    entryTs: t.entryTs.toISOString(),
    expiryTs: t.expiryTs.toISOString(),
    durationSeconds: t.durationSeconds,
    status: t.status,
    exitPrice: t.exitPrice,
    exitTs: t.exitTs?.toISOString() ?? null,
    payoutMinor: t.payoutMinor,
    pnlMinor: t.pnlMinor,
    pricePrecision: t.instrument.pricePrecision,
    settlementSource: t.settlementSource,
    dataVerified: t.settlementSource !== null && t.settlementSource !== 'synthetic',
  };
}

/**
 * Open a fixed-time trade.
 *
 * Rules (identical for demo and real, only the funding differs):
 *  - entry price is the last stored tick for the instrument at request time
 *  - expiry = entry tick time + chosen duration
 *  - the stake is debited immediately and held for the life of the trade
 *  - payout rate is the instrument's published rate at open time and is frozen on the trade
 */
export async function placeTrade(userId: string, input: PlaceTradeInput) {
  if (!['UP', 'DOWN'].includes(input.direction)) throw badRequest('INVALID_DIRECTION');
  if (!Number.isInteger(input.stakeMinor) || input.stakeMinor <= 0) throw badRequest('INVALID_STAKE');

  if (input.clientRequestId) {
    const existing = await prisma.trade.findUnique({ where: { clientRequestId: input.clientRequestId }, include });
    if (existing) return { trade: toTradeDTO(existing as TradeRow), idempotent: true };
  }

  const instrument = await prisma.instrument.findUnique({ where: { id: input.instrumentId } });
  if (!instrument || !instrument.isActive) throw notFound('INSTRUMENT_NOT_FOUND');

  const allowedDurations = JSON.parse(instrument.durationsSeconds) as number[];
  if (!allowedDurations.includes(input.durationSeconds)) {
    throw badRequest('INVALID_DURATION', `Duration must be one of ${allowedDurations.join(', ')} seconds`);
  }
  if (input.stakeMinor < instrument.minStakeMinor) {
    throw badRequest('STAKE_TOO_LOW', `Minimum stake is ${(instrument.minStakeMinor / 100).toFixed(2)}`);
  }
  if (input.stakeMinor > instrument.maxStakeMinor) {
    throw badRequest('STAKE_TOO_HIGH', `Maximum stake is ${(instrument.maxStakeMinor / 100).toFixed(2)}`);
  }

  const account = await getAccount(userId, input.mode);
  assertAccountUsable(account);

  if (input.mode === 'DEMO' && !instrument.demoEnabled) throw badRequest('INSTRUMENT_DEMO_DISABLED');
  if (input.mode === 'REAL') {
    if (!REAL_MONEY_GATE.trading()) throw new ApiError(403, 'REAL_TRADING_DISABLED', 'Real-money trading is disabled on this deployment.');
    if (!instrument.realTradingEnabled) throw new ApiError(403, 'INSTRUMENT_REAL_DISABLED', 'This instrument is not enabled for real-money trading.');
    assertRealMoneyEligible(await checkRealMoneyEligibility(userId));
  }

  const maxOpen = await getSetting<number>('maxOpenTradesPerUser');
  const openCount = await prisma.trade.count({ where: { userId, status: 'OPEN' } });
  if (openCount >= maxOpen) throw new ApiError(429, 'TOO_MANY_OPEN_TRADES', `You already have ${maxOpen} open trades`);

  const tick = await latestTick(instrument.id);
  if (!tick) throw new ApiError(503, 'NO_MARKET_DATA', 'No price is available for this instrument yet');
  if (Date.now() - tick.ts.getTime() > STALE_TICK_MS) throw new ApiError(503, 'STALE_MARKET_DATA', 'Market data is stale, try again shortly');
  if (input.mode === 'REAL' && !tick.isVerified) {
    throw new ApiError(503, 'UNVERIFIED_PRICE', 'Real-money trades require a verified exchange price');
  }

  const entryTs = tick.ts;
  const expiryTs = new Date(entryTs.getTime() + input.durationSeconds * 1000);

  const result = await prisma.$transaction(async (tx) => {
    const trade = await tx.trade.create({
      data: {
        userId,
        accountId: account.id,
        instrumentId: instrument.id,
        mode: input.mode,
        direction: input.direction,
        stakeMinor: input.stakeMinor,
        payoutBps: instrument.payoutBps,
        entryPrice: tick.price,
        entryTs,
        expiryTs,
        durationSeconds: input.durationSeconds,
        clientRequestId: input.clientRequestId,
      },
      include,
    });

    await postEntry(tx, {
      accountId: account.id,
      entryType: 'TRADE_STAKE',
      direction: 'DEBIT',
      amountMinor: input.stakeMinor,
      refType: 'trade',
      refId: trade.id,
      idempotencyKey: `trade:stake:${trade.id}`,
      memo: `${input.direction} ${instrument.symbol} ${input.durationSeconds}s`,
    });

    return trade;
  });

  await audit({
    actorId: userId,
    action: 'trade.open',
    targetType: 'trade',
    targetId: result.id,
    meta: { mode: input.mode, symbol: instrument.symbol, stakeMinor: input.stakeMinor, entryPrice: tick.price, source: tick.source },
  });

  return { trade: toTradeDTO(result as TradeRow), idempotent: false };
}

export interface SettlementOutcome {
  tradeId: string;
  status: 'WON' | 'LOST' | 'VOID' | 'ALREADY_SETTLED' | 'NOT_DUE' | 'AWAITING_PRICE';
  entryPrice?: number;
  exitPrice?: number;
  payoutMinor?: number;
  pnlMinor?: number;
}

/**
 * Settle one trade from stored market data.
 *
 * The outcome is a pure function of (entry tick, first tick at/after expiry) — there is
 * no code path, admin endpoint or config value that can pick a winner for an individual
 * trade. A tie voids and refunds the stake.
 */
export async function settleTrade(tradeId: string): Promise<SettlementOutcome> {
  const pre = await prisma.trade.findUnique({ where: { id: tradeId } });
  if (!pre) throw notFound('TRADE_NOT_FOUND');
  if (pre.status !== 'OPEN') return { tradeId, status: 'ALREADY_SETTLED' };
  if (pre.expiryTs.getTime() > Date.now()) return { tradeId, status: 'NOT_DUE' };

  const exitTick = await firstTickAfter(pre.instrumentId, pre.expiryTs);
  const withinGrace = exitTick && exitTick.ts.getTime() <= pre.expiryTs.getTime() + SETTLEMENT_GRACE_MS;
  const usable = exitTick && withinGrace && (pre.mode === 'REAL' ? exitTick.isVerified : true);

  if (!usable) {
    if (Date.now() < pre.expiryTs.getTime() + SETTLEMENT_GRACE_MS) return { tradeId, status: 'AWAITING_PRICE' };
    // No trustworthy price arrived: void and return the stake. Never invent an outcome.
    const voided = await finalize(tradeId, { status: 'VOID', exitPrice: null, exitTs: null, payoutMinor: pre.stakeMinor, pnlMinor: 0, source: 'no_price' });
    return voided;
  }

  const entry = pre.entryPrice;
  const exit = exitTick!.price;
  const won = (pre.direction === 'UP' && exit > entry) || (pre.direction === 'DOWN' && exit < entry);
  const tie = exit === entry;

  if (tie) {
    const voided = await finalize(tradeId, { status: 'VOID', exitPrice: exit, exitTs: exitTick!.ts, payoutMinor: pre.stakeMinor, pnlMinor: 0, source: exitTick!.source });
    return voided;
  }

  if (won) {
    const { totalMinor, profitMinor } = payoutFor(pre.stakeMinor, pre.payoutBps);
    return finalize(tradeId, { status: 'WON', exitPrice: exit, exitTs: exitTick!.ts, payoutMinor: totalMinor, pnlMinor: profitMinor, source: exitTick!.source });
  }

  return finalize(tradeId, { status: 'LOST', exitPrice: exit, exitTs: exitTick!.ts, payoutMinor: 0, pnlMinor: -pre.stakeMinor, source: exitTick!.source });
}

async function finalize(
  tradeId: string,
  outcome: { status: 'WON' | 'LOST' | 'VOID'; exitPrice: number | null; exitTs: Date | null; payoutMinor: number; pnlMinor: number; source: string },
): Promise<SettlementOutcome> {
  const result = await prisma.$transaction(async (tx) => {
    // Claim the trade: only the first settlement attempt can move it out of OPEN.
    const claimed = await tx.trade.updateMany({
      where: { id: tradeId, status: 'OPEN' },
      data: { status: 'SETTLING' },
    });
    if (claimed.count === 0) return { skipped: true as const };

    const trade = await tx.trade.findUniqueOrThrow({ where: { id: tradeId } });

    if (outcome.status === 'WON') {
      await postEntry(tx, {
        accountId: trade.accountId,
        entryType: 'TRADE_PAYOUT',
        direction: 'CREDIT',
        amountMinor: outcome.payoutMinor,
        refType: 'trade',
        refId: trade.id,
        idempotencyKey: `trade:payout:${trade.id}`,
        memo: `Settled WON @ ${outcome.exitPrice}`,
      });
    } else if (outcome.status === 'VOID') {
      await postEntry(tx, {
        accountId: trade.accountId,
        entryType: 'TRADE_REFUND',
        direction: 'CREDIT',
        amountMinor: trade.stakeMinor,
        refType: 'trade',
        refId: trade.id,
        idempotencyKey: `trade:refund:${trade.id}`,
        memo: `Settled VOID (${outcome.source})`,
      });
    }

    const updated = await tx.trade.update({
      where: { id: tradeId },
      data: {
        status: outcome.status,
        exitPrice: outcome.exitPrice,
        exitTs: outcome.exitTs,
        payoutMinor: outcome.payoutMinor,
        pnlMinor: outcome.pnlMinor,
        settlementSource: outcome.source,
      },
      include,
    });

    await notify(
      trade.userId,
      'TRADE',
      outcome.status === 'WON' ? `Won ${trade.direction} ${updated.instrument.symbol}` : outcome.status === 'LOST' ? `Lost ${trade.direction} ${updated.instrument.symbol}` : `Trade voided ${updated.instrument.symbol}`,
      outcome.status === 'WON'
        ? `Payout ${(outcome.payoutMinor / 100).toFixed(2)} credited.`
        : outcome.status === 'LOST'
          ? `Stake of ${(trade.stakeMinor / 100).toFixed(2)} closed out.`
          : `Stake of ${(trade.stakeMinor / 100).toFixed(2)} returned in full.`,
      tx,
    );

    return { skipped: false as const, trade: updated };
  });

  if (result.skipped) return { tradeId, status: 'ALREADY_SETTLED' };

  return {
    tradeId,
    status: outcome.status,
    entryPrice: result.trade.entryPrice,
    exitPrice: outcome.exitPrice ?? undefined,
    payoutMinor: outcome.payoutMinor,
    pnlMinor: outcome.pnlMinor,
  };
}

/** Worker entry point: settle everything that is due. */
export async function settleDueTrades(limit = 100): Promise<{ settled: number; awaitingPrice: number; failed: number }> {
  const due = await prisma.trade.findMany({
    where: { status: 'OPEN', expiryTs: { lte: new Date() } },
    orderBy: { expiryTs: 'asc' },
    take: limit,
    select: { id: true },
  });

  let settled = 0;
  let awaitingPrice = 0;
  let failed = 0;
  for (const trade of due) {
    try {
      const outcome = await settleTrade(trade.id);
      if (outcome.status === 'WON' || outcome.status === 'LOST' || outcome.status === 'VOID') settled++;
      else if (outcome.status === 'AWAITING_PRICE') awaitingPrice++;
    } catch (e) {
      failed++;
      log.error('settlement.failed', { tradeId: trade.id, err: String(e) });
    }
  }
  return { settled, awaitingPrice, failed };
}

export async function listTrades(userId: string, opts: { mode?: Mode; status?: string; take?: number; skip?: number } = {}) {
  const rows = await prisma.trade.findMany({
    where: { userId, ...(opts.mode ? { mode: opts.mode } : {}), ...(opts.status ? { status: opts.status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: Math.min(opts.take ?? 25, 100),
    skip: opts.skip ?? 0,
    include,
  });
  return rows.map((r) => toTradeDTO(r as TradeRow));
}

export async function tradeStats(userId: string, mode: Mode) {
  const [agg, wins, losses, voids, open] = await Promise.all([
    prisma.trade.aggregate({ where: { userId, mode, status: { in: ['WON', 'LOST', 'VOID'] } }, _sum: { pnlMinor: true, stakeMinor: true }, _count: true }),
    prisma.trade.count({ where: { userId, mode, status: 'WON' } }),
    prisma.trade.count({ where: { userId, mode, status: 'LOST' } }),
    prisma.trade.count({ where: { userId, mode, status: 'VOID' } }),
    prisma.trade.count({ where: { userId, mode, status: 'OPEN' } }),
  ]);
  const settledCount = wins + losses;
  return {
    settledTrades: agg._count,
    wins,
    losses,
    voids,
    openTrades: open,
    netPnlMinor: agg._sum.pnlMinor ?? 0,
    stakedMinor: agg._sum.stakeMinor ?? 0,
    winRate: settledCount ? Number(((wins / settledCount) * 100).toFixed(1)) : 0,
  };
}

/**
 * Serverless hosts have no background worker, so a user's due trades are settled
 * lazily the moment they read their book. Same code path, same rules, same ledger.
 */
export async function settleExpiredForUser(userId: string, limit = 25) {
  const due = await prisma.trade.findMany({
    where: { userId, status: 'OPEN', expiryTs: { lte: new Date() } },
    orderBy: { expiryTs: 'asc' },
    take: limit,
    select: { id: true },
  });
  let settled = 0;
  for (const t of due) {
    try {
      const res = await settleTrade(t.id);
      if (res) settled += 1;
    } catch {
      // a trade that cannot settle yet stays open and is retried on the next read
    }
  }
  return { settled, checked: due.length };
}
