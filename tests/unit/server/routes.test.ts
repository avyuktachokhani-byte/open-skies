import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiErrorSchema,
  CloseCode,
  CreateRoomResponseSchema,
  decodeServer,
  encodeClient,
  PROTOCOL_VERSION,
  RoomListResponseSchema,
  type ServerMessage,
} from '@/shared/protocol';

/**
 * The Next route handlers, called as plain functions. `connection()` only tells Next not to
 * prerender; outside a Next server it has no request to wait for, so it is replaced by a spy
 * (which also lets the tests check that the handlers call it before doing anything else).
 */
const connection = vi.fn(async () => undefined);
vi.mock('next/server', () => ({ connection }));

const BACKEND_KEY = Symbol.for('open-skies.backend');

function resetBackend(): void {
  delete (globalThis as Record<symbol, unknown>)[BACKEND_KEY];
}

describe('Next route handlers', () => {
  beforeEach(() => {
    resetBackend();
    connection.mockClear();
    vi.unstubAllEnvs();
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('KV_URL', '');
    vi.stubEnv('NEXT_PUBLIC_WS_URL', '');
    vi.stubEnv('VERCEL', '');
  });

  afterEach(() => {
    resetBackend();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('/api/rooms', () => {
    it('POST creates a room and GET lists it once it has a player; responses are never cached', async () => {
      const { GET, POST } = await import('@/app/api/rooms/route');
      const { getBackend } = await import('@/server/runtime');

      const created = await POST(
        new Request('http://localhost/api/rooms', { method: 'POST', body: '{"public":true}', headers: { 'content-type': 'application/json' } }),
      );
      expect(created.status).toBe(201);
      expect(created.headers.get('cache-control')).toBe('no-store');
      const { code } = CreateRoomResponseSchema.parse(await created.json());
      expect(connection).toHaveBeenCalledTimes(1);

      const backend = getBackend();
      if (!backend.ok) {
        throw new Error('expected a memory backend');
      }
      await backend.hub.rooms.join(code, { nick: 'Amelia', aircraft: 'c172s', connId: 'c1' });

      const listed = await GET(new Request('http://localhost/api/rooms'));
      expect(listed.status).toBe(200);
      expect(listed.headers.get('cache-control')).toBe('no-store');
      expect(RoomListResponseSchema.parse(await listed.json()).rooms).toMatchObject([{ code, players: 1 }]);
      expect(connection).toHaveBeenCalledTimes(2);
    });

    it('rejects oversized and malformed bodies', async () => {
      const { POST } = await import('@/app/api/rooms/route');
      const big = await POST(new Request('http://localhost/api/rooms', { method: 'POST', body: `{"public":true,"x":"${'y'.repeat(5000)}"}` }));
      expect(big.status).toBe(413);
      const bad = await POST(new Request('http://localhost/api/rooms', { method: 'POST', body: 'public=true' }));
      expect(bad.status).toBe(400);
      expect(ApiErrorSchema.parse(await bad.json()).error.code).toBe('bad-message');
    });

    it('on Vercel without Redis both methods answer 503 no-redis with a human message', async () => {
      vi.stubEnv('VERCEL', '1');
      const { GET, POST } = await import('@/app/api/rooms/route');
      for (const response of [
        await GET(new Request('https://open-skies.example/api/rooms')),
        await POST(new Request('https://open-skies.example/api/rooms', { method: 'POST', body: '{}' })),
      ]) {
        expect(response.status).toBe(503);
        const { error } = ApiErrorSchema.parse(await response.json());
        expect(error.code).toBe('no-redis');
        expect(error.message).toMatch(/Redis/);
      }
    });

    it('per-IP limits use the address Vercel reports, not one injected by the client', async () => {
      vi.stubEnv('VERCEL', '1');
      vi.stubEnv('REDIS_URL', '');
      const { clientIp } = await import('@/server/clientIp');
      const request = new Request('https://open-skies.example/api/rooms', {
        headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.4' },
      });
      expect(clientIp({ header: (name) => request.headers.get(name), trustProxy: true })).toBe('198.51.100.4');
    });

    it('locally without Redis, forwards to the dev WebSocket server named by NEXT_PUBLIC_WS_URL', async () => {
      vi.stubEnv('NEXT_PUBLIC_WS_URL', 'ws://127.0.0.1:3101');
      const upstream = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('{"rooms":[]}', { status: 200, headers: { 'content-type': 'application/json' } }));
      const { GET } = await import('@/app/api/rooms/route');
      const response = await GET(new Request('http://localhost:3000/api/rooms'));
      expect(upstream).toHaveBeenCalledOnce();
      expect(upstream.mock.calls[0][0]).toBe('http://127.0.0.1:3101/api/rooms');
      expect(await response.json()).toEqual({ rooms: [] });
      expect(response.headers.get('cache-control')).toBe('no-store');

      upstream.mockRejectedValue(new TypeError('fetch failed'));
      const down = await GET(new Request('http://localhost:3000/api/rooms'));
      expect(down.status).toBe(503);
      expect(ApiErrorSchema.parse(await down.json()).error.message).toMatch(/dev-ws-server/);
    });
  });

  describe('/api/ws', () => {
    it('declares the 300 s maximum duration', async () => {
      const route = await import('@/app/api/ws/route');
      expect(route.maxDuration).toBe(300);
    });

    it('a plain HTTP request gets 426, after connection() was awaited', async () => {
      const { GET } = await import('@/app/api/ws/route');
      const response = await GET(new Request('http://localhost/api/ws'));
      expect(connection).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(426);
      expect(response.headers.get('upgrade')).toBe('websocket');
    });

    it('on Vercel without Redis a plain request gets 503 no-redis', async () => {
      vi.stubEnv('VERCEL', '1');
      const { GET } = await import('@/app/api/ws/route');
      const response = await GET(new Request('https://open-skies.example/api/ws'));
      expect(response.status).toBe(503);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe('no-redis');
    });

    it('through the Vercel runtime bridge: upgrades, seats the player, and closes 5 s before the invocation deadline', async () => {
      const { GET } = await import('@/app/api/ws/route');
      // What the Vercel runtime provides to @vercel/functions: a request context whose
      // upgradeWebSocket() hands over the raw socket, and the invocation deadline.
      const CONTEXT = Symbol.for('@vercel/request-context');
      const holder = globalThis as Record<symbol, unknown>;
      const statuses: number[] = [];
      const deadlineAt = Date.now() + 5_000 + 1_500;
      const server = createServer();
      server.on('upgrade', (req, socket, head) => {
        const context = { upgradeWebSocket: () => ({ req, socket, head }), deadline: new Date(deadlineAt).toISOString() };
        holder[CONTEXT] = { get: () => context };
        GET(new Request(`http://localhost${req.url ?? '/'}`, { headers: { upgrade: 'websocket', connection: 'Upgrade' } }))
          .then((response) => statuses.push(response.status))
          .finally(() => delete holder[CONTEXT]);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      try {
        const socket = new WebSocket(`ws://127.0.0.1:${port}/api/ws`);
        const received: ServerMessage[] = [];
        socket.addEventListener('message', (event) => {
          const decoded = decodeServer(event.data);
          if (decoded.ok) {
            received.push(decoded.msg);
          }
        });
        const closed = new Promise<{ code: number; reason: string; at: number }>((resolve) =>
          socket.addEventListener('close', (event) => resolve({ code: event.code, reason: event.reason, at: Date.now() })),
        );
        await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
        socket.send(encodeClient({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Vee', aircraft: 'a359', create: { public: false } }));
        const end = await closed;
        expect(statuses).toEqual([204]);
        expect(received[0]).toMatchObject({ type: 'welcome', resumed: false, room: { players: [{ nick: 'Vee', aircraft: 'a359' }] } });
        expect(end).toMatchObject({ code: CloseCode.Normal, reason: 'deadline' });
        expect(Math.abs(end.at - (deadlineAt - 5_000))).toBeLessThan(400);
      } finally {
        server.close();
      }
    });

    it('outside the Vercel runtime an upgrade request is answered 501 with instructions, not a crash', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { GET } = await import('@/app/api/ws/route');
      const response = await GET(new Request('http://localhost/api/ws', { headers: { upgrade: 'websocket', connection: 'Upgrade' } }));
      expect(response.status).toBe(501);
      expect(ApiErrorSchema.parse(await response.json()).error.message).toMatch(/dev-ws-server|vercel dev/);
      expect(logged).toHaveBeenCalledOnce();
    });
  });
});
