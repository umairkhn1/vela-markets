/**
 * Tiny cache/temporary-state abstraction.
 * Driver selection: REDIS_URL set -> Redis (multi-instance safe), otherwise in-memory.
 * The in-memory driver is correct for a single API process only; scale-out requires Redis.
 */
export interface CacheDriver {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
}

class MemoryDriver implements CacheDriver {
  private store = new Map<string, { v: string; exp: number }>();
  private sweep() {
    const now = Date.now();
    for (const [k, item] of this.store) if (item.exp <= now) this.store.delete(k);
  }
  async get(key: string) {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.exp <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return hit.v;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    if (this.store.size > 5000) this.sweep();
    this.store.set(key, { v: value, exp: Date.now() + ttlSeconds * 1000 });
  }
  async del(key: string) {
    this.store.delete(key);
  }
  async incr(key: string, ttlSeconds: number) {
    const current = Number((await this.get(key)) ?? 0) + 1;
    await this.set(key, String(current), ttlSeconds);
    return current;
  }
}

class RedisDriver implements CacheDriver {
  // Lazily created so the dependency is only required when actually configured.
  private client: any;
  constructor(url: string) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createClient } = require('ioredis');
    this.client = new createClient(url, { lazyConnect: false, maxRetriesPerRequest: 2 });
  }
  async get(key: string) {
    return (await this.client.get(key)) as string | null;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }
  async del(key: string) {
    await this.client.del(key);
  }
  async incr(key: string, ttlSeconds: number) {
    const n = (await this.client.incr(key)) as number;
    if (n === 1) await this.client.expire(key, ttlSeconds);
    return n;
  }
}

import { env } from '../env.js';

export const cache: CacheDriver = env.REDIS_URL ? new RedisDriver(env.REDIS_URL) : new MemoryDriver();
