import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, createUser, login, uniqueEmail } from './helpers.js';
import { prisma } from '../src/db.js';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('registration and login', () => {
  it('registers a user, creates demo and real accounts, and sends a verification mail', async () => {
    const email = uniqueEmail('reg');
    const res = await request(app).post('/api/auth/register').send({
      email,
      password: 'StrongPass123',
      firstName: 'Ada',
      country: 'PK',
      acceptTerms: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.user.emailVerified).toBe(false);

    const user = await prisma.user.findUnique({ where: { email }, include: { accounts: true } });
    expect(user).not.toBeNull();
    expect(user!.passwordHash).not.toContain('StrongPass123');
    expect(user!.accounts.map((a) => a.mode).sort()).toEqual(['DEMO', 'REAL']);
    const demo = user!.accounts.find((a) => a.mode === 'DEMO')!;
    expect(demo.balanceMinor).toBeGreaterThan(0);
    expect(user!.accounts.find((a) => a.mode === 'REAL')!.locked).toBe(true);

    const mail = await prisma.outboxMessage.findFirst({ where: { to: email } });
    expect(mail?.kind).toBe('verify_email');
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const email = uniqueEmail('dupe');
    await request(app).post('/api/auth/register').send({ email, password: 'StrongPass123', acceptTerms: true }).expect(201);
    const dupe = await request(app).post('/api/auth/register').send({ email, password: 'StrongPass123', acceptTerms: true });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('EMAIL_IN_USE');

    const weak = await request(app).post('/api/auth/register').send({ email: uniqueEmail('weak'), password: 'short', acceptTerms: true });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('requires terms acceptance', async () => {
    const res = await request(app).post('/api/auth/register').send({ email: uniqueEmail('noterms'), password: 'StrongPass123' });
    expect(res.status).toBe(400);
  });

  it('logs in with valid credentials and rejects bad ones', async () => {
    const { email } = await createUser();
    const ok = await login(email);
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(String(ok.headers['set-cookie'])).toContain('vela_at=');

    const bad = await login(email, 'WrongPassword1');
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('does not reveal whether an email exists', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: uniqueEmail('ghost') });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/if that email exists/i);
  });

  it('resets a password once and revokes existing sessions', async () => {
    const { email } = await createUser();
    await login(email);
    await request(app).post('/api/auth/forgot-password').send({ email }).expect(200);
    const mail = await prisma.outboxMessage.findFirst({ where: { to: email, kind: 'reset_password' }, orderBy: { createdAt: 'desc' } });
    const token = /token=([A-Za-z0-9_-]+)/.exec(mail!.body)![1];

    await request(app).post('/api/auth/reset-password').send({ token, password: 'BrandNewPass9' }).expect(200);
    const reuse = await request(app).post('/api/auth/reset-password').send({ token, password: 'AnotherPass99' });
    expect(reuse.status).toBe(400);

    expect((await login(email, 'TestPassw0rd')).status).toBe(401);
    expect((await login(email, 'BrandNewPass9')).status).toBe(200);

    const live = await prisma.session.count({ where: { user: { email }, revokedAt: null } });
    expect(live).toBe(1); // only the session created by the successful login above
  });

  it('verifies an email with a signed token', async () => {
    const email = uniqueEmail('verify');
    const reg = await request(app).post('/api/auth/register').send({ email, password: 'StrongPass123', acceptTerms: true });
    await request(app).post('/api/auth/verify-email').send({ token: reg.body.devVerifyToken }).expect(200);
    const user = await prisma.user.findUnique({ where: { email } });
    expect(user!.emailVerifiedAt).not.toBeNull();

    const bad = await request(app).post('/api/auth/verify-email').send({ token: 'not-a-token' });
    expect(bad.status).toBe(400);
  });
});

describe('session protection', () => {
  it('rejects unauthenticated access to private routes', async () => {
    const res = await request(app).get('/api/account/overview');
    expect(res.status).toBe(401);
  });

  it('rejects a revoked session even with a valid-looking cookie', async () => {
    const { email } = await createUser();
    const res = await login(email);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]);
    const ok = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(ok.status).toBe(200);

    await prisma.session.updateMany({ where: { user: { email } }, data: { revokedAt: new Date() } });
    const after = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('SESSION_REVOKED');
  });

  it('locks an account after repeated failures', async () => {
    const { email } = await createUser();
    for (let i = 0; i < 8; i++) await login(email, 'NopeNope123');
    const res = await login(email, 'TestPassw0rd');
    expect(res.status).toBe(423);
  });
});
