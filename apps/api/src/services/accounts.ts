import { prisma, type Tx } from '../db.js';
import { ApiError, notFound } from '../lib/errors.js';
import { postEntry } from './ledger.js';
import { getSetting } from './settings.js';
import type { Mode } from '../types.js';

export const REAL_MONEY_GATE = {
  trading: () => process.env.REAL_TRADING_ENABLED === 'true',
  deposits: () => process.env.REAL_DEPOSITS_ENABLED === 'true',
  withdrawals: () => process.env.REAL_WITHDRAWALS_ENABLED === 'true',
};

/** Every user gets one DEMO and one REAL account. REAL starts at zero and locked. */
export async function ensureAccounts(userId: string) {
  const existing = await prisma.tradingAccount.findMany({ where: { userId } });
  if (existing.length === 2) return existing;

  const startingBalance = await getSetting<number>('demoStartingBalanceMinor');

  await prisma.$transaction(async (tx) => {
    const demo = await tx.tradingAccount.upsert({
      where: { userId_mode: { userId, mode: 'DEMO' } },
      create: { userId, mode: 'DEMO', balanceMinor: 0 },
      update: {},
    });
    await tx.tradingAccount.upsert({
      where: { userId_mode: { userId, mode: 'REAL' } },
      create: { userId, mode: 'REAL', balanceMinor: 0, locked: true },
      update: {},
    });
    if (demo.balanceMinor === 0) {
      await postEntry(tx, {
        accountId: demo.id,
        entryType: 'DEMO_TOPUP',
        direction: 'CREDIT',
        amountMinor: startingBalance,
        refType: 'demo_topup',
        idempotencyKey: `demo:topup:${demo.id}:initial`,
        memo: 'Initial virtual balance',
      });
    }
  });

  return prisma.tradingAccount.findMany({ where: { userId } });
}

export async function getAccount(userId: string, mode: Mode) {
  const account = await prisma.tradingAccount.findUnique({ where: { userId_mode: { userId, mode } } });
  if (!account) throw notFound('ACCOUNT_NOT_FOUND');
  return account;
}

/** Demo balance reset — rate limited by the caller. Never touches REAL balances. */
export async function resetDemoAccount(userId: string) {
  const account = await getAccount(userId, 'DEMO');
  const target = await getSetting<number>('demoStartingBalanceMinor');
  const delta = target - account.balanceMinor;
  if (delta === 0) return { account, changed: false };
  await prisma.$transaction(async (tx) => {
    await postEntry(tx, {
      accountId: account.id,
      entryType: 'DEMO_TOPUP',
      direction: delta > 0 ? 'CREDIT' : 'DEBIT',
      amountMinor: Math.abs(delta),
      refType: 'demo_reset',
      memo: 'Virtual balance reset to configured starting balance',
    });
  });
  return { account: await getAccount(userId, 'DEMO'), changed: true };
}

/** Unlocks the REAL account only when KYC + compliance + feature flags all pass. */
export async function syncRealAccountLock(userId: string, tx?: Tx) {
  const db = tx ?? prisma;
  const kyc = await db.kycRecord.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
  const unlocked = Boolean(kyc && kyc.status === 'APPROVED' && kyc.ageVerified && kyc.jurisdictionOk && kyc.sanctionsResult === 'CLEAR');
  await db.tradingAccount.updateMany({ where: { userId, mode: 'REAL' }, data: { locked: !unlocked } });
  return unlocked;
}

export function assertAccountUsable(account: { mode: string; locked: boolean }) {
  if (account.mode === 'REAL') {
    if (!REAL_MONEY_GATE.trading()) {
      throw new ApiError(403, 'REAL_TRADING_DISABLED', 'Real-money trading is disabled on this deployment (licensing not in place).');
    }
    if (account.locked) {
      throw new ApiError(403, 'REAL_ACCOUNT_LOCKED', 'Complete identity verification to unlock real-money trading.');
    }
  }
}
