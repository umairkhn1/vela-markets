import express, { type Request } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, isProd } from './env.js';
import { prisma } from './db.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { requestContext, originGuard } from './middleware/security.js';
import { authRouter } from './routes/auth.js';
import { marketsRouter } from './routes/markets.js';
import { cronRouter } from './routes/cron.js';
import { tradesRouter } from './routes/trades.js';
import { walletRouter } from './routes/wallet.js';
import { kycRouter } from './routes/kyc.js';
import { adminRouter } from './routes/admin.js';
import { webhooksRouter } from './routes/webhooks.js';
import { accountRouter } from './routes/account.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(
    cors({
      origin: [env.APP_URL, env.APP_URL.replace('localhost', '127.0.0.1')],
      credentials: true,
    }),
  );
  app.use(requestContext);
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(originGuard);

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ok: true, env: env.NODE_ENV, time: new Date().toISOString() });
    } catch (e) {
      res.status(503).json({ ok: false, error: String(e) });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/markets', marketsRouter);
app.use('/api/cron', cronRouter);
  app.use('/api/trades', tradesRouter);
  app.use('/api/wallet', walletRouter);
  app.use('/api/kyc', kycRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/webhooks', webhooksRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  // eslint-disable-next-line no-console
  if (isProd) console.log('[vela] production mode: real-money gates =',
    { trading: env.REAL_TRADING_ENABLED, deposits: env.REAL_DEPOSITS_ENABLED, withdrawals: env.REAL_WITHDRAWALS_ENABLED });

  return app;
}
