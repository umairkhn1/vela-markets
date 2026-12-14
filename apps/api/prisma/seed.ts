import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { setSetting } from '../src/services/settings.js';

const prisma = new PrismaClient();

const INSTRUMENTS = [
  { symbol: 'BTC/USD', name: 'Bitcoin / US Dollar', assetClass: 'CRYPTO', dataSource: 'kraken', providerSymbol: 'BTC/USD', pricePrecision: 2, payoutBps: 8200, minStakeMinor: 100, maxStakeMinor: 500000, durations: [60, 180, 300, 600, 1800], sortOrder: 1 },
  { symbol: 'ETH/USD', name: 'Ethereum / US Dollar', assetClass: 'CRYPTO', dataSource: 'kraken', providerSymbol: 'ETH/USD', pricePrecision: 2, payoutBps: 8400, minStakeMinor: 100, maxStakeMinor: 500000, durations: [60, 180, 300, 600, 1800], sortOrder: 2 },
  { symbol: 'SOL/USD', name: 'Solana / US Dollar', assetClass: 'CRYPTO', dataSource: 'kraken', providerSymbol: 'SOL/USD', pricePrecision: 3, payoutBps: 8500, minStakeMinor: 100, maxStakeMinor: 300000, durations: [60, 180, 300, 600], sortOrder: 3 },
  { symbol: 'XRP/USD', name: 'XRP / US Dollar', assetClass: 'CRYPTO', dataSource: 'kraken', providerSymbol: 'XRP/USD', pricePrecision: 4, payoutBps: 8600, minStakeMinor: 100, maxStakeMinor: 300000, durations: [60, 180, 300, 600], sortOrder: 4 },
  { symbol: 'EUR/USD', name: 'Euro / US Dollar', assetClass: 'FOREX', dataSource: 'twelvedata', providerSymbol: 'EUR/USD', pricePrecision: 5, payoutBps: 8000, minStakeMinor: 100, maxStakeMinor: 200000, durations: [60, 300, 600, 900], sortOrder: 5 },
  { symbol: 'GBP/USD', name: 'British Pound / US Dollar', assetClass: 'FOREX', dataSource: 'twelvedata', providerSymbol: 'GBP/USD', pricePrecision: 5, payoutBps: 8100, minStakeMinor: 100, maxStakeMinor: 200000, durations: [60, 300, 600, 900], sortOrder: 6 },
  { symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', assetClass: 'FOREX', dataSource: 'twelvedata', providerSymbol: 'USD/JPY', pricePrecision: 3, payoutBps: 8100, minStakeMinor: 100, maxStakeMinor: 200000, durations: [60, 300, 600, 900], sortOrder: 7 },
  { symbol: 'XAU/USD', name: 'Gold / US Dollar', assetClass: 'COMMODITY', dataSource: 'twelvedata', providerSymbol: 'XAU/USD', pricePrecision: 2, payoutBps: 8300, minStakeMinor: 100, maxStakeMinor: 300000, durations: [60, 300, 600, 1800], sortOrder: 8 },
  { symbol: 'US500', name: 'S&P 500 Index', assetClass: 'INDEX', dataSource: 'twelvedata', providerSymbol: 'SPX', pricePrecision: 2, payoutBps: 8000, minStakeMinor: 100, maxStakeMinor: 200000, durations: [60, 300, 600, 1800], sortOrder: 9 },
  { symbol: 'NAS100', name: 'Nasdaq 100 Index', assetClass: 'INDEX', dataSource: 'twelvedata', providerSymbol: 'NDX', pricePrecision: 2, payoutBps: 7900, minStakeMinor: 100, maxStakeMinor: 200000, durations: [60, 300, 600, 1800], sortOrder: 10 },
];

async function main() {
  for (const i of INSTRUMENTS) {
    await prisma.instrument.upsert({
      where: { symbol: i.symbol },
      create: {
        symbol: i.symbol,
        name: i.name,
        assetClass: i.assetClass,
        dataSource: i.dataSource,
        providerSymbol: i.providerSymbol,
        pricePrecision: i.pricePrecision,
        payoutBps: i.payoutBps,
        minStakeMinor: i.minStakeMinor,
        maxStakeMinor: i.maxStakeMinor,
        durationsSeconds: JSON.stringify(i.durations),
        demoEnabled: true,
        // Real money stays off on every instrument until an operator opens the gate.
        realTradingEnabled: false,
        sortOrder: i.sortOrder,
      },
      update: {
        name: i.name,
        assetClass: i.assetClass,
        dataSource: i.dataSource,
        providerSymbol: i.providerSymbol,
        pricePrecision: i.pricePrecision,
      },
    });
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@vela.markets';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'AdminPass123!';
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    create: {
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 12),
      role: 'ADMIN',
      emailVerifiedAt: new Date(),
      profile: { create: { firstName: 'Platform', lastName: 'Admin', country: 'PK' } },
      accounts: { create: [{ mode: 'DEMO', balanceMinor: 1000000 }, { mode: 'REAL', balanceMinor: 0, locked: true }] },
    },
    update: { role: 'ADMIN', emailVerifiedAt: new Date() },
  });

  const demoEmail = 'demo@vela.markets';
  const demo = await prisma.user.upsert({
    where: { email: demoEmail },
    create: {
      email: demoEmail,
      passwordHash: await bcrypt.hash('DemoPass123!', 12),
      role: 'USER',
      emailVerifiedAt: new Date(),
      profile: { create: { firstName: 'Demo', lastName: 'Trader', country: 'PK' } },
      accounts: { create: [{ mode: 'DEMO', balanceMinor: 0 }, { mode: 'REAL', balanceMinor: 0, locked: true }] },
    },
    update: {},
  });

  const demoAccount = await prisma.tradingAccount.findUnique({ where: { userId_mode: { userId: demo.id, mode: 'DEMO' } } });
  if (demoAccount && demoAccount.balanceMinor === 0) {
    await prisma.tradingAccount.update({ where: { id: demoAccount.id }, data: { balanceMinor: 1000000 } });
    await prisma.ledgerEntry.create({
      data: {
        accountId: demoAccount.id,
        entryType: 'DEMO_TOPUP',
        direction: 'CREDIT',
        amountMinor: 1000000,
        balanceAfterMinor: 1000000,
        refType: 'demo_topup',
        idempotencyKey: `demo:topup:${demoAccount.id}:initial`,
        memo: 'Seed virtual balance',
      },
    });
  }

  await setSetting('demoStartingBalanceMinor', 1000000, admin.id);
  await setSetting('demoResetPerDay', 3, admin.id);
  await setSetting('minWithdrawalMinor', 2000, admin.id);
  await setSetting('maxOpenTradesPerUser', 10, admin.id);

  // eslint-disable-next-line no-console
  console.log(`Seeded ${INSTRUMENTS.length} instruments.
  Admin: ${adminEmail} / ${adminPassword}
  Demo:  ${demoEmail} / DemoPass123!`);
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
