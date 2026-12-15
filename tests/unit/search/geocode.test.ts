import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANDMARK_PLACES } from '@/data/gazetteer/landmarkPlaces';
import { GazetteerIndex } from '@/data/gazetteer/search';
import type { GazetteerCity } from '@/data/gazetteer/types';
import { TtlCache } from '@/server/geocode/cache';
import {
  MemoryIpLimiter,
  MemoryNominatimGate,
  NOMINATIM_SLOT_KEY,
  RedisIpLimiter,
  RedisNominatimGate,
  SYSTEM_CLOCK,
  type Clock,
} from '@/server/geocode/limits';
import { NOMINATIM_USER_AGENT, NominatimClient, nominatimResult, type FetchLike } from '@/server/geocode/nominatim';
import { redisAdapter } from '@/server/geocode/redis';
import {
  handleGeocode,
  IP_SEARCHES_PER_MINUTE,
  NOTE_BUSY,
  NOTE_UNAVAILABLE,
  type GeocodeError,
  type GeocodeResponse,
  type GeocodeService,
} from '@/server/geocode/service';
import { redisServerAvailable, startRedis, type RedisHandle } from '../../integration/harness';

class FakeClock implements Clock {
  constructor(public t = 1_000_000) {}
  now = () => this.t;
  sleep = async (ms: number) => {
    this.t += ms;
  };
}

function city(id: number, name: string, population: number, latDeg: number, lonDeg: number): GazetteerCity {
  return { kind: 'city', id: `g${id}`, name, altNames: [], countryCode: 'GB', country: 'United Kingdom', region: 'England', latDeg, lonDeg, population, rank: 'capital' };
}

const INDEX = new GazetteerIndex([...LANDMARK_PLACES, city(2643743, 'London', 8_961_989, 51.50853, -0.12574)]);

const DOWNING_STREET = [
  {
    place_id: 1,
    osm_type: 'way',
    osm_id: 123,
    lat: '51.5033635',
    lon: '-0.1276248',
    name: '10 Downing Street',
    display_name: '10 Downing Street, Westminster, London, SW1A 2AA, United Kingdom',
  },
];

interface FakeNominatim {
  fetch: FetchLike;
  calls: { url: string; headers: Record<string, string>; at: number }[];
}

function fakeNominatim(clock: FakeClock, reply: (url: string) => Promise<Response> | Response): FakeNominatim {
  const calls: FakeNominatim['calls'] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, at: clock.now() });
      return reply(url);
    },
  };
}

function service(clock: FakeClock, nominatim: FakeNominatim | null, perMinute = IP_SEARCHES_PER_MINUTE): GeocodeService {
  return {
    index: () => INDEX,
    nominatim:
      nominatim === null ? null : new NominatimClient({ fetch: nominatim.fetch, gate: new MemoryNominatimGate(1_100, clock), clock, redis: null }),
    ipLimiter: new MemoryIpLimiter(perMinute, clock),
    clock,
    answers: new TtlCache<GeocodeResponse>(100),
  };
}

function query(q: string, extra: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({ q, ...extra });
}

function ok(body: GeocodeResponse | GeocodeError): GeocodeResponse {
  if ('error' in body) {
    throw new Error(`expected results, got ${body.error.code}`);
  }
  return body;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('GET /api/geocode input validation', () => {
  const clock = new FakeClock();
  const svc = service(clock, null);

  it.each([
    ['missing q', new URLSearchParams()],
    ['blank q', query('   ')],
    ['too long', query('x'.repeat(121))],
    ['control characters', query('par\u0000is')],
    ['limit too high', query('paris', { limit: '50' })],
    ['limit not a number', query('paris', { limit: 'lots' })],
    ['two queries', new URLSearchParams([['q', 'a'], ['q', 'b']])],
  ])('rejects %s with 400 bad-query, not cached', async (_name, params) => {
    const reply = await handleGeocode(params, '1.2.3.4', svc);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ error: { code: 'bad-query' } });
    expect(reply.headers['Cache-Control']).toBe('no-store');
  });

  it('accepts 120 characters and a limit of 10', async () => {
    const reply = await handleGeocode(query('a'.repeat(120), { limit: '10' }), '1.2.3.4', svc);
    expect(reply.status).toBe(200);
  });
});

