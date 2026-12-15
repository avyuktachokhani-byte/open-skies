/**
 * The geocode service of this process, built from the environment on first use and kept for the
 * life of the process (on `globalThis`, so module reloads in development do not build a second).
 * With REDIS_URL / KV_URL the Nominatim slot, the per-IP counters and the Nominatim cache are
 * shared by every instance; without it each instance keeps its own.
 */
import { TtlCache } from './cache';
import {
  MemoryIpLimiter,
  MemoryNominatimGate,
  RedisIpLimiter,
  RedisNominatimGate,
  SYSTEM_CLOCK,
  type IpLimiter,
} from './limits';
import { NominatimClient } from './nominatim';
import { connectGeocodeRedis } from './redis';
import { serverGazetteerIndex } from './serverGazetteer';
import { IP_SEARCHES_PER_MINUTE, type GeocodeResponse, type GeocodeService } from './service';

/** Nominatim's policy allows one request per second; a little margin for clock skew between instances. */
export const NOMINATIM_INTERVAL_MS = 1_100;

/** Falls back to the per-process limiter whenever Redis cannot answer. */
class FallbackIpLimiter implements IpLimiter {
  constructor(
    private readonly primary: IpLimiter,
    private readonly fallback: IpLimiter,
  ) {}

  async allow(ip: string): Promise<boolean> {
    try {
      return await this.primary.allow(ip);
    } catch {
      return this.fallback.allow(ip);
    }
  }
}

export function createGeocodeService(env: Readonly<Record<string, string | undefined>> = process.env): GeocodeService {
  const redis = connectGeocodeRedis(env);
  const memoryGate = new MemoryNominatimGate(NOMINATIM_INTERVAL_MS);
  const gate =
    redis === null
      ? memoryGate
      : {
          // A process that cannot reach Redis still never exceeds the limit on its own.
          async acquire(maxWaitMs: number) {
            try {
              return await new RedisNominatimGate(redis, NOMINATIM_INTERVAL_MS).acquire(maxWaitMs);
            } catch {
              return memoryGate.acquire(maxWaitMs);
            }
          },
        };
  const memoryIp = new MemoryIpLimiter(IP_SEARCHES_PER_MINUTE);
  return {
    index: serverGazetteerIndex,
    nominatim: new NominatimClient({ fetch: (url, init) => fetch(url, init), gate, clock: SYSTEM_CLOCK, redis }),
    ipLimiter: redis === null ? memoryIp : new FallbackIpLimiter(new RedisIpLimiter(redis, IP_SEARCHES_PER_MINUTE), memoryIp),
    clock: SYSTEM_CLOCK,
    answers: new TtlCache<GeocodeResponse>(5_000),
  };
}

const GLOBAL_KEY = Symbol.for('open-skies.geocode.service');

export function getGeocodeService(): GeocodeService {
  const holder = globalThis as { [GLOBAL_KEY]?: GeocodeService };
  holder[GLOBAL_KEY] ??= createGeocodeService();
  return holder[GLOBAL_KEY];
}
