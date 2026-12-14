import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../env.js';

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}
export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export function signPayload(payload: string, secret = env.SANDBOX_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/** Constant-time comparison, safe against length leaks. */
export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function verifyWebhookSignature(rawBody: string, signature: string, secret = env.SANDBOX_WEBHOOK_SECRET) {
  if (!signature) return false;
  return safeEqual(signPayload(rawBody, secret), signature.replace(/^sha256=/, ''));
}
