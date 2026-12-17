import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  CloseCode,
  MAX_CLIENT_MESSAGE_BYTES,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  type PlayerState,
  RoomListResponseSchema,
} from '@/shared/protocol';
import { ROOM_NAMESPACE } from '@/server/redisRoomStore';
import { RawClient, startFlying, TracedClient } from './clients';
import { redisServerAvailable, type RedisHandle, type ServerHandle, sleep, startRedis, startServer, waitFor } from './harness';

/**
 * The multiplayer stack as it runs for real: one redis-server and several room-server processes
 * (scripts/dev-ws-server.ts), each a separate instance like a Vercel Function instance, with
 * NetClients on Node's WebSocket. Skipped only when redis-server is not installed.
 */

const REDIS_PORT = Number(process.env.OPEN_SKIES_TEST_REDIS_PORT ?? 6390);
/** Shortened liveness timers so that crash clean-up is observable in seconds. */
const HEARTBEAT_MS = 1000;
const LEASE_MS = 3000;
const ROOM_TTL_MS = 6000;

const available = redisServerAvailable();

describe.skipIf(!available)('multiplayer on real processes: redis-server + several room-server instances', () => {
  let redis: RedisHandle;
  /** Instances A and B: the normal pair. */
  let a: ServerHandle;
  let b: ServerHandle;
  /** Instance M: connections live 7 s, migrate is sent 3 s before the end. */
  let m: ServerHandle;
  /** Instance C: killed with SIGKILL during a test. */
  let c: ServerHandle;
  /** "Vercel" without Redis. */
  let v: ServerHandle;
  const clients: TracedClient[] = [];
  const flights: (() => void)[] = [];

  const client = () => {
    const created = new TracedClient();
    clients.push(created);
    return created;
  };
  const fly = (...pilots: TracedClient[]) => {
    flights.push(startFlying(pilots));
  };
  const instanceId = async (server: ServerHandle) =>
    ((await (await fetch(`${server.httpUrl}/healthz`)).json()) as { instanceId: string }).instanceId;
  const publishCount = async () => {
    const stats = await redis.client.info('commandstats');
    return Number(/cmdstat_publish:calls=(\d+)/.exec(stats)?.[1] ?? 0);
  };

  beforeAll(async () => {
    redis = await startRedis(REDIS_PORT);
    const shared = {
      REDIS_URL: redis.url,
      OPEN_SKIES_HEARTBEAT_MS: String(HEARTBEAT_MS),
      OPEN_SKIES_SEAT_LEASE_MS: String(LEASE_MS),
      OPEN_SKIES_ROOM_TTL_MS: String(ROOM_TTL_MS),
      OPEN_SKIES_IP_CONNECTIONS_PER_MIN: '10000',
      OPEN_SKIES_IP_ROOMS_PER_MIN: '10000',
    };
    [a, b, m, c, v] = await Promise.all([
      startServer('A', shared),
      startServer('B', shared),
      startServer('M', { ...shared, OPEN_SKIES_WS_MAX_LIFETIME_MS: '7000', OPEN_SKIES_WS_MIGRATE_LEAD_MS: '3000' }),
      startServer('C', shared),
      startServer('V', { VERCEL: '1' }),
    ]);
  }, 60_000);

  afterEach(async () => {
    flights.splice(0).forEach((stop) => stop());
    clients.splice(0).forEach((traced) => traced.client.leave());
    await sleep(100);
  });

  afterAll(async () => {
    await Promise.all([a, b, m, c, v].filter(Boolean).map((server) => server.stop()));
    await redis?.stop();
  }, 30_000);

  it('players on two instances see each other at 15 Hz locally and 10 Hz across instances; Redis carries states only when needed', async () => {
    const alice = client();
    const carol = client();
    const bob = client();
    alice.client.connect({ url: a.wsUrl, nick: 'Alice', aircraft: 'c172s', create: { public: true } });
    await alice.online();
    carol.client.connect({ url: a.wsUrl, nick: 'Carol', aircraft: 'da62', room: alice.code });
    await carol.online();
    fly(alice, carol);

    // One instance serves the whole room: not a single state goes through Redis.
    await sleep(500);
    const quietStart = await publishCount();
    await sleep(2000);
    expect((await publishCount()) - quietStart).toBe(0);

    bob.client.connect({ url: b.wsUrl, nick: 'Bob', aircraft: 'a359', room: alice.code });
    await bob.online();
    fly(bob);
    await sleep(1000);
    const from = performance.now();
    const busyStart = await publishCount();
    await sleep(3000);
    const to = performance.now();
    const published = (await publishCount()) - busyStart;
    const seconds = (to - from) / 1000;

    const rate = (receiver: TracedClient, sender: TracedClient) => receiver.arrivalsBetween(sender.id, from, to) / seconds;
    const sameInstance = [rate(carol, alice), rate(alice, carol)];
    const crossInstance = [rate(bob, alice), rate(bob, carol), rate(alice, bob), rate(carol, bob)];
    console.info(
      `[integration] state rates (updates/s): same instance ${sameInstance.map((r) => r.toFixed(1)).join(', ')}; ` +
        `across instances ${crossInstance.map((r) => r.toFixed(1)).join(', ')}; Redis publishes ${(published / seconds).toFixed(1)}/s`,
    );
    // Relay ticks quantise arrivals, so a window may catch one or two extra updates at its edges.
    const edge = 2.01 / seconds;
    for (const r of sameInstance) {
      expect(r).toBeGreaterThan(13);
      expect(r).toBeLessThanOrEqual(15 + edge);
    }
    for (const r of crossInstance) {
      expect(r).toBeGreaterThan(8.5);
      expect(r).toBeLessThanOrEqual(10 + edge);
    }
    // Two instances each publish one batch per tick at the default 10 Hz.
    expect(published / seconds).toBeGreaterThan(17);
    expect(published / seconds).toBeLessThan(21.5);

    // Everyone's interpolated view of everyone else is live.
    for (const [viewer, target] of [
      [bob, alice],
      [alice, bob],
      [carol, bob],
    ] as const) {
      expect(viewer.client.samplePlayer(target.id)?.mode).toBe('interpolated');
    }
    expect(bob.client.players.map((p) => `${p.nick}:${p.aircraft}`)).toEqual(['Alice:c172s', 'Carol:da62', 'Bob:a359']);
  });

  it('chat and "everyone go to" fan out across instances; only the host may send everyone somewhere', async () => {
    const alice = client();
    const bob = client();
    alice.client.connect({ url: a.wsUrl, nick: 'Alice', aircraft: 'c172s', create: { public: false } });
    await alice.online();
    bob.client.connect({ url: b.wsUrl, nick: 'Bob', aircraft: 'c172s', room: alice.code });
    await bob.online();

    expect(alice.client.sendChat('Wheels up in 5')).toBe(true);
    await sleep(50);
    expect(bob.client.sendChat('  roger\u0000 that  ')).toBe(true);
    await waitFor('both chat lines everywhere', () => alice.chat.length === 2 && bob.chat.length === 2);
    for (const viewer of [alice, bob]) {
      expect(viewer.chat.map((line) => `${line.seq} ${line.nick}: ${line.text}`)).toEqual(['1 Alice: Wheels up in 5', '2 Bob: roger that']);
    }

    expect(bob.client.gotoAll({ lat: 27.9881, lon: 86.925, label: 'Everest' })).toBe(false);
    // A modified client that sends it anyway is refused by the server.
    const mallory = await RawClient.open(b.wsUrl);
    mallory.send({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Mallory', aircraft: 'c172s', room: alice.code });
    await mallory.next('welcome');
    mallory.send({ type: 'goto', lat: 0, lon: 0, label: 'Null Island' });
    expect((await mallory.next('error')).code).toBe('not-host');

    expect(alice.client.gotoAll({ lat: 27.9881, lon: 86.925, label: 'Everest' })).toBe(true);
    await waitFor('goto everywhere', () => alice.gotos.length === 1 && bob.gotos.length === 1 && mallory.of('goto').length === 1);
    expect(bob.gotos[0]).toMatchObject({ lat: 27.9881, lon: 86.925, label: 'Everest', nick: 'Alice', from: alice.id });
    expect(mallory.of('goto').map((g) => g.label)).toEqual(['Everest']);
    mallory.close();
  });

  it('a socket cut on instance A resumes on instance B within a second; the others never see the player leave', async () => {
    const alice = new TracedClient();
    clients.push(alice);
    const bob = client();
    const carol = client();
    // Alice's first connection lands on A, every later one on B (as a load balancer might).
    alice.client.connect({
      url: (index) => (index === 0 ? a.wsUrl : b.wsUrl),
      nick: 'Alice',
      aircraft: 'c172s',
      create: { public: false },
    });
    await alice.online();
    bob.client.connect({ url: b.wsUrl, nick: 'Bob', aircraft: 'c172s', room: alice.code });
    carol.client.connect({ url: a.wsUrl, nick: 'Carol', aircraft: 'c172s', room: alice.code });
    await bob.online();
    await carol.online();
    fly(alice, bob, carol);
    await sleep(1000);
    const aliceId = alice.id;
    bob.playerEvents.length = 0;
    carol.playerEvents.length = 0;

    const cutAt = performance.now();
    const cut = (await (await fetch(`${a.httpUrl}/__test/terminate?player=${aliceId}`, { method: 'POST' })).json()) as {
      terminated: boolean;
    };
    expect(cut.terminated).toBe(true);
    await waitFor('alice notices', () => alice.client.status !== 'online', 2000);
    expect(alice.client.sendChat('sent while disconnected')).toBe(true);
    await waitFor('alice back online', () => alice.client.status === 'online', 5000);
    const backAt = performance.now();
    const statesAgainAt = await waitFor('bob gets alice states again', () => bob.arrivalsBetween(aliceId, backAt, Infinity) > 0, 3000);
    console.info(
      `[integration] forced reconnect: online again ${(backAt - cutAt).toFixed(0)} ms after the cut, ` +
        `states flowing ${(backAt - cutAt + statesAgainAt).toFixed(0)} ms after the cut`,
    );

    expect(backAt - cutAt).toBeLessThan(2000);
    expect(alice.id).toBe(aliceId);
    expect(alice.sockets.map((s) => s.url)).toEqual([a.wsUrl, b.wsUrl]);
    const seat = JSON.parse((await redis.client.hget(`${ROOM_NAMESPACE}room:${alice.code}`, 'd')) ?? '{}') as {
      seats: Record<string, { i: string; c: number }>;
    };
    expect(seat.seats[aliceId]).toMatchObject({ i: await instanceId(b), c: 1 });
    // The room lives under this protocol version: an instance of protocol 1 ("os:room:<code>")
    // neither finds it nor relays its messages.
    expect(ROOM_NAMESPACE).toBe(`os:p${PROTOCOL_VERSION}:`);
    expect(await redis.client.exists(`os:room:${alice.code}`)).toBe(0);

    await waitFor('chat delivered', () => bob.chat.length === 1 && carol.chat.length === 1);
    await sleep(1500);
    // Nobody's player list changed; the chat line arrived exactly once.
    expect(bob.playerEvents).toEqual([]);
    expect(carol.playerEvents).toEqual([]);
    expect(bob.chat.map((line) => line.text)).toEqual(['sent while disconnected']);
    expect(alice.chat.map((line) => line.text)).toEqual(['sent while disconnected']);
    // The state stream is steady again (from B to Bob directly now, through Redis to Carol on A).
    const now = performance.now();
    expect(bob.arrivalsBetween(aliceId, now - 1000, now)).toBeGreaterThan(12);
    expect(carol.arrivalsBetween(aliceId, now - 1000, now)).toBeGreaterThan(8);
  });

  it('migrate before the connection deadline: make-before-break, nothing lost, nobody notices', async () => {
    const alice = client();
    const bob = client();
    alice.client.connect({ url: m.wsUrl, nick: 'Alice', aircraft: 'c172s', create: { public: false } });
    await alice.online();
    bob.client.connect({ url: m.wsUrl, nick: 'Bob', aircraft: 'c172s', room: alice.code });
    await bob.online();
    fly(alice, bob);
    bob.playerEvents.length = 0;
    alice.playerEvents.length = 0;

    // ~16 s: each connection is replaced about every 4 s; both keep chatting all along.
    const sent: string[] = [];
    for (let k = 1; k <= 14; k += 1) {
      const author = k % 2 === 0 ? bob : alice;
      const text = `${author === alice ? 'A' : 'B'}${k}`;
      expect(author.client.sendChat(text)).toBe(true);
      sent.push(text);
      await sleep(1150);
    }
    await waitFor('every chat line delivered', () => alice.chat.length === sent.length && bob.chat.length === sent.length, 5000);

    for (const viewer of [alice, bob]) {
      expect(viewer.chat.map((line) => line.text)).toEqual(sent);
      expect(viewer.chat.map((line) => line.seq)).toEqual(sent.map((_, k) => k + 1));
      expect(viewer.statuses.map((s) => s.status)).toEqual(['connecting', 'online']);
      expect(viewer.playerEvents).toEqual([]);
      expect(viewer.client.pendingChatCount).toBe(0);
      // Make-before-break: every replacement socket was welcomed before its predecessor closed.
      expect(viewer.sockets.length).toBeGreaterThanOrEqual(4);
      for (let k = 1; k < viewer.sockets.length; k += 1) {
        const previous = viewer.sockets[k - 1];
        const next = viewer.sockets[k];
        expect(next.welcomedAt).not.toBeNull();
        expect(previous.closedAt).not.toBeNull();
        expect(next.welcomedAt as number).toBeLessThanOrEqual(previous.closedAt as number);
        // And well before the server's deadline (7 s after the previous socket was opened).
        expect((next.welcomedAt as number) - previous.openedAt).toBeLessThan(6000);
      }
    }
    const overlaps = alice.sockets.slice(1).map((next, k) => (alice.sockets[k].closedAt as number) - (next.welcomedAt as number));
    console.info(
      `[integration] migrate: ${alice.sockets.length} sockets in ${(sent.length * 1.15).toFixed(1)} s; ` +
        `old socket closed ${overlaps.map((o) => o.toFixed(0)).join(', ')} ms after the new one was welcomed`,
    );
    expect(bob.client.samplePlayer(alice.id)?.mode).toBe('interpolated');
  });

  it('an instance that crashes (SIGKILL): its players expire with their lease, its rooms by TTL', async () => {
    const bob = client();
    const dave = client();
    const frank = client();
    bob.client.connect({ url: a.wsUrl, nick: 'Bob', aircraft: 'c172s', create: { public: false } });
    await bob.online();
    dave.client.connect({ url: c.wsUrl, nick: 'Dave', aircraft: 'c172s', room: bob.code });
    frank.client.connect({ url: c.wsUrl, nick: 'Frank', aircraft: 'c172s', create: { public: true } });
    await dave.online();
    await frank.online();
    const daveId = dave.id;
    const lonely = frank.code;
    await waitFor('the lonely room is listed', async () => {
      const list = RoomListResponseSchema.parse(await (await fetch(`${a.httpUrl}/api/rooms`)).json());
      return list.rooms.some((room) => room.code === lonely && room.players === 1);
    });
    expect(await redis.client.exists(`${ROOM_NAMESPACE}room:${lonely}`)).toBe(1);

    const killedAt = performance.now();
    await c.stop('SIGKILL');
    // Dave and Frank's clients keep trying the dead instance; nobody takes their seats back.
    await waitFor('bob sees dave leave', () => !bob.client.players.some((p) => p.id === daveId), LEASE_MS + 4 * HEARTBEAT_MS + 2000);
    const leftAfter = performance.now() - killedAt;
    await waitFor('the lonely room expires', async () => (await redis.client.exists(`${ROOM_NAMESPACE}room:${lonely}`)) === 0, ROOM_TTL_MS + 3000);
    const expiredAfter = performance.now() - killedAt;
    console.info(
      `[integration] crash: player announced gone ${leftAfter.toFixed(0)} ms after SIGKILL (lease ${LEASE_MS} ms), ` +
        `orphaned room expired after ${expiredAfter.toFixed(0)} ms (TTL ${ROOM_TTL_MS} ms)`,
    );
    expect(leftAfter).toBeGreaterThan(LEASE_MS - HEARTBEAT_MS - 1000);
    expect(await redis.client.exists(`${ROOM_NAMESPACE}log:${lonely}`)).toBe(0);
    const list = RoomListResponseSchema.parse(await (await fetch(`${a.httpUrl}/api/rooms`)).json());
    expect(list.rooms.some((room) => room.code === lonely)).toBe(false);
    expect(await redis.client.zscore('os:public', lonely)).toBeNull();
    // Bob's room lives on with Bob as its only (and host) player.
    expect(bob.client.players.map((p) => `${p.nick}${p.isHost ? '*' : ''}`)).toEqual(['Bob*']);
    expect(dave.client.status).toBe('reconnecting');
  });

  it('on Vercel without Redis, the WebSocket and the rooms API answer with the stable no-redis error', async () => {
    const lost = client();
    lost.client.connect({ url: v.wsUrl, nick: 'Lost', aircraft: 'c172s', create: { public: false } });
    await waitFor('offline', () => lost.client.status === 'offline');
    expect(lost.client.statusDetail).toMatchObject({ status: 'offline', reason: 'no-redis' });
    expect(lost.client.statusDetail.message).toMatch(/Redis/);

    const raw = await RawClient.open(v.wsUrl);
    expect(await raw.closed).toEqual({ code: CloseCode.Rejected, reason: 'no-redis' });
    expect(raw.of('error').map((e) => e.code)).toEqual(['no-redis']);

    for (const method of ['GET', 'POST']) {
      const response = await fetch(`${v.httpUrl}/api/rooms`, { method, body: method === 'POST' ? '{}' : undefined });
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe('no-redis');
    }
  });

  it('an oversize frame closes the connection with 1009, a flood with 1008', async () => {
    const hello = { type: 'hello', version: PROTOCOL_VERSION, nick: 'Noisy', aircraft: 'c172s', create: { public: false } } as const;

    const big = await RawClient.open(a.wsUrl);
    big.send(hello);
    await big.next('welcome');
    big.send(JSON.stringify({ t: 'c', i: 1, m: 'x'.repeat(MAX_CLIENT_MESSAGE_BYTES) }));
    expect((await big.closed).code).toBe(CloseCode.MessageTooBig);

    const flood = await RawClient.open(a.wsUrl);
    flood.send(hello);
    await flood.next('welcome');
    const state: PlayerState = {
      lat: 1, lon: 2, alt: 300, heading: 0, pitch: 0, roll: 0, vn: 0, ve: 0, vd: 0,
      aircraft: 'c172s', gear: 1, flaps: 0, throttle: 0, onGround: true, t: 1,
    };
    for (let k = 0; k < 400; k += 1) {
      flood.send({ type: 'state', state: { ...state, t: k + 1 } });
    }
    expect(await flood.closed).toEqual({ code: CloseCode.PolicyViolation, reason: 'rate-limited' });
    expect(flood.of('error').map((e) => e.code)).toContain('rate-limited');

    const garbage = await RawClient.open(a.wsUrl);
    for (let k = 0; k < 100; k += 1) {
      garbage.send('{"t":"nonsense"}');
    }
    expect((await garbage.closed).code).toBe(CloseCode.PolicyViolation);
    expect(garbage.of('error')[0].code).toBe('bad-message');
  });

  it('the 16-seat cap holds when 20 players race for a room through two instances', async () => {
    const created = await fetch(`${a.httpUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ public: false }),
    });
    expect(created.status).toBe(201);
    const { code } = (await created.json()) as { code: string };
    const racers = await Promise.all(Array.from({ length: 20 }, (_, k) => RawClient.open(k % 2 === 0 ? a.wsUrl : b.wsUrl)));
    racers.forEach((racer, k) =>
      racer.send({ type: 'hello', version: PROTOCOL_VERSION, nick: `Racer ${k}`, aircraft: 'c172s', room: code }),
    );
    await waitFor('every racer answered', () => racers.every((r) => r.of('welcome').length + r.of('error').length > 0));
    const welcomed = racers.filter((r) => r.of('welcome').length === 1);
    const refused = racers.filter((r) => r.of('error').some((e) => e.code === 'room-full'));
    expect(welcomed).toHaveLength(MAX_PLAYERS);
    expect(refused).toHaveLength(20 - MAX_PLAYERS);
    const stored = JSON.parse((await redis.client.hget(`${ROOM_NAMESPACE}room:${code}`, 'd')) ?? '{}') as { seats: Record<string, unknown> };
    expect(Object.keys(stored.seats)).toHaveLength(MAX_PLAYERS);
    racers.forEach((racer) => racer.close());
  });

  it('rooms over HTTP: create, public list with player counts, no caching, and a per-IP creation limit', async () => {
    const created = await fetch(`${b.httpUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ public: true }),
    });
    expect(created.status).toBe(201);
    expect(created.headers.get('cache-control')).toBe('no-store');
    const { code } = (await created.json()) as { code: string };
    const listed = async () => RoomListResponseSchema.parse(await (await fetch(`${a.httpUrl}/api/rooms`)).json()).rooms;
    // Listed once somebody is in it.
    expect((await listed()).some((room) => room.code === code)).toBe(false);
    const host = client();
    host.client.connect({ url: b.wsUrl, nick: 'Host', aircraft: 'c172s', room: code });
    await host.online();
    await waitFor('listed with one player', async () =>
      (await listed()).some((room) => room.code === code && room.players === 1 && room.maxPlayers === MAX_PLAYERS),
    );

    const bad = await fetch(`${a.httpUrl}/api/rooms`, { method: 'POST', body: '{"public":"yes"}' });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('bad-message');

    // A server with a limit of 3 rooms per minute per address (counted in Redis for all instances).
    await redis.client.del('os:rl:create:127.0.0.1');
    const limited = await startServer('L', { REDIS_URL: redis.url, OPEN_SKIES_IP_ROOMS_PER_MIN: '3' });
    try {
      const statuses: number[] = [];
      for (let k = 0; k < 4; k += 1) {
        statuses.push((await fetch(`${limited.httpUrl}/api/rooms`, { method: 'POST', body: '{}' })).status);
      }
      expect(statuses).toEqual([201, 201, 201, 429]);
    } finally {
      await limited.stop();
    }
  });
});
