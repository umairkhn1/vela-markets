import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { createUser, makeInstrument, tick } from './helpers.js';
import { postEntry } from '../src/services/ledger.js';
import { placeTrade, settleTrade, tradeStats } from '../src/services/trading.js';

afterAll(async () => {
  await prisma.$disconnect();
});

async function setup(balanceMinor = 100000, payoutBps = 8000) {
  const { user, demoAccount } = await createUser();
  const instrument = await makeInstrument({ payoutBps });
  await prisma.$transaction((tx) =>
    postEntry(tx, { accountId: demoAccount.id, entryType: 'DEMO_TOPUP', direction: 'CREDIT', amountMinor: balanceMinor }),
  );
  // Entry tick 70s ago keeps it inside the 90s freshness window while expiry (60s) is already past.
  const entryTs = new Date(Date.now() - 70_000);
  await tick(instrument.id, 100, entryTs);
  return { user, accountId: demoAccount.id, instrument, entryTs };
}

const balanceOf = async (accountId: string) =>
  (await prisma.tradingAccount.findUniqueOrThrow({ where: { id: accountId } })).balanceMinor;

describe('trade placement', () => {
  it('debits the stake and freezes the published payout rate', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 10000, durationSeconds: 60 });
    expect(trade.status).toBe('OPEN');
    expect(trade.payoutBps).toBe(8000);
    expect(trade.potentialProfitMinor).toBe(8000);
    expect(trade.entryPrice).toBe(100);
    expect(await balanceOf(accountId)).toBe(90000);
    expect(trade.expiryTs).toBe(new Date(new Date(trade.entryTs).getTime() + 60000).toISOString());
  });

  it('rejects stakes outside the instrument limits and unknown durations', async () => {
    const { user, instrument } = await setup();
    await expect(
      placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 50, durationSeconds: 60 }),
    ).rejects.toMatchObject({ code: 'STAKE_TOO_LOW' });
    await expect(
      placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 1000, durationSeconds: 45 }),
    ).rejects.toMatchObject({ code: 'INVALID_DURATION' });
  });

  it('refuses to stake more than the balance', async () => {
    const { user, accountId, instrument } = await setup(5000);
    await expect(
      placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 9000, durationSeconds: 60 }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await balanceOf(accountId)).toBe(5000);
  });

  it('is idempotent for a repeated client request id', async () => {
    const { user, accountId, instrument } = await setup();
    const req = { instrumentId: instrument.id, mode: 'DEMO' as const, direction: 'UP' as const, stakeMinor: 1000, durationSeconds: 60, clientRequestId: `cid-${Date.now()}` };
    const first = await placeTrade(user.id, req);
    const second = await placeTrade(user.id, req);
    expect(second.idempotent).toBe(true);
    expect(second.trade.id).toBe(first.trade.id);
    expect(await balanceOf(accountId)).toBe(99000);
  });

  it('blocks real-money trading while the platform gate is closed', async () => {
    const { user, instrument } = await setup();
    await expect(
      placeTrade(user.id, { instrumentId: instrument.id, mode: 'REAL', direction: 'UP', stakeMinor: 1000, durationSeconds: 60 }),
    ).rejects.toMatchObject({ code: 'REAL_TRADING_DISABLED' });
  });

  it('blocks trades when market data is stale', async () => {
    const { user, instrument } = await setup();
    await prisma.marketTick.updateMany({ where: { instrumentId: instrument.id }, data: { ts: new Date(Date.now() - 10 * 60_000) } });
    await expect(
      placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 1000, durationSeconds: 60 }),
    ).rejects.toMatchObject({ code: 'STALE_MARKET_DATA' });
  });
});

describe('settlement', () => {
  it('pays stake plus profit when the market moved the right way', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 10000, durationSeconds: 60 });
    await tick(instrument.id, 101.5, new Date());

    const outcome = await settleTrade(trade.id);
    expect(outcome.status).toBe('WON');
    expect(outcome.exitPrice).toBe(101.5);
    expect(await balanceOf(accountId)).toBe(100000 - 10000 + 18000);

    const settled = await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } });
    expect(settled.pnlMinor).toBe(8000);
    expect(settled.payoutMinor).toBe(18000);
    expect(settled.settlementSource).toBe('kraken');
  });

  it('loses the stake when the market moved the other way', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'DOWN', stakeMinor: 10000, durationSeconds: 60 });
    await tick(instrument.id, 101.5, new Date());

    expect((await settleTrade(trade.id)).status).toBe('LOST');
    expect(await balanceOf(accountId)).toBe(90000);
    const settled = await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } });
    expect(settled.pnlMinor).toBe(-10000);
    expect(settled.payoutMinor).toBe(0);
  });

  it('voids and refunds on an exact tie', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 10000, durationSeconds: 60 });
    await tick(instrument.id, 100, new Date());

    expect((await settleTrade(trade.id)).status).toBe('VOID');
    expect(await balanceOf(accountId)).toBe(100000);
  });

  it('voids and refunds when no trustworthy price arrives in time', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 10000, durationSeconds: 60 });
    // simulate the trade being long overdue with no post-expiry tick recorded
    await prisma.trade.update({ where: { id: trade.id }, data: { expiryTs: new Date(Date.now() - 300_000) } });

    expect((await settleTrade(trade.id)).status).toBe('VOID');
    expect(await balanceOf(accountId)).toBe(100000);
    const settled = await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } });
    expect(settled.settlementSource).toBe('no_price');
  });

  it('never settles the same trade twice, even concurrently', async () => {
    const { user, accountId, instrument } = await setup(100000, 8000);
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 10000, durationSeconds: 60 });
    await tick(instrument.id, 102, new Date());

    const outcomes = await Promise.all([settleTrade(trade.id), settleTrade(trade.id), settleTrade(trade.id)]);
    const wins = outcomes.filter((o) => o.status === 'WON').length;
    expect(wins).toBe(1);
    expect(await balanceOf(accountId)).toBe(108000);
    expect(await prisma.ledgerEntry.count({ where: { refId: trade.id, entryType: 'TRADE_PAYOUT' } })).toBe(1);
  });

  it('does not settle a trade before expiry', async () => {
    const { user, instrument } = await setup();
    await prisma.marketTick.updateMany({ where: { instrumentId: instrument.id }, data: { ts: new Date() } });
    const { trade } = await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 1000, durationSeconds: 300 });
    expect((await settleTrade(trade.id)).status).toBe('NOT_DUE');
  });

  it('reports accurate statistics', async () => {
    const { user, accountId, instrument } = await setup(200000, 8000);
    const t1 = (await placeTrade(user.id, { instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 5000, durationSeconds: 60 })).trade;
    await tick(instrument.id, 105, new Date());
    await settleTrade(t1.id);
    const other = await makeInstrument();
    await tick(other.id, 100, new Date(Date.now() - 70_000));
    const t2 = (await placeTrade(user.id, { instrumentId: other.id, mode: 'DEMO', direction: 'UP', stakeMinor: 5000, durationSeconds: 60 })).trade;
    await tick(other.id, 90, new Date());
    await settleTrade(t2.id);

    const stats = await tradeStats(user.id, 'DEMO');
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(stats.netPnlMinor).toBe(4000 - 5000);
    expect(await balanceOf(accountId)).toBe(200000 + 4000 - 5000);
  });
});
