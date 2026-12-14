import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { env, isProd } from '../env.js';
import { ApiError, badRequest } from '../lib/errors.js';
import { verifyWebhookSignature } from '../lib/crypto.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { applyPaymentEvent, signSandboxEvent, type WebhookBody } from '../services/payments/sandbox.js';
import { audit } from '../lib/audit.js';
import { log } from '../lib/logger.js';

export const webhooksRouter = Router();

type RawRequest = Request & { rawBody?: string };

/**
 * POST /api/webhooks/sandbox
 *
 * Production-shaped provider callback:
 *   - signature verified over the exact raw bytes (HMAC-SHA256)
 *   - replay window of 5 minutes
 *   - every event id is recorded once; redelivery is a no-op
 *   - the ledger write is idempotent on top of that
 */
webhooksRouter.post('/sandbox', async (req, res, next) => {
  try {
    const raw = (req as RawRequest).rawBody ?? JSON.stringify(req.body);
    const signature = req.header('x-vela-signature') ?? '';
    if (!verifyWebhookSignature(raw, signature)) {
      log.warn('webhook.bad_signature', { ip: req.ip });
      throw new ApiError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed');
    }

    const body = z
      .object({
        eventId: z.string().min(6),
        type: z.enum(['deposit.succeeded', 'deposit.failed', 'withdrawal.paid']),
        depositId: z.string().optional(),
        withdrawalId: z.string().optional(),
        amountMinor: z.number().int().positive().optional(),
        createdAt: z.string(),
      })
      .parse(JSON.parse(raw)) as WebhookBody;

    if (Date.now() - new Date(body.createdAt).getTime() > 5 * 60_000) {
      throw new ApiError(400, 'STALE_EVENT', 'Event outside the replay window');
    }

    const seen = await prisma.webhookEvent.findUnique({ where: { eventId: body.eventId } });
    if (seen) {
      res.json({ ok: true, duplicate: true });
      return;
    }
    await prisma.webhookEvent.create({ data: { provider: 'sandbox', eventId: body.eventId, payload: raw } });

    const result = await applyPaymentEvent(body);
    await prisma.webhookEvent.update({
      where: { eventId: body.eventId },
      data: { processedAt: new Date(), result: JSON.stringify(result) },
    });
    res.json({ ok: true, ...result });
  } catch (e) {
    next(e);
  }
});

/**
 * Sandbox checkout helper — lets the demo UI complete a payment exactly the way the
 * provider would: build the event, sign it, POST it back through the verified route.
 * Disabled in production; real deployments never expose this.
 */
webhooksRouter.post(
  '/sandbox/simulate',
  requireAuth,
  validate(
    z.object({
      depositId: z.string().min(10),
      outcome: z.enum(['succeeded', 'failed']).default('succeeded'),
    }),
  ),
  async (req, res, next) => {
    try {
      if (isProd) throw new ApiError(403, 'NOT_AVAILABLE', 'Sandbox simulation is disabled in production');
      const { depositId, outcome } = req.body as { depositId: string; outcome: 'succeeded' | 'failed' };
      const deposit = await prisma.deposit.findUnique({ where: { id: depositId } });
      if (!deposit || deposit.userId !== req.user!.id) throw badRequest('DEPOSIT_NOT_FOUND', 'Deposit not found');
      if (deposit.status !== 'PENDING') throw badRequest('ALREADY_PROCESSED', `This deposit is already ${deposit.status}`);

      const body: WebhookBody = {
        eventId: `evt_sbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type: outcome === 'succeeded' ? 'deposit.succeeded' : 'deposit.failed',
        depositId: deposit.id,
        amountMinor: deposit.amountMinor,
        createdAt: new Date().toISOString(),
      };
      const { raw, signature } = signSandboxEvent(body);

      const seen = await prisma.webhookEvent.findUnique({ where: { eventId: body.eventId } });
      if (!seen) await prisma.webhookEvent.create({ data: { provider: 'sandbox', eventId: body.eventId, payload: raw } });
      const result = await applyPaymentEvent(body);
      await prisma.webhookEvent.update({ where: { eventId: body.eventId }, data: { processedAt: new Date(), result: JSON.stringify(result) } });
      await audit({ actorId: req.user!.id, action: 'deposit.sandbox_simulated', targetType: 'deposit', targetId: deposit.id, meta: { outcome, signature: signature.slice(0, 12) } });

      res.json({ ok: true, ...result });
    } catch (e) {
      next(e);
    }
  },
);

export { env };
