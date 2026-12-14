import 'dotenv/config';
import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : v.toLowerCase() === 'true' || v === '1'));

const int = (def: number, min = 0) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number(v)))
    .pipe(z.number().int().min(min));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(4000, 1),
  APP_URL: z.string().default('http://localhost:3000'),
  API_URL: z.string().default('http://localhost:4000'),
  DATABASE_URL: z.string().default("file:./dev.db"),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_ACCESS_TTL: int(900, 60),
  REFRESH_TTL_DAYS: int(30, 1),

  // Safety switches. Default false — real money is off unless explicitly enabled
  // by an operator who has completed the compliance programme in docs/COMPLIANCE.md.
  REAL_TRADING_ENABLED: bool(false),
  REAL_DEPOSITS_ENABLED: bool(false),
  REAL_WITHDRAWALS_ENABLED: bool(false),

  KRAKEN_ENABLED: bool(true),
  TWELVEDATA_API_KEY: z.string().optional().default(''),
  MARKET_POLL_MS: int(10000, 3000),

  // Set on serverless hosts (Vercel, Lambda): background intervals are skipped and
  // settlement runs lazily on read plus via the /api/cron/tick endpoint.
  SERVERLESS: bool(false),
  CRON_SECRET: z.string().optional(),
  PAYMENTS_PROVIDER: z.string().default('sandbox'),
  SANDBOX_WEBHOOK_SECRET: z.string().min(8).default('whsec_dev_only_change_me'),
  SANDBOX_MIN_DEPOSIT_MINOR: int(1000, 1),
  SANDBOX_MAX_DEPOSIT_MINOR: int(500000, 1),

  DEMO_STARTING_BALANCE_MINOR: int(1000000, 0),

  REDIS_URL: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:\n' + parsed.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

if (isProd) {
  const weak = ['dev-only-secret-please-change-0123456789', 'change-me'];
  if (weak.includes(env.JWT_SECRET)) {
    throw new Error('Refusing to start in production with the development JWT_SECRET. Set a strong secret.');
  }
  if (env.SANDBOX_WEBHOOK_SECRET === 'whsec_dev_only_change_me') {
    throw new Error('Refusing to start in production with the default webhook secret.');
  }
}
