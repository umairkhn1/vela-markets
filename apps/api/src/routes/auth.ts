import { Router, type Response } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { prisma } from '../db.js';
import { env, isProd } from '../env.js';
import { ApiError, badRequest, conflict, unauthorized, forbidden } from '../lib/errors.js';
import { hashPassword, verifyPassword, randomToken, sha256 } from '../lib/crypto.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, ACCESS_COOKIE, REFRESH_COOKIE } from '../middleware/auth.js';
import { issueSession, rotateSession, signAccessToken, verifyAccessToken } from '../services/tokens.js';
import { ensureAccounts } from '../services/accounts.js';
import { sendMail, verifyEmailBody, resetPasswordBody } from '../lib/mailer.js';
import { audit } from '../lib/audit.js';
import { log } from '../lib/logger.js';
import { rateLimit } from '../lib/rateLimit.js';
import { isJurisdictionEligible } from '../services/compliance.js';

export const authRouter = Router();

const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), 'Include at least one letter and one number');

const emailSchema = z.string().email().max(254).transform((v) => v.trim().toLowerCase());

function setAuthCookies(res: Response, pair: { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date }) {
  const base = { httpOnly: true, sameSite: 'lax' as const, secure: isProd, path: '/' };
  res.cookie(ACCESS_COOKIE, pair.accessToken, { ...base, expires: pair.accessExpiresAt });
  res.cookie(REFRESH_COOKIE, pair.refreshToken, { ...base, expires: pair.refreshExpiresAt });
}

function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { path: '/' });
  res.clearCookie(REFRESH_COOKIE, { path: '/' });
}

const signEmailToken = (userId: string, purpose: 'verify' | 'reset', ttl: jwt.SignOptions['expiresIn']) =>
  jwt.sign({ sub: userId, typ: purpose }, env.JWT_SECRET, { expiresIn: ttl, issuer: 'vela-markets' });

function readEmailToken(token: string, purpose: 'verify' | 'reset') {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { issuer: 'vela-markets' }) as jwt.JwtPayload;
    if (payload.typ !== purpose) throw new Error('wrong type');
    return payload.sub as string;
  } catch {
    throw badRequest('TOKEN_INVALID', 'This link is invalid or has expired');
  }
}

authRouter.post(
  '/register',
  rateLimit({ key: 'register-ip', limit: 20, windowSeconds: 3600 }),
  rateLimit({ key: 'register-email', limit: 3, windowSeconds: 3600, byEmail: true }),
  validate(
    z.object({
      email: emailSchema,
      password: passwordSchema,
      firstName: z.string().min(1).max(60).optional(),
      lastName: z.string().min(1).max(60).optional(),
      country: z.string().length(2).toUpperCase().optional(),
      acceptTerms: z.literal(true),
    }),
  ),
  async (req, res, next) => {
    try {
      const { email, password, firstName, lastName, country } = req.body as {
        email: string;
        password: string;
        firstName?: string;
        lastName?: string;
        country?: string;
      };

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) throw conflict('EMAIL_IN_USE', 'An account with this email already exists');

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword(password),
          profile: { create: { firstName, lastName, country } },
        },
      });
      await ensureAccounts(user.id);

      const token = signEmailToken(user.id, 'verify', '24h');
      await sendMail(
        email,
        'verify_email',
        'Confirm your Vela Markets email',
        verifyEmailBody(firstName ?? 'there', `${env.APP_URL}/verify-email?token=${token}`),
      );
      await audit({ actorId: user.id, action: 'user.registered', targetType: 'user', targetId: user.id, ip: req.ip });
      await prisma.loginEvent.create({ data: { userId: user.id, email, ip: req.ip, userAgent: req.header('user-agent')?.slice(0, 250), success: true, reason: 'register' } });

      res.status(201).json({
        user: { id: user.id, email: user.email, role: user.role, emailVerified: false },
        // dev convenience: surfaces the verification link without an email provider
        ...(isProd ? {} : { devVerifyToken: token }),
      });
    } catch (e) {
      next(e);
    }
  },
);