describe('GET /api/geocode answers', () => {
  it('parses coordinates locally without any outside request', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => json([]));
    const reply = await handleGeocode(query('48.8584, 2.2945'), '1.2.3.4', service(clock, nominatim));
    const body = ok(reply.body);
    expect(body.results).toEqual([expect.objectContaining({ kind: 'coordinates', latDeg: 48.8584, lonDeg: 2.2945 })]);
    expect(body.nominatim).toBe('not-needed');
    expect(nominatim.calls).toHaveLength(0);
  });

  it('answers place names from the gazetteer alone, cacheably', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => json([]));
    const reply = await handleGeocode(query('eiffel'), '1.2.3.4', service(clock, nominatim));
    const body = ok(reply.body);
    expect(body.results[0]).toMatchObject({ id: 'eiffel-tower', kind: 'landmark', source: 'gazetteer' });
    expect(body.nominatim).toBe('not-needed');
    expect(body.message).toBeNull();
    expect(nominatim.calls).toHaveLength(0);
    expect(reply.headers['Cache-Control']).toMatch(/s-maxage=86400/);
  });

  it('asks Nominatim for an address, identified, and lists the address first with its credit', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => json(DOWNING_STREET));
    const body = ok((await handleGeocode(query('10 Downing Street, London'), '1.2.3.4', service(clock, nominatim))).body);
    expect(nominatim.calls).toHaveLength(1);
    const call = nominatim.calls[0];
    expect(call.url).toMatch(/^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
    expect(new URL(call.url).searchParams.get('q')).toBe('10 downing street, london');
    expect(new URL(call.url).searchParams.get('format')).toBe('jsonv2');
    expect(call.headers['User-Agent']).toBe(NOMINATIM_USER_AGENT);
    expect(call.headers['User-Agent']).not.toMatch(/@/);
    expect(body.nominatim).toBe('used');
    expect(body.results[0]).toMatchObject({ kind: 'address', source: 'nominatim', name: '10 Downing Street', id: 'osm:way:123' });
    expect(body.results[0].detail).toBe('Westminster, London, SW1A 2AA, United Kingdom');
    expect(body.attribution.join(' ')).toMatch(/OpenStreetMap contributors/);
  });

  it('falls back to Nominatim when the gazetteer has nothing, and says "No places found" when neither has', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => json([]));
    const svc = service(clock, nominatim);
    const body = ok((await handleGeocode(query('qwxzzv'), '1.2.3.4', svc)).body);
    expect(body.results).toEqual([]);
    expect(body.message).toBe('No places found for “qwxzzv”.');
    expect(body.note).toBeNull();
    expect(nominatim.calls).toHaveLength(1);
    // Asked once: the answer is cached (also across spelling of case and spaces).
    await handleGeocode(query('  QWXZZV '), '1.2.3.4', svc);
    expect(nominatim.calls).toHaveLength(1);
  });

  it('serves the gazetteer with a note when Nominatim is down, and does not cache that', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => Promise.reject(new TypeError('fetch failed')));
    const svc = service(clock, nominatim);
    // Address-like (two commas), and the gazetteer knows the first part.
    const reply = await handleGeocode(query('London, England, UK'), '1.2.3.4', svc);
    const body = ok(reply.body);
    expect(body.nominatim).toBe('unavailable');
    expect(body.note).toBe(NOTE_UNAVAILABLE);
    expect(body.results.map((r) => r.name)).toContain('London');
    expect(reply.headers['Cache-Control']).toMatch(/s-maxage=60/);

    const nothing = ok((await handleGeocode(query('qwxzzv'), '1.2.3.4', svc)).body);
    expect(nothing.message).toBe('No places found for “qwxzzv”.');
    expect(nothing.note).toBe(NOTE_UNAVAILABLE);

    clock.t += 5_000;
    await handleGeocode(query('qwxzzv'), '1.2.3.4', svc);
    expect(nominatim.calls).toHaveLength(3);
  });

  it('treats an HTTP error or a malformed reply from Nominatim as unavailable', async () => {
    const clock = new FakeClock();
    const failing = fakeNominatim(clock, () => json({ error: 'overloaded' }, 503));
    expect(ok((await handleGeocode(query('qwxzzv'), '1.2.3.4', service(clock, failing))).body).nominatim).toBe('unavailable');
    const malformed = fakeNominatim(clock, () => json({ not: 'a list' }));
    expect(ok((await handleGeocode(query('qwxzzv'), '1.2.3.4', service(clock, malformed))).body).nominatim).toBe('unavailable');
  });

  it('drops malformed entries of a Nominatim reply', () => {
    expect(nominatimResult({ lat: '91', lon: '0', display_name: 'x' })).toBeNull();
    expect(nominatimResult({ lat: 'abc', lon: '0', display_name: 'x' })).toBeNull();
    expect(nominatimResult({ lat: '1', lon: '2', display_name: 'Somewhere, Country' })).toMatchObject({ name: 'Somewhere', detail: 'Country' });
  });
});

