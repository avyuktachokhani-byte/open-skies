/**
 * Rate limits of the place search:
 *  - `NominatimGate`: at most one request to OpenStreetMap Nominatim per `intervalMs` from the
 *    whole deployment (Nominatim's usage policy: an absolute maximum of 1 request per second).
 *    Shared through Redis when REDIS_URL / KV_URL is set (every instance takes the same slot),
 *    else per process.
 *  - `IpLimiter`: searches per client IP per minute (fixed one-minute windows).
 * Time and sleeping are injectable so tests are deterministic.
 */
import { TokenBucket } from '../rateLimit';

/** The few Redis operations the search needs (see ./redis.ts for the ioredis adapter). */
export interface GeocodeRedis {
  /** SET key value PX ttl NX; true when the key was set. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** Milliseconds the key has left (<= 0 when it has none or does not exist). */
  ttlMs(key: string): Promise<number>;
  /** INCR, giving a new key `ttlMs` to live; returns the new count. */
  increment(key: string, ttlMs: number): Promise<number>;
  get(key: string): Promise<string | null>;
  setWithTtl(key: string, value: string, ttlMs: number): Promise<void>;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const SYSTEM_CLOCK: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface NominatimGate {
  /**
   * Waits for the next free slot, at most `maxWaitMs`. Resolves true when the caller may send
   * one request now, false when no slot came free in time (the caller must not send).
   */
  acquire(maxWaitMs: number): Promise<boolean>;
}

/** One deployment-wide slot per interval, for a single process. */
export class MemoryNominatimGate implements NominatimGate {
  private nextFreeAt = 0;

  constructor(
    readonly intervalMs: number,
    private readonly clock: Clock = SYSTEM_CLOCK,
  ) {}

  async acquire(maxWaitMs: number): Promise<boolean> {
    const now = this.clock.now();
    const wait = Math.max(0, this.nextFreeAt - now);
    if (wait > maxWaitMs) {
      return false;
    }
    // Reserve the slot before sleeping, so callers queue up one interval apart.
    this.nextFreeAt = Math.max(now, this.nextFreeAt) + this.intervalMs;
    if (wait > 0) {
      await this.clock.sleep(wait);
    }
    return true;
  }
}

export const NOMINATIM_SLOT_KEY = 'os:geocode:nominatim-slot';

/** One slot per interval across every instance: a Redis key set with NX and a TTL of one interval. */
export class RedisNominatimGate implements NominatimGate {
  constructor(
    private readonly redis: GeocodeRedis,
    readonly intervalMs: number,
    private readonly clock: Clock = SYSTEM_CLOCK,
  ) {}

  async acquire(maxWaitMs: number): Promise<boolean> {
    const deadline = this.clock.now() + maxWaitMs;
    for (;;) {
      if (await this.redis.setIfAbsent(NOMINATIM_SLOT_KEY, String(this.clock.now()), this.intervalMs)) {
        return true;
      }
      const left = await this.redis.ttlMs(NOMINATIM_SLOT_KEY);
      const wait = Math.max(left, 20);
      if (this.clock.now() + wait > deadline) {
        return false;
      }
      await this.clock.sleep(wait);
    }
  }
}

export interface IpLimiter {
  /** Counts one search for `ip`; false when the IP is over its limit. */
  allow(ip: string): Promise<boolean>;
}

/** Per-process token buckets, at most `maxTracked` addresses (the oldest are forgotten first). */
export class MemoryIpLimiter implements IpLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    readonly perMinute: number,
    private readonly clock: Pick<Clock, 'now'> = SYSTEM_CLOCK,
    readonly maxTracked = 10_000,
  ) {}

  async allow(ip: string): Promise<boolean> {
    const now = this.clock.now();
    let bucket = this.buckets.get(ip);
    if (bucket === undefined) {
      bucket = new TokenBucket(this.perMinute / 60, this.perMinute, now);
      this.buckets.set(ip, bucket);
      if (this.buckets.size > this.maxTracked) {
        const oldest = this.buckets.keys().next().value;
        if (oldest !== undefined) {
          this.buckets.delete(oldest);
        }
      }
    }
    return bucket.take(now);
  }
}

/** Fixed one-minute windows counted in Redis, shared by every instance. */
export class RedisIpLimiter implements IpLimiter {
  constructor(
    private readonly redis: GeocodeRedis,
    readonly perMinute: number,
    private readonly clock: Pick<Clock, 'now'> = SYSTEM_CLOCK,
  ) {}

  async allow(ip: string): Promise<boolean> {
    const minute = Math.floor(this.clock.now() / 60_000);
    const count = await this.redis.increment(`os:geocode:ip:${ip}:${minute}`, 61_000);
    return count <= this.perMinute;
  }
}