authRouter.post('/verify-email', validate(z.object({ token: z.string().min(10) })), async (req, res, next) => {
  try {
    const userId = readEmailToken((req.body as { token: string }).token, 'verify');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw badRequest('TOKEN_INVALID', 'This link is invalid');
    if (!user.emailVerifiedAt) {
      await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
      await audit({ actorId: user.id, action: 'user.email_verified', targetType: 'user', targetId: user.id });
    }
    res.json({ ok: true, emailVerified: true });
  } catch (e) {
    next(e);
  }
});

authRouter.post(
  '/resend-verification',
  rateLimit({ key: 'resend-verify', limit: 3, windowSeconds: 900 }),
  validate(z.object({ email: emailSchema })),
  async (req, res, next) => {
    try {
      const { email } = req.body as { email: string };
      const user = await prisma.user.findUnique({ where: { email } });
      if (user && !user.emailVerifiedAt) {
        const token = signEmailToken(user.id, 'verify', '24h');
        await sendMail(email, 'verify_email', 'Confirm your Vela Markets email', verifyEmailBody(user.email, `${env.APP_URL}/verify-email?token=${token}`));
      }
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);

authRouter.post(
  '/login',
  rateLimit({ key: 'login-ip', limit: 40, windowSeconds: 300 }),
  rateLimit({ key: 'login-email', limit: 12, windowSeconds: 300, byEmail: true }),
  validate(z.object({ email: emailSchema, password: z.string().min(1).max(128), totp: z.string().regex(/^\d{6}$/).optional() })),
  async (req, res, next) => {
    try {
      const { email, password, totp } = req.body as { email: string; password: string; totp?: string };
      const user = await prisma.user.findUnique({ where: { email } });
      const fail = async (reason: string) => {
        if (user) {
          await prisma.loginEvent.create({ data: { userId: user.id, email, ip: req.ip, userAgent: req.header('user-agent')?.slice(0, 250), success: false, reason } });
          const count = user.failedLoginCount + 1;
          await prisma.user.update({
            where: { id: user.id },
            data: { failedLoginCount: count, lockedUntil: count >= 8 ? new Date(Date.now() + 15 * 60_000) : null },
          });
        }
        throw unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect');
      };

      if (!user) {
        // constant-ish work factor to avoid a trivial user-enumeration oracle
        await hashPassword(password);
        throw unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        throw new ApiError(423, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again in a few minutes.');
      }
      if (user.status !== 'ACTIVE') throw forbidden('ACCOUNT_NOT_ACTIVE', 'This account is not active');

      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) await fail('bad_password');

      if (user.twoFactorEnabledAt && user.twoFactorSecret) {
        if (!totp) throw new ApiError(401, 'TOTP_REQUIRED', 'Enter your authenticator code');
        if (!authenticator.check(totp, user.twoFactorSecret)) {
          await prisma.loginEvent.create({ data: { userId: user.id, email, ip: req.ip, success: false, reason: 'bad_totp' } });
          throw unauthorized('TOTP_INVALID', 'That code is not valid');
        }
      }

      await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
      const pair = await issueSession({ id: user.id, email: user.email, role: user.role as never }, { ip: req.ip, userAgent: req.header('user-agent') });
      setAuthCookies(res, pair);
      await prisma.loginEvent.create({ data: { userId: user.id, email, ip: req.ip, userAgent: req.header('user-agent')?.slice(0, 250), success: true, reason: 'password' } });
      await audit({ actorId: user.id, action: 'auth.login', targetType: 'session', targetId: pair.sessionId, ip: req.ip });

      res.json({
        user: { id: user.id, email: user.email, role: user.role, emailVerified: Boolean(user.emailVerifiedAt), twoFactorEnabled: Boolean(user.twoFactorEnabledAt) },
        accessToken: pair.accessToken,
        expiresAt: pair.accessExpiresAt,
      });
    } catch (e) {
      next(e);
    }
  },
);

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = (req as typeof req & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
    if (!token) throw unauthorized('NO_REFRESH_TOKEN');
    const pair = await rotateSession(token, { ip: req.ip, userAgent: req.header('user-agent') });
    if (!pair) {
      clearAuthCookies(res);
      throw unauthorized('REFRESH_INVALID', 'Please sign in again');
    }
    setAuthCookies(res, pair);
    res.json({ accessToken: pair.accessToken, expiresAt: pair.accessExpiresAt });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const cookie = (req as typeof req & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
    if (cookie) await prisma.session.updateMany({ where: { refreshTokenHash: sha256(cookie) }, data: { revokedAt: new Date() } });
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

authRouter.post(
  '/forgot-password',
  rateLimit({ key: 'forgot', limit: 3, windowSeconds: 900 }),
  validate(z.object({ email: emailSchema })),
  async (req, res, next) => {
    try {
      const { email } = req.body as { email: string };
      const user = await prisma.user.findUnique({ where: { email } });
      // Always the same response — no account enumeration.
      if (user) {
        const token = randomToken(32);
        await prisma.passwordResetToken.create({
          data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) },
        });
        await sendMail(email, 'reset_password', 'Reset your Vela Markets password', resetPasswordBody(user.email, `${env.APP_URL}/reset-password?token=${token}`));
      }
      res.json({ ok: true, message: 'If that email exists, a reset link is on its way.' });
    } catch (e) {
      next(e);
    }
  },
);

authRouter.post(
  '/reset-password',
  rateLimit({ key: 'reset', limit: 10, windowSeconds: 900 }),
  validate(z.object({ token: z.string().min(10), password: passwordSchema })),
  async (req, res, next) => {
    try {
      const { token, password } = req.body as { token: string; password: string };
      const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
      if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
        throw badRequest('TOKEN_INVALID', 'This reset link is invalid or has expired');
      }
      await prisma.$transaction([
        prisma.user.update({ where: { id: record.userId }, data: { passwordHash: await hashPassword(password), failedLoginCount: 0, lockedUntil: null } }),
        prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
        prisma.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      ]);
      await audit({ actorId: record.userId, action: 'auth.password_reset', targetType: 'user', targetId: record.userId });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { profile: true },
    });
    if (!user) throw unauthorized();
    await ensureAccounts(user.id);
    const accounts = await prisma.tradingAccount.findMany({ where: { userId: user.id } });
    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        emailVerified: Boolean(user.emailVerifiedAt),
        twoFactorEnabled: Boolean(user.twoFactorEnabledAt),
        createdAt: user.createdAt,
        profile: user.profile,
      },
      accounts: accounts.map((a) => ({ id: a.id, mode: a.mode, currency: a.currency, balanceMinor: a.balanceMinor, locked: a.locked })),
      gates: {
        realTrading: env.REAL_TRADING_ENABLED,
        realDeposits: env.REAL_DEPOSITS_ENABLED,
        realWithdrawals: env.REAL_WITHDRAWALS_ENABLED,
      },
      jurisdiction: { country: user.profile?.country ?? null, eligible: isJurisdictionEligible(user.profile?.country) },
    });
  } catch (e) {
    next(e);
  }
});

