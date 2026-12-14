import { prisma, type Tx } from '../db.js';
import { ApiError, notFound } from '../lib/errors.js';
import type { LedgerType } from '../types.js';

export interface PostEntryInput {
  accountId: string;
  entryType: LedgerType;
  direction: 'CREDIT' | 'DEBIT';
  amountMinor: number;
  refType?: string;
  refId?: string;
  idempotencyKey?: string;
  memo?: string;
}

export interface PostEntryResult {
  entry: {
    id: string;
    accountId: string;
    entryType: string;
    direction: string;
    amountMinor: number;
    balanceAfterMinor: number;
  };
  duplicate: boolean;
  balanceAfterMinor: number;
}

/**
 * Append one ledger entry and move the cached balance in the same transaction.
 *
 * Concurrency safety: the balance change is a guarded conditional UPDATE
 * (`balanceMinor >= amount` for debits), so two concurrent debits can never both
 * succeed on a stale read. In PostgreSQL the UPDATE takes a row lock for the rest of
 * the transaction, so the subsequent balance read is stable. In SQLite the whole
 * write transaction is serialized. Either way the cached balance cannot go negative.
 *
 * Idempotency: a unique `idempotencyKey` makes retries (network retries, webhook
 * redelivery, double clicks) safe — the second call returns the original entry.
 */
export async function postEntry(tx: Tx, input: PostEntryInput): Promise<PostEntryResult> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new ApiError(400, 'INVALID_AMOUNT', 'Amount must be a positive integer in minor units');
  }

  if (input.idempotencyKey) {
    const existing = await tx.ledgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      return { entry: existing as PostEntryResult['entry'], duplicate: true, balanceAfterMinor: existing.balanceAfterMinor };
    }
  }

  const where = input.direction === 'DEBIT'
    ? { id: input.accountId, balanceMinor: { gte: input.amountMinor } }
    : { id: input.accountId };

  const updated = await tx.tradingAccount.updateMany({
    where,
    data: {
      balanceMinor: input.direction === 'CREDIT'
        ? { increment: input.amountMinor }
        : { decrement: input.amountMinor },
    },
  });

  if (updated.count === 0) {
    const account = await tx.tradingAccount.findUnique({ where: { id: input.accountId } });
    if (!account) throw notFound('ACCOUNT_NOT_FOUND');
    throw new ApiError(409, 'INSUFFICIENT_FUNDS', 'Insufficient balance for this operation');
  }

  const account = await tx.tradingAccount.findUniqueOrThrow({ where: { id: input.accountId } });

  try {
    const entry = await tx.ledgerEntry.create({
      data: {
        accountId: input.accountId,
        entryType: input.entryType,
        direction: input.direction,
        amountMinor: input.amountMinor,
        balanceAfterMinor: account.balanceMinor,
        refType: input.refType,
        refId: input.refId,
        idempotencyKey: input.idempotencyKey,
        memo: input.memo,
      },
    });
    return { entry: entry as PostEntryResult['entry'], duplicate: false, balanceAfterMinor: entry.balanceAfterMinor };
  } catch (e) {
    // Lost a race on the unique idempotency key: return the winner's entry.
    if (input.idempotencyKey && String(e).includes('P2002')) {
      const existing = await tx.ledgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) {
        // Roll back our balance change is not possible inside a transaction; caller aborts.
        throw new ApiError(409, 'DUPLICATE_ENTRY', 'Duplicate ledger entry');
      }
    }
    throw e;
  }
}

export async function getBalanceMinor(accountId: string) {
  const account = await prisma.tradingAccount.findUnique({ where: { id: accountId } });
  return account?.balanceMinor ?? 0;
}

/** Sum of credits minus debits. Must always equal the cached account balance. */
export async function deriveBalanceMinor(accountId: string) {
  const rows = await prisma.ledgerEntry.findMany({
    where: { accountId },
    select: { direction: true, amountMinor: true },
  });
  return rows.reduce((sum, r) => sum + (r.direction === 'CREDIT' ? r.amountMinor : -r.amountMinor), 0);
}

export async function reconcileAccount(accountId: string) {
  const account = await prisma.tradingAccount.findUnique({ where: { id: accountId } });
  if (!account) throw notFound('ACCOUNT_NOT_FOUND');
  const derived = await deriveBalanceMinor(accountId);
  return { accountId, cachedMinor: account.balanceMinor, derivedMinor: derived, ok: derived === account.balanceMinor };
}

export async function listEntries(accountId: string, take = 50, cursor?: string) {
  return prisma.ledgerEntry.findMany({
    where: { accountId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(take, 200),
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
  });
}
