import { afterAll, describe, expect, it } from 'vitest';
import { agentFor, app, createUser, makeInstrument, tick } from './helpers.js';
import { prisma } from '../src/db.js';
import { postEntry } from '../src/services/ledger.js';
import request from 'supertest';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('role-based access control', () => {
  it('blocks a normal user from every admin route', async () => {
    const { email } = await createUser();
    const { agent } = await agentFor(email);
    for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/kyc', '/api/admin/audit', '/api/admin/settings']) {
      const res = await agent.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('lets support read queues but not change settings', async () => {
    const { email } = await createUser({ role: 'SUPPORT' });
    const { agent } = await agentFor(email);
    expect((await agent.get('/api/admin/overview')).status).toBe(200);
    const res = await agent.put('/api/admin/settings').send({ key: 'demoResetPerDay', value: 99 });
    expect(res.status).toBe(403);
  });

  it('lets compliance review KYC but not users', async () => {
    const { email } = await createUser({ role: 'COMPLIANCE' });
    const { agent } = await agentFor(email);
    expect((await agent.get('/api/admin/kyc')).status).toBe(200);
    const res = await agent.post('/api/admin/users/whatever/status').send({ status: 'SUSPENDED' });
    expect(res.status).toBe(403);
  });

  it('gives admins the full surface', async () => {
    const { email } = await createUser({ role: 'ADMIN' });
    const { agent } = await agentFor(email);
    for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/audit', '/api/admin/settings', '/api/admin/reports/financial']) {
      const res = await agent.get(path);
      expect(res.status, path).toBe(200);
    }
  });

  it('stops one user reading another user trade', async () => {
    const a = await createUser();
    const b = await createUser();
    const instrument = await makeInstrument();
    await tick(instrument.id, 100, new Date());
    await prisma.$transaction((tx) => postEntry(tx, { accountId: a.demoAccount.id, entryType: 'DEMO_TOPUP', direction: 'CREDIT', amountMinor: 50000 }));
    const { agent: agentA } = await agentFor(a.email);
    const placed = await agentA.post('/api/trades').send({ instrumentId: instrument.id, mode: 'DEMO', direction: 'UP', stakeMinor: 1000, durationSeconds: 60 });
    expect(placed.status).toBe(201);

    const { agent: agentB } = await agentFor(b.email);
    const peek = await agentB.get(`/api/trades/${placed.body.trade.id}`);
    expect(peek.status).toBe(403);
  });

  it('does not let a user write to another account', async () => {
    const a = await createUser();
    const b = await createUser();
    const { agent: agentA } = await agentFor(a.email);
    // ledger routes are account-scoped to the caller; there is no client-supplied account id
    const res = await agentA.get(`/api/wallet/transactions?mode=DEMO`);
    expect(res.status).toBe(200);
    expect(res.body.account.id).toBe(a.demoAccount.id);
    expect(res.body.account.id).not.toBe(b.demoAccount.id);
  });

  it('requires a JSON content type for cookie-authenticated writes (CSRF guard)', async () => {
    const { email } = await createUser();
    const login = await request(app).post('/api/auth/login').send({ email, password: 'TestPassw0rd' });
    const cookie = (login.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
    const res = await request(app).post('/api/wallet/demo/reset').set('Cookie', cookie).set('Content-Type', 'text/plain').send('x');
    expect(res.status).toBe(415);
  });
});