authRouter.post(
  '/change-password',
  requireAuth,
  validate(z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema })),
  async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
      const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
      if (!user) throw unauthorized();
      if (!(await verifyPassword(currentPassword, user.passwordHash))) {
        throw unauthorized('INVALID_CREDENTIALS', 'Current password is incorrect');
      }
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } });
      // keep the current session, drop every other one
      await prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: req.sessionId } },
        data: { revokedAt: new Date() },
      });
      await audit({ actorId: user.id, action: 'auth.password_changed', targetType: 'user', targetId: user.id, ip: req.ip });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);

// ---- Two-factor authentication ----

authRouter.post('/2fa/setup', requireAuth, async (req, res, next) => {
  try {
    const secret = authenticator.generateSecret();
    await prisma.user.update({ where: { id: req.user!.id }, data: { twoFactorSecret: secret, twoFactorEnabledAt: null } });
    const otpauth = authenticator.keyuri(req.user!.email, 'Vela Markets', secret);
    const qr = await QRCode.toDataURL(otpauth);
    res.json({ secret, otpauth, qrDataUrl: qr });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/2fa/enable', requireAuth, validate(z.object({ code: z.string().regex(/^\d{6}$/) })), async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user?.twoFactorSecret) throw badRequest('TOTP_NOT_SETUP', 'Start 2FA setup first');
    if (!authenticator.check((req.body as { code: string }).code, user.twoFactorSecret)) {
      throw badRequest('TOTP_INVALID', 'That code is not valid');
    }
    await prisma.user.update({ where: { id: user.id }, data: { twoFactorEnabledAt: new Date() } });
    await audit({ actorId: user.id, action: 'auth.2fa_enabled', targetType: 'user', targetId: user.id });
    res.json({ ok: true, twoFactorEnabled: true });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/2fa/disable', requireAuth, validate(z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) })), async (req, res, next) => {
  try {
    const { password, code } = req.body as { password: string; code: string };
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw unauthorized();
    if (!(await verifyPassword(password, user.passwordHash))) throw unauthorized('INVALID_CREDENTIALS', 'Password is incorrect');
    if (!user.twoFactorSecret || !authenticator.check(code, user.twoFactorSecret)) throw badRequest('TOTP_INVALID', 'That code is not valid');
    await prisma.user.update({ where: { id: user.id }, data: { twoFactorEnabledAt: null, twoFactorSecret: null } });
    await audit({ actorId: user.id, action: 'auth.2fa_disabled', targetType: 'user', targetId: user.id });
    res.json({ ok: true, twoFactorEnabled: false });
  } catch (e) {
    next(e);
  }
});

// ---- Sessions & login history ----

authRouter.get('/sessions', requireAuth, async (req, res, next) => {
  try {
    const sessions = await prisma.session.findMany({ where: { userId: req.user!.id }, orderBy: { lastUsedAt: 'desc' }, take: 50 });
    res.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        ip: s.ip,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        expiresAt: s.expiresAt,
        revoked: Boolean(s.revokedAt),
        current: s.id === req.sessionId,
      })),
    });
  } catch (e) {
    next(e);
  }
});

