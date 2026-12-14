import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { env, isProd } from '../env.js';
import { ApiError } from '../lib/errors.js';

/** Request id + structured access log. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  req.requestId = req.header('x-request-id') ?? crypto.randomUUID();
  res.setHeader('x-request-id', req.requestId);
  next();
}

/**
 * CSRF defence for cookie-authenticated mutations:
 *  - state-changing requests must be JSON (blocks simple form posts)
 *  - the Origin header, when present, must match the configured app origin
 * Bearer-token clients (no cookies) are unaffected.
 */
export function originGuard(req: Request, _res: Response, next: NextFunction) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (req.path.startsWith('/api/webhooks')) return next(); // provider callbacks are signature-verified
  const origin = req.header('origin');
  if (origin) {
    const allowed = [env.APP_URL, env.APP_URL.replace('localhost', '127.0.0.1')];
    if (!allowed.includes(origin) && !(isProd === false && origin.includes('localhost'))) {
      return next(new ApiError(403, 'BAD_ORIGIN', 'Request origin is not allowed'));
    }
  }
  const usesCookies = Boolean((req as Request & { cookies?: Record<string, string> }).cookies?.vela_at);
  if (usesCookies) {
    const ct = req.header('content-type') ?? '';
    if (req.method !== 'DELETE' && !ct.includes('application/json')) {
      return next(new ApiError(415, 'JSON_REQUIRED', 'Cookie-authenticated writes must be sent as application/json'));
    }
  }
  next();
}