describe('Nominatim is never asked more than once a second', () => {
  it('spaces requests from concurrent searches one interval apart', async () => {
    // Real time with a short interval: the gate's sleeping and the fetches interleave for real.
    const intervalMs = 120;
    const calls: number[] = [];
    const fetchLike: FetchLike = async () => {
      calls.push(Date.now());
      return json([]);
    };
    const svc: GeocodeService = {
      ...service(new FakeClock(), null),
      clock: SYSTEM_CLOCK,
      nominatim: new NominatimClient({ fetch: fetchLike, gate: new MemoryNominatimGate(intervalMs), clock: SYSTEM_CLOCK, redis: null }),
    };
    await Promise.all(['aaqq', 'bbqq', 'ccqq', 'ddqq'].map((q) => handleGeocode(query(q), '1.2.3.4', svc)));
    calls.sort((a, b) => a - b);
    expect(calls).toHaveLength(4);
    for (let i = 1; i < calls.length; i++) {
      expect(calls[i] - calls[i - 1]).toBeGreaterThanOrEqual(intervalMs - 5);
    }
  });

  it('gives up with a note when the wait for a slot would be too long', async () => {
    const clock = new FakeClock();
    const nominatim = fakeNominatim(clock, () => json([]));
    const gate = new MemoryNominatimGate(1_100, clock);
    // Four slots already reserved: the next is 4.4 s away, beyond the 2.5 s the search waits.
    for (let i = 0; i < 4; i++) {
      await gate.acquire(10_000);
    }
    clock.t -= 3 * 1_100;
    const svc: GeocodeService = {
      ...service(clock, null),
      nominatim: new NominatimClient({ fetch: nominatim.fetch, gate, clock, redis: null }),
    };
    const body = ok((await handleGeocode(query('qwxzzv'), '1.2.3.4', svc)).body);
    expect(body.nominatim).toBe('busy');
    expect(body.note).toBe(NOTE_BUSY);
    expect(nominatim.calls).toHaveLength(0);
  });
});

