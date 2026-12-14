import type { NextFunction, Request, Response } from 'express';
import { cache } from './cache.js';
import { ApiError } from './errors.js';

/**
 * Fixed-window limiter backed by the cache driver, so it is shared across API
 * instances when REDIS_URL is configured.
 */
export function rateLimit(opts: { key: string; limit: number; windowSeconds: number; byEmail?: boolean }) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const email = opts.byEmail ? String((req.body as { email?: string })?.email ?? '') : '';
      const bucket = `${opts.key}:${req.ip ?? 'unknown'}:${email}`;
      const count = await cache.incr(bucket, opts.windowSeconds);
      if (count > opts.limit) {
        throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.');
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}
