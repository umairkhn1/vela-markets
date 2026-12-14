import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { agentFor, createUser } from './helpers.js';
import { checkRealMoneyEligibility } from '../src/services/compliance.js';

afterAll(async () => {
  await prisma.$disconnect();
});

async function pendingKyc(userId: string) {
  return prisma.kycRecord.create({
    data: {
      userId,
      status: 'PENDING',
      legalName: 'Test Trader',
      dateOfBirth: new Date('1996-04-02'),
      country: 'PK',
      documentType: 'NATIONAL_ID',
      documentNumberHash: `hash-${userId}`,
      documentFrontPath: 'kyc/test/front.jpg',
      ageVerified: true,
      jurisdictionOk: true,
      sanctionsResult: 'NOT_RUN',
      submittedAt: new Date(),
    },
  });
}

describe('KYC review gates real money', () => {
  it('will not approve without a clear sanctions attestation', async () => {
    const { user } = await createUser();
    const record = await pendingKyc(user.id);
    const { email } = await createUser({ role: 'COMPLIANCE' });
    const { agent } = await agentFor(email);

    const res = await agent.post(`/api/kyc/${record.id}/review`).send({ decision: 'APPROVE' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('SANCTIONS_ATTESTATION_REQUIRED');
    expect((await prisma.kycRecord.findUniqueOrThrow({ where: { id: record.id } })).status).toBe('PENDING');
  });

  it('approves with a clear attestation and unlocks the real account', async () => {
    const { user, realAccount } = await createUser();
    const record = await pendingKyc(user.id);
    const { email } = await createUser({ role: 'COMPLIANCE' });
    const { agent } = await agentFor(email);

    const res = await agent.post(`/api/kyc/${record.id}/review`).send({ decision: 'APPROVE', sanctionsResult: 'CLEAR' });
    expect(res.status).toBe(200);

    const updated = await prisma.kycRecord.findUniqueOrThrow({ where: { id: record.id } });
    expect(updated.status).toBe('APPROVED');
    expect(updated.sanctionsResult).toBe('CLEAR');

    const account = await prisma.tradingAccount.findUniqueOrThrow({ where: { id: realAccount.id } });
    expect(account.locked).toBe(false);

    const elig = await checkRealMoneyEligibility(user.id);
    expect(elig.eligible).toBe(true);
    expect(elig.reasons).toEqual([]);
  });

  it('keeps a restricted jurisdiction ineligible even after approval', async () => {
    const { user, realAccount } = await createUser();
    const record = await pendingKyc(user.id);
    await prisma.kycRecord.update({ where: { id: record.id }, data: { country: 'US', jurisdictionOk: false } });
    const { email } = await createUser({ role: 'COMPLIANCE' });
    const { agent } = await agentFor(email);

    await agent.post(`/api/kyc/${record.id}/review`).send({ decision: 'APPROVE', sanctionsResult: 'CLEAR' }).expect(200);
    const elig = await checkRealMoneyEligibility(user.id);
    expect(elig.eligible).toBe(false);
    expect(elig.reasons).toContain('JURISDICTION_RESTRICTED');
    expect((await prisma.tradingAccount.findUniqueOrThrow({ where: { id: realAccount.id } })).locked).toBe(true);
  });

  it('requires a reason to reject', async () => {
    const { user } = await createUser();
    const record = await pendingKyc(user.id);
    const { email } = await createUser({ role: 'COMPLIANCE' });
    const { agent } = await agentFor(email);
    const res = await agent.post(`/api/kyc/${record.id}/review`).send({ decision: 'REJECT' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('REASON_REQUIRED');
  });
});