describe('per-IP rate limit', () => {
  it('allows 30 searches a minute per address, then answers 429 with Retry-After', async () => {
    const clock = new FakeClock();
    const svc = service(clock, null);
    for (let i = 0; i < IP_SEARCHES_PER_MINUTE; i++) {
      expect((await handleGeocode(query(`paris ${i}`), '9.9.9.9', svc)).status).toBe(200);
    }
    const limited = await handleGeocode(query('paris'), '9.9.9.9', svc);
    expect(limited.status).toBe(429);
    expect(limited.headers['Retry-After']).toBe('60');
    expect(limited.headers['Cache-Control']).toBe('no-store');
    expect((await handleGeocode(query('paris'), '8.8.8.8', svc)).status).toBe(200);
    clock.t += 60_000;
    expect((await handleGeocode(query('paris'), '9.9.9.9', svc)).status).toBe(200);
  });

  it('forgets the oldest addresses beyond its capacity', async () => {
    const limiter = new MemoryIpLimiter(1, new FakeClock(), 2);
    expect(await limiter.allow('a')).toBe(true);
    expect(await limiter.allow('a')).toBe(false);
    await limiter.allow('b');
    await limiter.allow('c');
    expect(await limiter.allow('a')).toBe(true);
  });
});

describe('TtlCache', () => {
  it('expires entries and evicts the least recently used', () => {
    const cache = new TtlCache<number>(2);
    cache.set('a', 1, 1_000, 0);
    cache.set('b', 2, 1_000, 0);
    expect(cache.get('a', 10)).toBe(1);
    cache.set('c', 3, 1_000, 10);
    expect(cache.get('b', 10)).toBeUndefined();
    expect(cache.get('a', 10)).toBe(1);
    expect(cache.get('a', 1_001)).toBeUndefined();
  });
});

describe.skipIf(!redisServerAvailable())('shared limits and cache through Redis', () => {
  let handle: RedisHandle;
  let client: Redis;

  beforeAll(async () => {
    handle = await startRedis(16_391);
    client = new Redis(handle.url, { maxRetriesPerRequest: 1 });
  });

  afterAll(async () => {
    client.disconnect();
    await handle.stop();
  });

  it('lets only one of several instances take the Nominatim slot per interval', async () => {
    const clock = new FakeClock();
    const redis = redisAdapter(client);
    const gates = [new RedisNominatimGate(redis, 1_100, clock), new RedisNominatimGate(redis, 1_100, clock)];
    expect(await gates[0].acquire(0)).toBe(true);
    expect(await gates[1].acquire(0)).toBe(false);
    const ttl = await client.pttl(NOMINATIM_SLOT_KEY);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(1_100);
    // Real time must pass for the key to expire; the gate waits for it.
    const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
    const started = Date.now();
    expect(await new RedisNominatimGate(redis, 1_100, realClock).acquire(2_000)).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(ttl - 50);
  });

  it('counts searches per IP across instances', async () => {
    const clock = new FakeClock(0);
    const redis = redisAdapter(client);
    const a = new RedisIpLimiter(redis, 3, clock);
    const b = new RedisIpLimiter(redis, 3, clock);
    expect(await a.allow('5.5.5.5')).toBe(true);
    expect(await b.allow('5.5.5.5')).toBe(true);
    expect(await a.allow('5.5.5.5')).toBe(true);
    expect(await b.allow('5.5.5.5')).toBe(false);
    const ttl = await client.pttl('os:geocode:ip:5.5.5.5:0');
    expect(ttl).toBeGreaterThan(59_000);
  });

  it('shares Nominatim answers between instances', async () => {
    const clock = new FakeClock();
    const redis = redisAdapter(client);
    const first = fakeNominatim(clock, () => json(DOWNING_STREET));
    const second = fakeNominatim(clock, () => json([]));
    const clientA = new NominatimClient({ fetch: first.fetch, gate: new MemoryNominatimGate(1_100, clock), clock, redis });
    const clientB = new NominatimClient({ fetch: second.fetch, gate: new MemoryNominatimGate(1_100, clock), clock, redis });
    const a = await clientA.search('10 Downing Street');
    const b = await clientB.search('10 downing street');
    expect(a).toMatchObject({ status: 'ok', cached: false });
    expect(b).toMatchObject({ status: 'ok', cached: true });
    expect(second.calls).toHaveLength(0);
    expect(b.status === 'ok' && b.results[0].name).toBe('10 Downing Street');
  });
});
