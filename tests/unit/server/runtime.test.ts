import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRoomStore } from '@/server/memoryRoomStore';
import { isRedisTcpUrl } from '@/server/redisRoomStore';
import { createRoom, listRooms } from '@/server/roomsApi';
import { BAD_REDIS_URL_MESSAGE, createBackend, devServerHttpBase, NO_REDIS_MESSAGE, planStore } from '@/server/runtime';
import { ApiErrorSchema, CreateRoomResponseSchema, isRoomCode, RoomListResponseSchema } from '@/shared/protocol';

describe('where room state lives', () => {
  it('Redis when REDIS_URL or KV_URL holds a TCP URL', () => {
    expect(planStore({ REDIS_URL: 'rediss://default:pw@eu1-example.upstash.io:6379' })).toEqual({
      kind: 'redis',
      url: 'rediss://default:pw@eu1-example.upstash.io:6379',
    });
    expect(planStore({ KV_URL: 'redis://localhost:6390', VERCEL: '1' })).toEqual({ kind: 'redis', url: 'redis://localhost:6390' });
    expect(planStore({ REDIS_URL: 'redis://a:1', KV_URL: 'redis://b:2' })).toMatchObject({ url: 'redis://a:1' });
  });

  it('on Vercel without Redis: unavailable with the stable code no-redis — never per-instance memory', () => {
    expect(planStore({ VERCEL: '1' })).toEqual({ kind: 'unavailable', code: 'no-redis', message: NO_REDIS_MESSAGE });
    expect(planStore({ VERCEL: '1', REDIS_URL: '   ' })).toMatchObject({ kind: 'unavailable', code: 'no-redis' });
    const backend = createBackend({ VERCEL: '1' });
    expect(backend).toEqual({ ok: false, code: 'no-redis', message: NO_REDIS_MESSAGE });
  });

  it('a REST URL is not a Redis connection: unavailable, with a message that says what to fix', () => {
    for (const env of [{ REDIS_URL: 'https://eu1-example.upstash.io' }, { KV_URL: 'https://x.upstash.io', VERCEL: '1' }]) {
      expect(planStore(env)).toEqual({ kind: 'unavailable', code: 'no-redis', message: BAD_REDIS_URL_MESSAGE });
    }
    expect(isRedisTcpUrl('redis://localhost:6379')).toBe(true);
    expect(isRedisTcpUrl('rediss://default:secret@host:6379')).toBe(true);
    expect(isRedisTcpUrl('https://host')).toBe(false);
    expect(isRedisTcpUrl('redis://')).toBe(false);
  });

  it('on a developer machine without Redis: one process, in memory', async () => {
    expect(planStore({})).toEqual({ kind: 'memory' });
    const backend = createBackend({});
    expect(backend.ok && backend.store).toBeInstanceOf(MemoryRoomStore);
    expect(backend.ok && backend.hub.stats().store).toBe('memory');
  });

  it('the Next rooms API forwards to the dev WebSocket server only locally and only without Redis', () => {
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'ws://localhost:3101' })).toBe('http://localhost:3101');
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'wss://dev.example:8443/api/ws' })).toBe('https://dev.example:8443');
    expect(devServerHttpBase({})).toBeNull();
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'ws://localhost:3101', REDIS_URL: 'redis://localhost:6379' })).toBeNull();
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'ws://localhost:3101', VERCEL: '1' })).toBeNull();
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'http://localhost:3101' })).toBeNull();
    expect(devServerHttpBase({ NEXT_PUBLIC_WS_URL: 'not a url' })).toBeNull();
  });
});

describe('rooms HTTP API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers no-redis (503, never cached) when the backend is unavailable', async () => {
    const backend = createBackend({ VERCEL: '1' });
    for (const reply of [await listRooms(backend, '203.0.113.1'), await createRoom(backend, '203.0.113.1', '{}')]) {
      expect(reply.status).toBe(503);
      expect(reply.headers['Cache-Control']).toBe('no-store');
      expect(ApiErrorSchema.parse(reply.body).error).toEqual({ code: 'no-redis', message: NO_REDIS_MESSAGE });
    }
  });

  it('creates rooms and lists the public ones that have players', async () => {
    const backend = createBackend({});
    if (!backend.ok) {
      throw new Error('expected a memory backend');
    }
    const created = await createRoom(backend, '203.0.113.1', '{"public":true}');
    expect(created.status).toBe(201);
    expect(created.headers['Cache-Control']).toBe('no-store');
    const { code } = CreateRoomResponseSchema.parse(created.body);
    expect(isRoomCode(code)).toBe(true);
    // Reserved but empty: not listed yet.
    expect(RoomListResponseSchema.parse((await listRooms(backend, '203.0.113.1')).body).rooms).toEqual([]);

    await backend.hub.rooms.join(code, { nick: 'Amelia', aircraft: 'c172s', connId: 'c1' });
    const listed = await listRooms(backend, '203.0.113.1');
    expect(listed.status).toBe(200);
    expect(RoomListResponseSchema.parse(listed.body).rooms).toMatchObject([{ code, players: 1, maxPlayers: 16 }]);

    // Private by default, and an empty body is fine.
    const hidden = CreateRoomResponseSchema.parse((await createRoom(backend, '203.0.113.1', '')).body);
    expect(hidden.public).toBe(false);
  });

  it('validates the request body', async () => {
    const backend = createBackend({});
    for (const [body, status] of [
      ['{', 400],
      ['[]', 400],
      ['{"public":"yes"}', 400],
      ['{"public":true,"code":"ABCDEF"}', 400],
      [`{"public":true,"pad":"${'x'.repeat(2000)}"}`, 413],
    ] as const) {
      const reply = await createRoom(backend, '203.0.113.1', body);
      expect(reply.status, body.slice(0, 30)).toBe(status);
      expect(ApiErrorSchema.parse(reply.body).error.code).toBe('bad-message');
    }
  });

  it('rate-limits room creation and listing per IP with 429 and Retry-After', async () => {
    const backend = createBackend({ OPEN_SKIES_IP_ROOMS_PER_MIN: '2' });
    expect((await createRoom(backend, '203.0.113.9', '{}')).status).toBe(201);
    expect((await createRoom(backend, '203.0.113.9', '{}')).status).toBe(201);
    const limited = await createRoom(backend, '203.0.113.9', '{}');
    expect(limited.status).toBe(429);
    expect(limited.headers['Retry-After']).toBe('60');
    expect(ApiErrorSchema.parse(limited.body).error.code).toBe('rate-limited');
    expect((await createRoom(backend, '203.0.113.10', '{}')).status).toBe(201);

    if (!backend.ok) {
      throw new Error('expected a memory backend');
    }
    let last = 200;
    for (let i = 0; i < backend.config.ipApiRequestsPerMinute + 1; i += 1) {
      last = (await listRooms(backend, '203.0.113.11')).status;
    }
    expect(last).toBe(429);
  });

  it('answers 503 server-error, without details, when the store fails', async () => {
    const backend = createBackend({});
    if (!backend.ok) {
      throw new Error('expected a memory backend');
    }
    vi.spyOn(backend.store, 'hit').mockRejectedValue(new Error('ECONNREFUSED 10.0.0.5:6379'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reply = await listRooms(backend, '203.0.113.1');
    expect(reply.status).toBe(503);
    expect(JSON.stringify(reply.body)).not.toContain('10.0.0.5');
    expect(ApiErrorSchema.parse(reply.body).error.code).toBe('server-error');
    expect(logged).toHaveBeenCalledOnce();
  });
});
