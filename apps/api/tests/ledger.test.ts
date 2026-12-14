import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { createUser } from './helpers.js';
import { deriveBalanceMinor, postEntry, reconcileAccount } from '../src/services/ledger.js';

afterAll(async () => {
  await prisma.$disconnect();
});

async function funded(amountMinor: number) {
  const { user, demoAccount } = await createUser();
  await prisma.$transaction((tx) =>
    postEntry(tx, { accountId: demoAccount.id, entryType: 'DEMO_TOPUP', direction: 'CREDIT', amountMinor }),
  );
  return { user, accountId: demoAccount.id };
}

describe('ledger integrity', () => {
  it('keeps the cached balance equal to the derived balance', async () => {
    const { accountId } = await funded(25000);
    await prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'TRADE_STAKE', direction: 'DEBIT', amountMinor: 5000 }));
    const check = await reconcileAccount(accountId);
    expect(check.ok).toBe(true);
    expect(check.cachedMinor).toBe(20000);
    expect(await deriveBalanceMinor(accountId)).toBe(20000);
  });

  it('refuses to overdraw', async () => {
    const { accountId } = await funded(1000);
    await expect(
      prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'TRADE_STAKE', direction: 'DEBIT', amountMinor: 1001 })),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect((await prisma.tradingAccount.findUniqueOrThrow({ where: { id: accountId } })).balanceMinor).toBe(1000);
  });

  it('is idempotent on the same key', async () => {
    const { accountId } = await funded(10000);
    const key = `test:${accountId}`;
    await prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'DEPOSIT', direction: 'CREDIT', amountMinor: 5000, idempotencyKey: key }));
    const second = await prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'DEPOSIT', direction: 'CREDIT', amountMinor: 5000, idempotencyKey: key }));
    expect(second.duplicate).toBe(true);
    expect((await prisma.tradingAccount.findUniqueOrThrow({ where: { id: accountId } })).balanceMinor).toBe(15000);
    expect(await prisma.ledgerEntry.count({ where: { idempotencyKey: key } })).toBe(1);
  });

  it('cannot be overdrawn by concurrent debits', async () => {
    const { accountId } = await funded(100000);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        prisma.$transaction((tx) =>
          postEntry(tx, { accountId, entryType: 'TRADE_STAKE', direction: 'DEBIT', amountMinor: 60000, idempotencyKey: `race:${accountId}:${i}` }),
        ),
      ),
    );
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    expect(succeeded).toBe(1);
    const account = await prisma.tradingAccount.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(40000);
    expect(account.balanceMinor).toBeGreaterThanOrEqual(0);
    expect(await deriveBalanceMinor(accountId)).toBe(40000);
  });

  it('rejects non-integer or non-positive amounts', async () => {
    const { accountId } = await funded(1000);
    await expect(
      prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'ADJUSTMENT', direction: 'CREDIT', amountMinor: 10.5 })),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    await expect(
      prisma.$transaction((tx) => postEntry(tx, { accountId, entryType: 'ADJUSTMENT', direction: 'CREDIT', amountMinor: 0 })),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
  });
});
