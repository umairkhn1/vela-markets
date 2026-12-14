import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, agentFor, createUser } from './helpers.js';
import { prisma } from '../src/db.js';
import { signSandboxEvent } from '../src/services/payments/sandbox.js';
import { signPayload } from '../src/lib/crypto.js';

afterAll(async () => {
  await prisma.$disconnect();
});

async function pendingDeposit(userId: string, accountId: string, amountMinor = 25000) {
  return prisma.deposit.create({
    data: { userId, accountId, amountMinor, method: 'SANDBOX_CARD', provider: 'sandbox', providerRef: `sbx_${Math.random().toString(36).slice(2)}` },
  });
}

describe('payment webhooks', () => {
  it('rejects an unsigned or badly signed callback', async () => {
    const { user, realAccount } = await createUser();
    const deposit = await pendingDeposit(user.id, realAccount.id);
    const body = { eventId: `evt_${Date.now()}`, type: 'deposit.succeeded', depositId: deposit.id, amountMinor: 25000, createdAt: new Date().toISOString() };

    const unsigned = await request(app).post('/api/webhooks/sandbox').send(body);
    expect(unsigned.status).toBe(401);
    expect(unsigned.body.error.code).toBe('INVALID_SIGNATURE');

    const forged = await request(app)
      .post('/api/webhooks/sandbox')
      .set('x-vela-signature', signPayload(JSON.stringify(body), 'wrong-secret'))
      .send(body);
    expect(forged.status).toBe(401);
    expect(await prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).toMatchObject({ status: 'PENDING' });
  });

  it('credits the ledger exactly once for a correctly signed callback', async () => {
    const { user, realAccount } = await createUser();
    const deposit = await pendingDeposit(user.id, realAccount.id, 25000);
    const body = { eventId: `evt_${Date.now()}_a`, type: 'deposit.succeeded' as const, depositId: deposit.id, amountMinor: 25000, createdAt: new Date().toISOString() };
    const { raw, signature } = signSandboxEvent(body);

    const res = await request(app).post('/api/webhooks/sandbox').set('x-vela-signature', signature).set('content-type', 'application/json').send(raw);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CONFIRMED');
    expect((await prisma.tradingAccount.findUniqueOrThrow({ where: { id: realAccount.id } })).balanceMinor).toBe(25000);

    // provider redelivers the same event
    const replay = await request(app).post('/api/webhooks/sandbox').set('x-vela-signature', signature).set('content-type', 'application/json').send(raw);
    expect(replay.body.duplicate).toBe(true);
    expect((await prisma.tradingAccount.findUniqueOrThrow({ where: { id: realAccount.id } })).balanceMinor).toBe(25000);
    expect(await prisma.ledgerEntry.count({ where: { refId: deposit.id, entryType: 'DEPOSIT' } })).toBe(1);
  });

  it('rejects a callback whose amount does not match the deposit', async () => {
    const { user, realAccount } = await createUser();
    const deposit = await pendingDeposit(user.id, realAccount.id, 25000);
    const body = { eventId: `evt_${Date.now()}_b`, type: 'deposit.succeeded' as const, depositId: deposit.id, amountMinor: 999999, createdAt: new Date().toISOString() };
    const { raw, signature } = signSandboxEvent(body);
    const res = await request(app).post('/api/webhooks/sandbox').set('x-vela-signature', signature).set('content-type', 'application/json').send(raw);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('AMOUNT_MISMATCH');
  });

  it('rejects events outside the replay window', async () => {
    const { user, realAccount } = await createUser();
    const deposit = await pendingDeposit(user.id, realAccount.id);
    const body = {
      eventId: `evt_${Date.now()}_c`, type: 'deposit.succeeded' as const, depositId: deposit.id, amountMinor: 25000,
      createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    };
    const { raw, signature } = signSandboxEvent(body);
    const res = await request(app).post('/api/webhooks/sandbox').set('x-vela-signature', signature).set('content-type', 'application/json').send(raw);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('STALE_EVENT');
  });

  it('refuses to create a deposit while real-money deposits are gated off', async () => {
    const { email } = await createUser();
    const { agent } = await agentFor(email);
    const res = await agent.post('/api/wallet/deposits').send({ amountMinor: 5000, method: 'SANDBOX_CARD' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('DEPOSITS_DISABLED');
  });

  it('refuses to create a withdrawal while the gate is closed', async () => {
    const { email } = await createUser();
    const { agent } = await agentFor(email);
    const res = await agent.post('/api/wallet/withdrawals').send({ amountMinor: 5000, method: 'SANDBOX_BANK', destination: 'PK00TEST0000001' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('WITHDRAWALS_DISABLED');
  });
});