authRouter.delete('/sessions/:id', requireAuth, async (req, res, next) => {
  try {
    const result = await prisma.session.updateMany({
      where: { id: req.params.id, userId: req.user!.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) throw badRequest('SESSION_NOT_FOUND', 'Session not found');
    await audit({ actorId: req.user!.id, action: 'auth.session_revoked', targetType: 'session', targetId: req.params.id });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/sessions/revoke-all', requireAuth, async (req, res, next) => {
  try {
    await prisma.session.updateMany({ where: { userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: req.user!.id, action: 'auth.all_sessions_revoked', targetType: 'user', targetId: req.user!.id });
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

authRouter.get('/login-history', requireAuth, async (req, res, next) => {
  try {
    const events = await prisma.loginEvent.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 30 });
    res.json({ events });
  } catch (e) {
    next(e);
  }
});

/** Dev-only mailbox so verification/reset links are testable without an ESP. */
authRouter.get('/dev/mailbox', async (req, res, next) => {
  try {
    if (isProd) throw forbidden('NOT_AVAILABLE', 'Not available');
    const to = String(req.query.to ?? '');
    const rows = await prisma.outboxMessage.findMany({
      where: to ? { to } : {},
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    res.json({ messages: rows });
  } catch (e) {
    next(e);
  }
});

/** Short-lived token for the market data WebSocket (browsers cannot set WS headers). */
authRouter.post('/stream-token', requireAuth, (req, res) => {
  const token = jwt.sign({ sub: req.user!.id, typ: 'stream' }, env.JWT_SECRET, { expiresIn: '5m', issuer: 'vela-markets' });
  res.json({ token, url: `${env.API_URL.replace(/^http/, 'ws')}/ws?token=${token}` });
});

export { signAccessToken, verifyAccessToken, log };
