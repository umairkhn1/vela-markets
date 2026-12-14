import { prisma } from '../../db.js';
import { env } from '../../env.js';
import { ApiError, badRequest, notFound } from '../../lib/errors.js';
import { signPayload } from '../../lib/crypto.js';
import { postEntry } from '../ledger.js';
import { notify } from '../../lib/notify.js';
import { audit } from '../../lib/audit.js';
import { log } from '../../lib/logger.js';

/**
 * Sandbox payment provider.
 *
 * Mirrors the contract of a real PSP so the integration is production-shaped:
 *   1. server creates a PENDING deposit (idempotency key = client reference)
 *   2. the client is sent to a hosted checkout (here: a local sandbox page)
 *   3. the PSP calls POST /api/webhooks/sandbox with an HMAC-signed body
 *   4. the webhook is verified, deduplicated by event id, and only then credits the ledger
 *
 * Swapping in Stripe/Coinbase Commerce means reimplementing createIntent + verifyWebhook
 * and pointing the route at the new provider — no ledger or wallet code changes.
 */
export interface SandboxIntent {
  depositId: string;
  checkoutUrl: string;
  amountMinor: number;
  currency: string;
  expiresAt: string;
  providerRef: string;
}

export async function createSandboxDeposit(params: {
  userId: string;
  accountId: string;
  amountMinor: number;
  method: string;
  idempotencyKey?: string;
}) {
  if (params.amountMinor < env.SANDBOX_MIN_DEPOSIT_MINOR) {
    throw badRequest('AMOUNT_TOO_LOW', `Minimum deposit is ${(env.SANDBOX_MIN_DEPOSIT_MINOR / 100).toFixed(2)}`);
  }
  if (params.amountMinor > env.SANDBOX_MAX_DEPOSIT_MINOR) {
    throw badRequest('AMOUNT_TOO_HIGH', `Maximum deposit is ${(env.SANDBOX_MAX_DEPOSIT_MINOR / 100).toFixed(2)}`);
  }

  if (params.idempotencyKey) {
    const existing = await prisma.deposit.findUnique({ where: { idempotencyKey: params.idempotencyKey } });
    if (existing) {
      return {
        depositId: existing.id,
        checkoutUrl: `${env.APP_URL}/app/wallet/checkout/${existing.id}`,
        amountMinor: existing.amountMinor,
        currency: existing.currency,
        expiresAt: new Date(existing.createdAt.getTime() + 30 * 60_000).toISOString(),
        providerRef: existing.providerRef ?? '',
      } satisfies SandboxIntent;
    }
  }

  const deposit = await prisma.deposit.create({
    data: {
      userId: params.userId,
      accountId: params.accountId,
      amountMinor: params.amountMinor,
      method: params.method,
      provider: 'sandbox',
      providerRef: `sbx_${Math.random().toString(36).slice(2, 12)}`,
      idempotencyKey: params.idempotencyKey,
    },
  });

  await audit({ actorId: params.userId, action: 'deposit.intent_created', targetType: 'deposit', targetId: deposit.id, meta: { amountMinor: params.amountMinor, method: params.method } });

  return {
    depositId: deposit.id,
    checkoutUrl: `${env.APP_URL}/app/wallet/checkout/${deposit.id}`,
    amountMinor: deposit.amountMinor,
    currency: deposit.currency,
    expiresAt: new Date(deposit.createdAt.getTime() + 30 * 60_000).toISOString(),
    providerRef: deposit.providerRef ?? '',
  } satisfies SandboxIntent;
}

export interface WebhookBody {
  eventId: string;
  type: 'deposit.succeeded' | 'deposit.failed' | 'withdrawal.paid';
  depositId?: string;
  withdrawalId?: string;
  amountMinor?: number;
  createdAt: string;
}

/** Builds the exact bytes a PSP would POST, plus its signature. Used by the sandbox checkout. */
export function signSandboxEvent(body: WebhookBody) {
  const raw = JSON.stringify(body);
  return { raw, signature: signPayload(raw) };
}

/** Apply a verified, deduplicated payment event. Runs in one transaction. */
export async function applyPaymentEvent(body: WebhookBody) {
  if (body.type === 'deposit.succeeded' || body.type === 'deposit.failed') {
    const deposit = await prisma.deposit.findUnique({ where: { id: body.depositId! } });
    if (!deposit) throw notFound('DEPOSIT_NOT_FOUND');
    if (deposit.status !== 'PENDING') return { applied: false, reason: `deposit already ${deposit.status}` };
    if (body.amountMinor !== undefined && body.amountMinor !== deposit.amountMinor) {
      throw new ApiError(400, 'AMOUNT_MISMATCH', 'Webhook amount does not match the deposit');
    }

    if (body.type === 'deposit.failed') {
      await prisma.deposit.update({ where: { id: deposit.id }, data: { status: 'FAILED' } });
      return { applied: true, status: 'FAILED' };
    }

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.deposit.updateMany({ where: { id: deposit.id, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedAt: new Date() } });
      if (claimed.count === 0) throw new ApiError(409, 'ALREADY_CONFIRMED');
      await postEntry(tx, {
        accountId: deposit.accountId,
        entryType: 'DEPOSIT',
        direction: 'CREDIT',
        amountMinor: deposit.amountMinor,
        refType: 'deposit',
        refId: deposit.id,
        idempotencyKey: `deposit:${deposit.id}`,
        memo: `Sandbox deposit ${deposit.providerRef}`,
      });
      await notify(deposit.userId, 'WALLET', 'Deposit confirmed', `${(deposit.amountMinor / 100).toFixed(2)} ${deposit.currency} added to your real balance.`, tx);
    });

    await audit({ action: 'deposit.confirmed', targetType: 'deposit', targetId: deposit.id, meta: { amountMinor: deposit.amountMinor, eventId: body.eventId } });
    return { applied: true, status: 'CONFIRMED' };
  }

  if (body.type === 'withdrawal.paid') {
    const withdrawal = await prisma.withdrawal.findUnique({ where: { id: body.withdrawalId! } });
    if (!withdrawal) throw notFound('WITHDRAWAL_NOT_FOUND');
    if (withdrawal.status === 'PAID') return { applied: false, reason: 'already paid' };
    await prisma.withdrawal.update({ where: { id: withdrawal.id }, data: { status: 'PAID', providerRef: body.eventId } });
    await notify(withdrawal.userId, 'WALLET', 'Withdrawal paid', `${(withdrawal.amountMinor / 100).toFixed(2)} ${withdrawal.currency} sent to your destination.`);
    return { applied: true, status: 'PAID' };
  }

  log.warn('webhook.unknown_type', { type: body.type });
  return { applied: false, reason: 'unknown event type' };
}
