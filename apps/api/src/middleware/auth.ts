import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db.js';
import { unauthorized, forbidden } from '../lib/errors.js';
import { verifyAccessToken } from '../services/tokens.js';
import type { AuthUser, Role } from '../types.js';

export const ACCESS_COOKIE = 'vela_at';
export const REFRESH_COOKIE = 'vela_rt';

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  const cookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[ACCESS_COOKIE];
  return cookie ?? null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractToken(req);
    if (!token) throw unauthorized();
    let payload: ReturnType<typeof verifyAccessToken>;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw unauthorized('TOKEN_INVALID', 'Session expired or invalid');
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, status: true, emailVerifiedAt: true },
    });
    if (!user) throw unauthorized('USER_NOT_FOUND');
    if (user.status !== 'ACTIVE') throw forbidden('ACCOUNT_NOT_ACTIVE', 'This account is not active');
    const session = await prisma.session.findUnique({ where: { id: payload.sid }, select: { revokedAt: true, expiresAt: true } });
    if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
      throw unauthorized('SESSION_REVOKED', 'This session has been signed out');
    }
    req.user = user as AuthUser;
    req.sessionId = payload.sid;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('FORBIDDEN', 'Insufficient permissions'));
    next();
  };
}

/** Real-money endpoints additionally require a verified email address. */
export function requireEmailVerified(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.emailVerifiedAt) return next(forbidden('EMAIL_NOT_VERIFIED', 'Verify your email address first'));
  next();
}
