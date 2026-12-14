import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';

export const app = createApp();

let counter = 0;
export function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}${Date.now()}${counter}@test.vela`;
}

export async function createUser(opts: { role?: string; email?: string; verified?: boolean } = {}) {
  const email = opts.email ?? uniqueEmail();
  const password = 'TestPassw0rd';
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: opts.role ?? 'USER',
      emailVerifiedAt: opts.verified === false ? null : new Date(),
      profile: { create: { country: 'PK' } },
      accounts: { create: [{ mode: 'DEMO', balanceMinor: 0 }, { mode: 'REAL', balanceMinor: 0, locked: true }] },
    },
    include: { accounts: true },
  });
  return { user, email, password, demoAccount: user.accounts.find((a) => a.mode === 'DEMO')!, realAccount: user.accounts.find((a) => a.mode === 'REAL')! };
}

export async function login(email: string, password = 'TestPassw0rd') {
  return request(app).post('/api/auth/login').send({ email, password });
}

export async function agentFor(email: string, password = 'TestPassw0rd') {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  return { agent, accessToken: res.body.accessToken as string, res };
}

export async function makeInstrument(overrides: Partial<{ payoutBps: number; symbol: string }> = {}) {
  return prisma.instrument.create({
    data: {
      symbol: overrides.symbol ?? `TST${Math.floor(Math.random() * 1e9)}`,
      name: 'Test Instrument',
      assetClass: 'CRYPTO',
      dataSource: 'kraken',
      providerSymbol: 'BTC/USD',
      pricePrecision: 2,
      payoutBps: overrides.payoutBps ?? 8000,
      minStakeMinor: 100,
      maxStakeMinor: 1000000,
      durationsSeconds: JSON.stringify([60, 300]),
      demoEnabled: true,
      realTradingEnabled: false,
      isActive: true,
    },
  });
}

export async function tick(instrumentId: string, price: number, ts: Date, isVerified = true, source = 'kraken') {
  return prisma.marketTick.create({ data: { instrumentId, price, ts, isVerified, source } });
}
