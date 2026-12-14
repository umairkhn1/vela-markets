import { prisma } from '../db.js';
import { ApiError, badRequest, notFound } from '../lib/errors.js';
import { postEntry } from './ledger.js';
import { notify } from '../lib/notify.js';
import { audit } from '../lib/audit.js';
import { getAccount, REAL_MONEY_GATE } from './accounts.js';
import { checkRealMoneyEligibility, assertRealMoneyEligible } from './compliance.js';
import { getSetting } from './settings.js';
import { createSandboxDeposit } from './payments/sandbox.js';

const MASK = (dest: string) => (dest.length <= 6 ? '••••' : `${dest.slice(0, 3)}••••${dest.slice(-3)}`);

export async function deposit(params: {
  userId: string;
  amountMinor: number;
  method: string;
  idempotencyKey?: string;
}) {
  if (!REAL_MONEY_GATE.deposits()) {
    throw new ApiError(403, 'DEPOSITS_DISABLED', 'Real-money deposits are disabled on this deployment (payment-provider authorization pending).');
  }
  assertRealMoneyEligible(await checkRealMoneyEligibility(params.userId));
  const account = await getAccount(params.userId, 'REAL');
  return createSandboxDeposit({ ...params, accountId: account.id });
}

export async function requestWithdrawal(params: {
  userId: string;
  amountMinor: number;
  method: string;
  destination: string;
}) {
  if (!REAL_MONEY_GATE.withdrawals()) {
    throw new ApiError(403, 'WITHDRAWALS_DISABLED', 'Real-money withdrawals are disabled on this deployment.');
  }
  assertRealMoneyEligible(await checkRealMoneyEligibility(params.userId));

  const min = await getSetting<number>('minWithdrawalMinor');
  if (!Number.isInteger(params.amountMinor) || params.amountMinor < min) {
    throw badRequest('AMOUNT_TOO_LOW', `Minimum withdrawal is ${(min / 100).toFixed(2)}`);
  }
  if (!params.destination || params.destination.length < 6) throw badRequest('INVALID_DESTINATION', 'Enter a valid payout destination');

  const account = await getAccount(params.userId, 'REAL');
  if (account.locked) throw new ApiError(403, 'REAL_ACCOUNT_LOCKED', 'Complete verification first');

  const result = await prisma.$transaction(async (tx) => {
    const withdrawal = await tx.withdrawal.create({
      data: {
        userId: params.userId,
        accountId: account.id,
        amountMinor: params.amountMinor,
        method: params.method,
        destination: MASK(params.destination),
        status: 'REQUESTED',
      },
    });
    // Funds are held immediately so the same balance cannot be withdrawn twice.
    await postEntry(tx, {
      accountId: account.id,
      entryType: 'WITHDRAWAL',
      direction: 'DEBIT',
      amountMinor: params.amountMinor,
      refType: 'withdrawal',
      refId: withdrawal.id,
      idempotencyKey: `withdrawal:${withdrawal.id}`,
      memo: `Withdrawal request ${withdrawal.id}`,
    });
    return withdrawal;
  });

  await audit({ actorId: params.userId, action: 'withdrawal.requested', targetType: 'withdrawal', targetId: result.id, meta: { amountMinor: params.amountMinor } });
  return result;
}

export async function reviewWithdrawal(params: {
  withdrawalId: string;
  adminId: string;
  adminRole: string;
  decision: 'APPROVE' | 'REJECT' | 'MARK_PAID';
  note?: string;
}) {
  const w = await prisma.withdrawal.findUnique({ where: { id: params.withdrawalId } });
  if (!w) throw notFound('WITHDRAWAL_NOT_FOUND');

  if (params.decision === 'REJECT') {
    if (w.status === 'PAID') throw new ApiError(409, 'ALREADY_PAID', 'Paid withdrawals cannot be rejected');
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.withdrawal.updateMany({ where: { id: w.id, status: { in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED'] } }, data: { status: 'REJECTED', reviewedBy: params.adminId, reviewedAt: new Date(), note: params.note } });
      if (claimed.count === 0) throw new ApiError(409, 'INVALID_STATE', `Cannot reject a ${w.status} withdrawal`);
      await postEntry(tx, {
        accountId: w.accountId,
        entryType: 'WITHDRAWAL_RELEASE',
        direction: 'CREDIT',
        amountMinor: w.amountMinor,
        refType: 'withdrawal',
        refId: w.id,
        idempotencyKey: `withdrawal:release:${w.id}`,
        memo: `Withdrawal ${w.id} rejected — funds returned`,
      });
      await notify(w.userId, 'WALLET', 'Withdrawal rejected', params.note ?? 'Your withdrawal request was rejected and the funds returned to your balance.', tx);
    });
  } else if (params.decision === 'APPROVE') {
    const updated = await prisma.withdrawal.updateMany({
      where: { id: w.id, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } },
      data: { status: 'APPROVED', reviewedBy: params.adminId, reviewedAt: new Date(), note: params.note },
    });
    if (updated.count === 0) throw new ApiError(409, 'INVALID_STATE', `Cannot approve a ${w.status} withdrawal`);
    await notify(w.userId, 'WALLET', 'Withdrawal approved', 'Your withdrawal is queued for payout.');
  } else {
    const updated = await prisma.withdrawal.updateMany({
      where: { id: w.id, status: 'APPROVED' },
      data: { status: 'PAID', providerRef: `manual_${Date.now()}` },
    });
    if (updated.count === 0) throw new ApiError(409, 'INVALID_STATE', 'Only approved withdrawals can be marked paid');
    await notify(w.userId, 'WALLET', 'Withdrawal paid', `${(w.amountMinor / 100).toFixed(2)} ${w.currency} has been sent.`);
  }

  await audit({ actorId: params.adminId, actorRole: params.adminRole, action: `withdrawal.${params.decision.toLowerCase()}`, targetType: 'withdrawal', targetId: w.id, meta: { amountMinor: w.amountMinor, note: params.note } });
  return prisma.withdrawal.findUnique({ where: { id: w.id } });
}

export async function walletSummary(userId: string) {
  const [accounts, deposits, withdrawals, openTrades] = await Promise.all([
    prisma.tradingAccount.findMany({ where: { userId } }),
    prisma.deposit.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.withdrawal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.trade.count({ where: { userId, status: 'OPEN' } }),
  ]);
  const eligibility = await checkRealMoneyEligibility(userId);
  return {
    accounts: accounts.map((a) => ({ id: a.id, mode: a.mode, currency: a.currency, balanceMinor: a.balanceMinor, locked: a.locked })),
    deposits,
    withdrawals,
    openTrades,
    eligibility,
    gates: {
      trading: REAL_MONEY_GATE.trading(),
      deposits: REAL_MONEY_GATE.deposits(),
      withdrawals: REAL_MONEY_GATE.withdrawals(),
    },
  };
}
