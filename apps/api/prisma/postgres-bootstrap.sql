-- Vela Markets: Postgres bootstrap (schema + demo data).
-- Paste this whole file into your database SQL editor once.
-- Demo credentials: demo@vela.markets / DemoPass123! , admin@vela.markets / AdminPass123!
-- Change both passwords before sharing the deployment widely.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "emailVerifiedAt" TIMESTAMP(3),
    "twoFactorSecret" TEXT,
    "twoFactorEnabledAt" TIMESTAMP(3),
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "country" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "phone" TEXT,
    "addressLine1" TEXT,
    "city" TEXT,
    "postalCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "success" BOOLEAN NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradingAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "balanceMinor" INTEGER NOT NULL DEFAULT 0,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TradingAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "balanceAfterMinor" INTEGER NOT NULL,
    "refType" TEXT,
    "refId" TEXT,
    "idempotencyKey" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Instrument" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "assetClass" TEXT NOT NULL,
    "quoteCurrency" TEXT NOT NULL DEFAULT 'USD',
    "pricePrecision" INTEGER NOT NULL DEFAULT 2,
    "minStakeMinor" INTEGER NOT NULL DEFAULT 100,
    "maxStakeMinor" INTEGER NOT NULL DEFAULT 100000,
    "payoutBps" INTEGER NOT NULL DEFAULT 8000,
    "durationsSeconds" TEXT NOT NULL DEFAULT '[60,180,300,600]',
    "dataSource" TEXT NOT NULL,
    "providerSymbol" TEXT NOT NULL,
    "realTradingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "demoEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Instrument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketTick" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MarketTick_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCandle" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "openTs" TIMESTAMP(3) NOT NULL,
    "open" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "MarketCandle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "stakeMinor" INTEGER NOT NULL,
    "payoutBps" INTEGER NOT NULL,
    "entryPrice" DOUBLE PRECISION NOT NULL,
    "entryTs" TIMESTAMP(3) NOT NULL,
    "expiryTs" TIMESTAMP(3) NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "exitPrice" DOUBLE PRECISION,
    "exitTs" TIMESTAMP(3),
    "settlementSource" TEXT,
    "payoutMinor" INTEGER,
    "pnlMinor" INTEGER,
    "clientRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deposit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "method" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'sandbox',
    "providerRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT,
    "rawPayload" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "Deposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Withdrawal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "method" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "note" TEXT,
    "providerRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Withdrawal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KycRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "legalName" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "country" TEXT,
    "documentType" TEXT,
    "documentNumberHash" TEXT,
    "documentFrontPath" TEXT,
    "documentBackPath" TEXT,
    "selfiePath" TEXT,
    "sanctionsResult" TEXT,
    "sanctionsCheckedAt" TIMESTAMP(3),
    "pepResult" TEXT,
    "ageVerified" BOOLEAN NOT NULL DEFAULT false,
    "jurisdictionOk" BOOLEAN NOT NULL DEFAULT false,
    "rejectionReason" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KycRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "meta" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "OutboxMessage" (
    "id" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "OutboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "result" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Profile_userId_key" ON "Profile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_refreshTokenHash_key" ON "Session"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "LoginEvent_userId_createdAt_idx" ON "LoginEvent"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TradingAccount_userId_mode_key" ON "TradingAccount"("userId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_idempotencyKey_key" ON "LedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountId_createdAt_idx" ON "LedgerEntry"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_refType_refId_idx" ON "LedgerEntry"("refType", "refId");

-- CreateIndex
CREATE UNIQUE INDEX "Instrument_symbol_key" ON "Instrument"("symbol");

-- CreateIndex
CREATE INDEX "Instrument_isActive_sortOrder_idx" ON "Instrument"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "MarketTick_instrumentId_ts_idx" ON "MarketTick"("instrumentId", "ts");

-- CreateIndex
CREATE INDEX "MarketCandle_instrumentId_interval_openTs_idx" ON "MarketCandle"("instrumentId", "interval", "openTs");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCandle_instrumentId_interval_openTs_key" ON "MarketCandle"("instrumentId", "interval", "openTs");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_clientRequestId_key" ON "Trade"("clientRequestId");

-- CreateIndex
CREATE INDEX "Trade_userId_createdAt_idx" ON "Trade"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Trade_status_expiryTs_idx" ON "Trade"("status", "expiryTs");

-- CreateIndex
CREATE INDEX "Trade_accountId_createdAt_idx" ON "Trade"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Deposit_idempotencyKey_key" ON "Deposit"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Deposit_userId_createdAt_idx" ON "Deposit"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Deposit_status_idx" ON "Deposit"("status");

-- CreateIndex
CREATE INDEX "Withdrawal_userId_createdAt_idx" ON "Withdrawal"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Withdrawal_status_idx" ON "Withdrawal"("status");

-- CreateIndex
CREATE INDEX "KycRecord_userId_idx" ON "KycRecord"("userId");

-- CreateIndex
CREATE INDEX "KycRecord_status_idx" ON "KycRecord"("status");

-- CreateIndex
CREATE INDEX "KycRecord_documentNumberHash_idx" ON "KycRecord"("documentNumberHash");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_eventId_key" ON "WebhookEvent"("eventId");

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginEvent" ADD CONSTRAINT "LoginEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradingAccount" ADD CONSTRAINT "TradingAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketTick" ADD CONSTRAINT "MarketTick_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCandle" ADD CONSTRAINT "MarketCandle_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deposit" ADD CONSTRAINT "Deposit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Withdrawal" ADD CONSTRAINT "Withdrawal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KycRecord" ADD CONSTRAINT "KycRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- Seed data

-- User (3)
INSERT INTO "User" ("id", "email", "passwordHash", "role", "status", "emailVerifiedAt", "twoFactorSecret", "twoFactorEnabledAt", "failedLoginCount", "lockedUntil", "lastLoginAt", "createdAt", "updatedAt") VALUES ('cmxhlo5be000afqjn3jhsao05', 'admin@vela.markets', '$2a$12$C/jNt1oN1WKFknGQFlyd8euyHWX5VXmbitddeaGUmGfunQRY6yeF2', 'ADMIN', 'ACTIVE', '2026-12-10T13:35:50.761Z', NULL, NULL, 0, NULL, '2026-12-14T08:28:05.043Z', '2026-12-10T13:35:50.763Z', '2026-12-14T08:28:05.044Z') ON CONFLICT DO NOTHING;
INSERT INTO "User" ("id", "email", "passwordHash", "role", "status", "emailVerifiedAt", "twoFactorSecret", "twoFactorEnabledAt", "failedLoginCount", "lockedUntil", "lastLoginAt", "createdAt", "updatedAt") VALUES ('cmxhlo5ij000efqjn6764iqoq', 'demo@vela.markets', '$2a$12$73SK07NzrRnp51SXxL.vWOmv9P18MDkcD6D.GFNdtcMGNDlUrhxKK', 'USER', 'ACTIVE', '2026-12-10T13:35:51.019Z', NULL, NULL, 0, NULL, '2026-12-14T08:34:51.021Z', '2026-12-10T13:35:51.020Z', '2026-12-14T08:34:51.022Z') ON CONFLICT DO NOTHING;
INSERT INTO "User" ("id", "email", "passwordHash", "role", "status", "emailVerifiedAt", "twoFactorSecret", "twoFactorEnabledAt", "failedLoginCount", "lockedUntil", "lastLoginAt", "createdAt", "updatedAt") VALUES ('cmxhlorvo000kfqmg0yve1cbk', 'smoke1796909779@vela.test', '$2a$12$se2RLDAkBxYtcx7VbKPSUeCyYrZIKHe/wxQrEtjb8/EZJSPdyKz02', 'USER', 'ACTIVE', '2026-12-10T13:36:20.061Z', NULL, NULL, 0, NULL, '2026-12-10T13:36:20.340Z', '2026-12-10T13:36:20.005Z', '2026-12-10T13:36:20.341Z') ON CONFLICT DO NOTHING;

-- TradingAccount (6)
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlo5be000cfqjnxm90y6lo', 'cmxhlo5be000afqjn3jhsao05', 'DEMO', 'USD', 1000000, false, '2026-12-10T13:35:50.763Z', '2026-12-10T13:35:50.763Z') ON CONFLICT DO NOTHING;
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlo5be000dfqjnjeqvq1hb', 'cmxhlo5be000afqjn3jhsao05', 'REAL', 'USD', 0, true, '2026-12-10T13:35:50.763Z', '2026-12-10T13:35:50.763Z') ON CONFLICT DO NOTHING;
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlo5ik000gfqjnzh9qk00u', 'cmxhlo5ij000efqjn6764iqoq', 'DEMO', 'USD', 994550, false, '2026-12-10T13:35:51.020Z', '2026-12-14T08:34:42.762Z') ON CONFLICT DO NOTHING;
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlo5ik000hfqjnmbfeodc7', 'cmxhlo5ij000efqjn6764iqoq', 'REAL', 'USD', 58200, false, '2026-12-10T13:35:51.020Z', '2026-12-10T13:49:11.313Z') ON CONFLICT DO NOTHING;
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlorvu000nfqmgf3qay0kc', 'cmxhlorvo000kfqmg0yve1cbk', 'DEMO', 'USD', 1004100, false, '2026-12-10T13:36:20.010Z', '2026-12-10T13:37:18.505Z') ON CONFLICT DO NOTHING;
INSERT INTO "TradingAccount" ("id", "userId", "mode", "currency", "balanceMinor", "locked", "createdAt", "updatedAt") VALUES ('cmxhlorvv000pfqmg7i42xul1', 'cmxhlorvo000kfqmg0yve1cbk', 'REAL', 'USD', 0, true, '2026-12-10T13:36:20.012Z', '2026-12-10T13:36:20.012Z') ON CONFLICT DO NOTHING;

-- Instrument (10)
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53o0000fqjn7w2fkcmz', 'BTC/USD', 'Bitcoin / US Dollar', 'CRYPTO', 'USD', 2, 100, 500000, 8200, '[60,180,300,600,1800]', 'kraken', 'BTC/USD', true, true, true, 1, '2026-12-10T13:35:50.484Z', '2026-12-10T13:48:01.416Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53r0001fqjnfryiuhpd', 'ETH/USD', 'Ethereum / US Dollar', 'CRYPTO', 'USD', 2, 100, 500000, 8400, '[60,180,300,600,1800]', 'kraken', 'ETH/USD', false, true, true, 2, '2026-12-10T13:35:50.488Z', '2026-12-10T13:35:50.488Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53t0002fqjnu9mhjb72', 'SOL/USD', 'Solana / US Dollar', 'CRYPTO', 'USD', 3, 100, 300000, 8500, '[60,180,300,600]', 'kraken', 'SOL/USD', false, true, true, 3, '2026-12-10T13:35:50.490Z', '2026-12-10T13:35:50.490Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53v0003fqjnau0xl2xn', 'XRP/USD', 'XRP / US Dollar', 'CRYPTO', 'USD', 4, 100, 300000, 8600, '[60,180,300,600]', 'kraken', 'XRP/USD', false, true, true, 4, '2026-12-10T13:35:50.491Z', '2026-12-10T13:35:50.491Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53w0004fqjnpq3yfdbs', 'EUR/USD', 'Euro / US Dollar', 'FOREX', 'USD', 5, 100, 200000, 8000, '[60,300,600,900]', 'twelvedata', 'EUR/USD', false, true, true, 5, '2026-12-10T13:35:50.493Z', '2026-12-10T13:35:50.493Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53x0005fqjnx894nwjr', 'GBP/USD', 'British Pound / US Dollar', 'FOREX', 'USD', 5, 100, 200000, 8100, '[60,300,600,900]', 'twelvedata', 'GBP/USD', false, true, true, 6, '2026-12-10T13:35:50.494Z', '2026-12-10T13:35:50.494Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo53z0006fqjneh8814sf', 'USD/JPY', 'US Dollar / Japanese Yen', 'FOREX', 'USD', 3, 100, 200000, 8100, '[60,300,600,900]', 'twelvedata', 'USD/JPY', false, true, true, 7, '2026-12-10T13:35:50.495Z', '2026-12-10T13:35:50.495Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo5400007fqjnlnqgmis4', 'XAU/USD', 'Gold / US Dollar', 'COMMODITY', 'USD', 2, 100, 300000, 8300, '[60,300,600,1800]', 'twelvedata', 'XAU/USD', false, true, true, 8, '2026-12-10T13:35:50.496Z', '2026-12-10T13:35:50.496Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo5410008fqjn92w7qtwv', 'US500', 'S&P 500 Index', 'INDEX', 'USD', 2, 100, 200000, 8000, '[60,300,600,1800]', 'twelvedata', 'SPX', false, true, true, 9, '2026-12-10T13:35:50.498Z', '2026-12-10T13:35:50.498Z') ON CONFLICT DO NOTHING;
INSERT INTO "Instrument" ("id", "symbol", "name", "assetClass", "quoteCurrency", "pricePrecision", "minStakeMinor", "maxStakeMinor", "payoutBps", "durationsSeconds", "dataSource", "providerSymbol", "realTradingEnabled", "demoEnabled", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES ('cmxhlo5420009fqjndt6j11fu', 'NAS100', 'Nasdaq 100 Index', 'INDEX', 'USD', 2, 100, 200000, 7900, '[60,300,600,1800]', 'twelvedata', 'NDX', false, true, true, 10, '2026-12-10T13:35:50.499Z', '2026-12-10T13:35:50.499Z') ON CONFLICT DO NOTHING;

-- SystemSetting (4)
INSERT INTO "SystemSetting" ("key", "value", "updatedBy", "updatedAt") VALUES ('demoStartingBalanceMinor', '1000000', 'cmxhlo5be000afqjn3jhsao05', '2026-12-10T13:35:51.027Z') ON CONFLICT DO NOTHING;
INSERT INTO "SystemSetting" ("key", "value", "updatedBy", "updatedAt") VALUES ('demoResetPerDay', '3', 'cmxhlo5be000afqjn3jhsao05', '2026-12-10T13:35:51.028Z') ON CONFLICT DO NOTHING;
INSERT INTO "SystemSetting" ("key", "value", "updatedBy", "updatedAt") VALUES ('minWithdrawalMinor', '2000', 'cmxhlo5be000afqjn3jhsao05', '2026-12-10T13:35:51.029Z') ON CONFLICT DO NOTHING;
INSERT INTO "SystemSetting" ("key", "value", "updatedBy", "updatedAt") VALUES ('maxOpenTradesPerUser', '10', 'cmxhlo5be000afqjn3jhsao05', '2026-12-10T13:35:51.031Z') ON CONFLICT DO NOTHING;

