/**
 * The search's Redis connection (REDIS_URL or KV_URL, the same database as the rooms), used for
 * the deployment-wide Nominatim slot, per-IP counters and the shared Nominatim cache. Optional:
 * without it every instance limits and caches on its own.
 */
import Redis from 'ioredis';
import { isRedisTcpUrl } from '../redisRoomStore';
import type { GeocodeRedis } from './limits';

const ERROR_LOG_INTERVAL_MS = 60_000;

/** INCR, and a TTL for a key it has just created (atomic, works on every Redis version). */
const INCREMENT_SCRIPT = "local c = redis.call('INCR', KEYS[1]) if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end return c";

/** Wraps an ioredis client in the small interface the search uses. */
export function redisAdapter(client: Redis): GeocodeRedis {
  return {
    async setIfAbsent(key, value, ttlMs) {
      return (await client.set(key, value, 'PX', Math.max(1, Math.round(ttlMs)), 'NX')) === 'OK';
    },
    async ttlMs(key) {
      return client.pttl(key);
    },
    async increment(key, ttlMs) {
      return Number(await client.eval(INCREMENT_SCRIPT, 1, key, String(Math.max(1, Math.round(ttlMs)))));
    },
    async get(key) {
      return client.get(key);
    },
    async setWithTtl(key, value, ttlMs) {
      await client.set(key, value, 'PX', Math.max(1, Math.round(ttlMs)));
    },
  };
}

/** A client for the configured Redis, or null when none is configured (or the URL is not TCP). */
export function connectGeocodeRedis(env: Readonly<Record<string, string | undefined>> = process.env): GeocodeRedis | null {
  const url = (env.REDIS_URL || env.KV_URL || '').trim();
  if (!url || !isRedisTcpUrl(url)) {
    return null;
  }
  const client = new Redis(url, {
    connectTimeout: 3_000,
    commandTimeout: 1_500,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
  });
  let lastLog = 0;
  client.on('error', (error: Error) => {
    const now = Date.now();
    if (now - lastLog > ERROR_LOG_INTERVAL_MS) {
      lastLog = now;
      console.warn(`[open-skies] geocode redis: ${error.message}`);
    }
  });
  return redisAdapter(client);
}
