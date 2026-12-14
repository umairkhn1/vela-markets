import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import { prisma } from '../db.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import type { AuthUser } from '../types.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export function signAccessToken(user: Pick<AuthUser, 'id' | 'email' | 'role'>, sessionId: string) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role, sid: sessionId, typ: 'access' }, env.JWT_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL,
    issuer: 'vela-markets',
  });
}

export function verifyAccessToken(token: string) {
  const payload = jwt.verify(token, env.JWT_SECRET, { issuer: 'vela-markets' }) as jwt.JwtPayload;
  if (payload.typ !== 'access') throw new Error('WRONG_TOKEN_TYPE');
  return payload as jwt.JwtPayload & { sub: string; email: string; role: string; sid: string };
}

export async function issueSession(
  user: Pick<AuthUser, 'id' | 'email' | 'role'>,
  meta: { ip?: string; userAgent?: string },
): Promise<TokenPair> {
  const refreshToken = randomToken(48);
  const refreshExpiresAt = new Date(Date.now() + env.REFRESH_TTL_DAYS * 86400_000);
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash: sha256(refreshToken),
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 250),
      expiresAt: refreshExpiresAt,
    },
  });
  const accessToken = signAccessToken(user, session.id);
  return {
    accessToken,
    refreshToken,
    sessionId: session.id,
    accessExpiresAt: new Date(Date.now() + env.JWT_ACCESS_TTL * 1000),
    refreshExpiresAt,
  };
}

/** Rotating refresh: the presented token is revoked and replaced. Reuse of a rotated
 *  token is treated as theft and revokes every session for that user. */
export async function rotateSession(refreshToken: string, meta: { ip?: string; userAgent?: string }) {
  const hash = sha256(refreshToken);
  const session = await prisma.session.findUnique({ where: { refreshTokenHash: hash }, include: { user: true } });
  if (!session) return null;
  if (session.revokedAt) {
    await prisma.session.updateMany({ where: { userId: session.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return null;
  }
  if (session.expiresAt.getTime() < Date.now()) return null;
  const user = session.user;
  await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  return issueSession({ id: user.id, email: user.email, role: user.role as AuthUser['role'] }, meta);
}
