import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffDelay, BACKOFF_CAP_MS } from '@/engine/net/backoff';
import { type ConnectOptions, NetClient, type NetPlayer, type NetStatusEvent } from '@/engine/net/netClient';
import { DEFAULT_SERVER_CONFIG, type ServerConfig } from '@/server/config';
import { MemoryRoomStore } from '@/server/memoryRoomStore';
import { RoomHub } from '@/server/roomHub';
import {
  type ChatMessage,
  CloseCode,
  type GotoMessage,
  type PlayerState,
  PROTOCOL_VERSION,
  SPEED_MAX_MS,
  STATE_HZ,
} from '@/shared/protocol';
import { HubNetwork, type ScriptedConnection, ScriptedServer } from './fakeNet';

const START = 1_797_000_000_000;
/** With random() = 0.6 every delay is 80 % of its exponential step: whole milliseconds. */
const RANDOM = 0.6;
const ROOM = 'K7PQ2M';
const ME = 'Me_00001';
const SECRET = 'S'.repeat(32);

function state(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    lat: 46.5,
    lon: 7.9,
    alt: 3200,
    heading: 270,
    pitch: 3,
    roll: -10,
    vn: 0,
    ve: -70,
    vd: -2,
    aircraft: 'c172s',
    gear: 1,
    flaps: 0.25,
    throttle: 0.8,
    onGround: false,
    t: Date.now() - START,
    ...overrides,
  };
}

/** Records everything a client tells its listeners. */
function record(client: NetClient) {
  const log = {
    statuses: [] as NetStatusEvent[],
    chat: [] as ChatMessage[],
    goto: [] as GotoMessage[],
    players: [] as (readonly NetPlayer[])[],
    errors: [] as { code: string; fatal: boolean }[],
  };
  client.on('status', (event) => log.statuses.push(event));
  client.on('chat', (event) => log.chat.push(event));
  client.on('goto', (event) => log.goto.push(event));
  client.on('players', (players) => log.players.push(players.map((p) => ({ ...p }))));
  client.on('error', (event) => log.errors.push({ code: event.code, fatal: event.fatal }));
  return log;
}

/** A server that welcomes every hello (as a fresh seat, or as the resumed one) and answers pings. */
function welcomingServer(): ScriptedServer {
  const server = new ScriptedServer();
  server.onMessage = (connection: ScriptedConnection, message) => {
    if (message.type === 'hello') {
      connection.send({
        type: 'welcome',
        version: PROTOCOL_VERSION,
        you: ME,
        secret: SECRET,
        resumed: message.resume !== undefined,
        serverTime: Date.now(),
        room: { code: ROOM, public: false, hostId: ME, players: [{ id: ME, nick: 'Me', aircraft: 'c172s', order: 1 }] },
        lastSeq: 0,
        backlog: [],
      });
    } else if (message.type === 'ping') {
      connection.send({ type: 'pong', clientTime: message.clientTime, serverTime: Date.now() });
    }
  };
  return server;
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NetClient: reconnect schedule', () => {
  it('retries an unreachable server with exponential backoff and jitter, capped at 10 s', async () => {
    const server = new ScriptedServer();
    server.behaviour = 'fail';
    const attemptsAt: number[] = [];
    const client = new NetClient({
      createSocket: () => {
        attemptsAt.push(Date.now() - START);
        return server.createSocket();
      },
      random: () => RANDOM,
    });
    const log = record(client);
    client.connect({ url: 'ws://nowhere', nick: 'Ace', aircraft: 'c172s', create: { public: false } });
    await vi.advanceTimersByTimeAsync(60_000);

    const gaps = attemptsAt.slice(1).map((at, k) => at - attemptsAt[k]);
    expect(gaps.slice(0, 9)).toEqual([200, 400, 800, 1600, 3200, 6400, 8000, 8000, 8000]);
    expect(gaps.every((gap, k) => gap === backoffDelay(k, RANDOM) && gap <= BACKOFF_CAP_MS)).toBe(true);

    expect(log.statuses[0]).toEqual({ status: 'connecting' });
    const retries = log.statuses.slice(1);
    expect(retries.length).toBe(attemptsAt.length);
    retries.forEach((event, k) => {
      expect(event).toMatchObject({ status: 'reconnecting', reason: 'unreachable', attempt: k + 1, retryInMs: backoffDelay(k, RANDOM) });
    });
    client.leave();
    expect(client.status).toBe('offline');
    const count = attemptsAt.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(attemptsAt.length).toBe(count);
  });

  it('every jitter value stays inside its window, so clients spread out', async () => {
    for (const random of [0, 0.25, 0.999]) {
      const server = new ScriptedServer();
      server.behaviour = 'fail';
      const attemptsAt: number[] = [];
      const client = new NetClient({
        createSocket: () => {
          attemptsAt.push(Date.now());
          return server.createSocket();
        },
        random: () => random,
      });
      client.connect({ url: 'ws://nowhere', nick: 'Ace', aircraft: 'c172s', room: ROOM });
      await vi.advanceTimersByTimeAsync(40_000);
      client.leave();
      attemptsAt.slice(1).forEach((at, k) => {
        const step = Math.min(BACKOFF_CAP_MS, 250 * 2 ** k);
        // Fake timers fire at whole milliseconds.
        expect(at - attemptsAt[k]).toBeGreaterThanOrEqual(Math.floor(step / 2));
        expect(at - attemptsAt[k]).toBeLessThanOrEqual(Math.ceil(step));
      });
    }
  });

  it('a welcome resets the schedule; a lost connection resumes the seat with id, secret and last event', async () => {
    const server = welcomingServer();
    server.behaviour = 'fail';
    const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM });
    const log = record(client);
    client.connect({ url: 'ws://flaky', nick: 'Ace', aircraft: 'da62', create: { public: true } });
    await vi.advanceTimersByTimeAsync(200 + 400 + 800);
    expect(server.connections).toHaveLength(4);
    server.behaviour = 'open';
    await vi.advanceTimersByTimeAsync(1600);
    expect(server.connections).toHaveLength(5);
    expect(client.status).toBe('online');
    expect(server.last.of('hello')[0]).toMatchObject({ create: { public: true }, aircraft: 'da62', nick: 'Ace' });
    expect(client.room).toEqual({ code: ROOM, public: false, hostId: ME, you: ME, isHost: true });

    // The connection dies: the first retry comes after the shortest delay again, and resumes.
    log.statuses.length = 0;
    server.last.drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(log.statuses).toEqual([
      { status: 'reconnecting', reason: 'connection-lost', message: 'Connection lost. Reconnecting…', attempt: 1, retryInMs: 200 },
    ]);
    await vi.advanceTimersByTimeAsync(199);
    expect(server.connections).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.connections).toHaveLength(6);
    expect(server.last.of('hello')[0]).toEqual({
      type: 'hello',
      version: PROTOCOL_VERSION,
      nick: 'Ace',
      aircraft: 'da62',
      room: ROOM,
      resume: { playerId: ME, secret: SECRET, lastSeq: 0 },
    });
    expect(client.status).toBe('online');
    client.leave();
  });

  it('refusals that cannot change on retry end the session; nothing is retried', async () => {
    for (const code of ['room-full', 'room-not-found', 'version-mismatch', 'nick-invalid', 'no-redis'] as const) {
      const server = new ScriptedServer();
      server.onMessage = (connection, message) => {
        if (message.type === 'hello') {
          connection.send({ type: 'error', code, message: `refused: ${code}` });
          connection.pipe.server.close(CloseCode.Rejected, code);
        }
      };
      const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM });
      const log = record(client);
      client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(server.connections).toHaveLength(1);
      expect(client.statusDetail).toEqual({ status: 'offline', reason: code, message: `refused: ${code}` });
      expect(log.errors).toEqual([{ code, fatal: true }]);
    }
  });

  it('a refusal that may pass (rate-limited) is retried with backoff', async () => {
    const server = welcomingServer();
    let refusals = 2;
    const welcome = server.onMessage;
    server.onMessage = (connection, message) => {
      if (message.type === 'hello' && refusals > 0) {
        refusals -= 1;
        connection.send({ type: 'error', code: 'rate-limited', message: 'slow down' });
        connection.pipe.server.close(CloseCode.PolicyViolation, 'rate-limited');
        return;
      }
      welcome?.(connection, message);
    };
    const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM });
    const log = record(client);
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    await vi.advanceTimersByTimeAsync(700);
    expect(server.connections).toHaveLength(3);
    expect(client.status).toBe('online');
    expect(log.errors).toEqual([
      { code: 'rate-limited', fatal: false },
      { code: 'rate-limited', fatal: false },
    ]);
    client.leave();
  });

  it('a connection that goes silent is abandoned and replaced without waiting for a close event', async () => {
    const server = welcomingServer();
    const welcome = server.onMessage;
    server.onMessage = (connection, message) => {
      // The first connection stops answering after the welcome (a half-open TCP connection).
      if (message.type !== 'ping' || server.connections.indexOf(connection) > 0) {
        welcome?.(connection, message);
      }
    };
    const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM, silenceTimeoutMs: 15_000 });
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status).toBe('online');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(server.connections).toHaveLength(1);
    // Detected at the first ping after 15 s of silence (pings go every 5 s), then a 200 ms backoff.
    await vi.advanceTimersByTimeAsync(5_000 + 200);
    expect(server.connections).toHaveLength(2);
    expect(server.last.of('hello')[0].resume).toMatchObject({ playerId: ME });
    expect(client.status).toBe('online');
    client.leave();
  });
});

describe('NetClient: sending', () => {
  it('sendState sends at most 15 per second however often it is called, and only while connected', async () => {
    const server = welcomingServer();
    const client = new NetClient({ createSocket: server.createSocket, monotonicNow: () => Date.now(), random: () => RANDOM });
    expect(client.sendState(state())).toBe(false);
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    expect(client.sendState(state())).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    const connection = server.last;

    for (let ms = 0; ms < 1000; ms += 1) {
      client.sendState(state());
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(connection.of('state')).toHaveLength(STATE_HZ);
    // At a 60 fps render loop as well (frames do not line up with the 66.7 ms send interval).
    for (let frame = 0; frame < 600; frame += 1) {
      client.sendState(state());
      await vi.advanceTimersByTimeAsync(1000 / 60);
    }
    expect(connection.of('state').length - STATE_HZ).toBeGreaterThanOrEqual(149);
    expect(connection.of('state').length - STATE_HZ).toBeLessThanOrEqual(151);

    connection.drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.sendState(state())).toBe(false);
    client.leave();
  });

  it('a state from a glitching simulation is clamped into the accepted ranges, never rejected', async () => {
    const server = welcomingServer();
    const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM });
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.sendState(state({ lat: Number.NaN, lon: 190, heading: -90, vn: 2_000, alt: 99_999, gear: 3 }))).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const sent = server.last.of('state')[0].state;
    expect(sent).toMatchObject({ lat: 0, lon: -170, heading: 270, alt: 30_000, gear: 1 });
    expect(Math.hypot(sent.vn, sent.ve, sent.vd)).toBeLessThanOrEqual(SPEED_MAX_MS);
    client.leave();
  });

  it('a change of aircraft in the state stream is announced once with setAircraft', async () => {
    const server = welcomingServer();
    const client = new NetClient({ createSocket: server.createSocket, monotonicNow: () => Date.now(), random: () => RANDOM });
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 10; i += 1) {
      client.sendState(state({ aircraft: i < 3 ? 'c172s' : 'a320neo' }));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(server.last.of('setAircraft')).toEqual([{ type: 'setAircraft', aircraft: 'a320neo' }]);
    expect(client.players.find((p) => p.isYou)?.aircraft).toBe('a320neo');
    client.leave();
  });

  it('estimates round-trip time and clock offset from ping / pong', async () => {
    const server = new ScriptedServer();
    const welcome = welcomingServer().onMessage;
    // A server 1 s ahead of this client, 20 ms away each way.
    server.onMessage = (connection, message) => {
      if (message.type === 'ping') {
        setTimeout(() => {
          connection.send({ type: 'pong', clientTime: message.clientTime, serverTime: message.clientTime + 20 + 1000 });
        }, 40);
      } else {
        welcome?.(connection, message);
      }
    };
    const client = new NetClient({ createSocket: server.createSocket, random: () => RANDOM });
    const samples: number[] = [];
    client.on('latency', (latency) => samples.push(latency.rttMs));
    client.connect({ url: 'ws://x', nick: 'Ace', aircraft: 'c172s', room: ROOM });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(samples.length).toBeGreaterThanOrEqual(6);
    expect(client.latency).toEqual({ rttMs: 40, clockOffsetMs: 1000 });
    client.leave();
  });

  it('connect() checks its arguments', () => {
    const client = new NetClient({ createSocket: new ScriptedServer().createSocket });
    const base = { url: 'ws://x', nick: 'Ace', aircraft: 'c172s' } as const;
    expect(() => client.connect({ ...base } as ConnectOptions)).toThrow(/exactly one/);
    expect(() => client.connect({ ...base, room: ROOM, create: { public: false } })).toThrow(/exactly one/);
    expect(() => client.connect({ ...base, nick: ' ​\t ', room: ROOM })).toThrow(/nickname/);
  });
});

describe('NetClient against the real RoomHub (in-process)', () => {
  let store: MemoryRoomStore;
  const hubs: RoomHub[] = [];
  const clients: NetClient[] = [];

  const makeHub = (instanceId: string, config: Partial<ServerConfig> = {}) => {
    const hub = new RoomHub({ store, config: { ...DEFAULT_SERVER_CONFIG, ...config }, instanceId });
    hubs.push(hub);
    return hub;
  };
  const makeClient = (network: HubNetwork) => {
    const client = new NetClient(network.clientOptions());
    clients.push(client);
    return client;
  };

  beforeEach(() => {
    store = new MemoryRoomStore();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      client.leave();
    }
    const done = Promise.all(hubs.splice(0).map((hub) => hub.shutdown()));
    await vi.advanceTimersByTimeAsync(2000);
    await done;
  });

  /** Both clients send a state every frame for `ms` of simulated time. */
  async function fly(ms: number, ...pilots: NetClient[]) {
    await flyAndWatch(ms, pilots, () => undefined);
  }

  /** fly(), calling `watch` once per rendered frame. */
  async function flyAndWatch(ms: number, pilots: NetClient[], watch: () => void) {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000 / 60) {
      watch();
      pilots.forEach((pilot, k) => {
        const aircraft = pilot.players.find((p) => p.isYou)?.aircraft ?? 'c172s';
        pilot.sendState(state({ lat: 46 + k, ve: 60 + k, aircraft }));
      });
      await vi.advanceTimersByTimeAsync(1000 / 60);
    }
  }

  it('create, join by code, see each other fly, chat, and only the host sends everyone somewhere', async () => {
    const hub = makeHub('inst-a');
    const network = new HubNetwork({ 'ws://a': hub });
    const alice = makeClient(network);
    const bob = makeClient(network);
    const aliceLog = record(alice);
    const bobLog = record(bob);

    alice.connect({ url: 'ws://a', nick: '  Alice  ', aircraft: 'c172s', create: { public: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(alice.status).toBe('online');
    const room = alice.room;
    expect(room?.isHost).toBe(true);
    expect(room?.public).toBe(true);

    bob.connect({ url: 'ws://a', nick: 'Bob', aircraft: 'b789', room: room?.code });
    await vi.advanceTimersByTimeAsync(0);
    expect(bob.room).toMatchObject({ code: room?.code, hostId: room?.you, isHost: false });
    const names = (players: readonly NetPlayer[]) => players.map((p) => `${p.nick}${p.isHost ? '*' : ''}${p.isYou ? '(me)' : ''}`);
    expect(names(alice.players)).toEqual(['Alice*(me)', 'Bob']);
    expect(names(bob.players)).toEqual(['Alice*', 'Bob(me)']);

    await fly(2000, alice, bob);
    const bobSeen = alice.players.find((p) => p.nick === 'Bob');
    expect(bobSeen?.state).toMatchObject({ lat: 47, ve: 61, aircraft: 'b789' });
    const pose = alice.samplePlayer(bobSeen?.id ?? '');
    expect(pose?.mode).toBe('interpolated');
    expect(pose?.lat).toBeCloseTo(47, 6);
    expect(bob.samplePlayer(room?.you ?? '')?.lat).toBeCloseTo(46, 6);
    // "Fly to friend" needs nothing more than the friend's latest state.
    expect(bob.players.find((p) => p.isHost)?.state?.lat).toBe(46);

    expect(alice.sendChat('hello   there\u0007')).toBe(true);
    expect(alice.pendingChatCount).toBe(1);
    expect(bob.sendChat('   ')).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(alice.pendingChatCount).toBe(0);
    for (const log of [aliceLog, bobLog]) {
      expect(log.chat).toHaveLength(1);
      expect(log.chat[0]).toMatchObject({ seq: 1, from: room?.you, nick: 'Alice', text: 'hello there' });
    }

    expect(bob.gotoAll({ lat: 48.85, lon: 2.29, label: 'Eiffel Tower' })).toBe(false);
    expect(alice.gotoAll({ lat: 48.85, lon: 2.29, label: 'Eiffel Tower' })).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    for (const log of [aliceLog, bobLog]) {
      expect(log.goto).toEqual([expect.objectContaining({ seq: 2, lat: 48.85, lon: 2.29, label: 'Eiffel Tower', nick: 'Alice' })]);
    }

    // The host leaves: Bob is told at once and becomes host.
    alice.leave();
    expect(alice.statusDetail).toMatchObject({ status: 'offline', reason: 'left' });
    await vi.advanceTimersByTimeAsync(0);
    expect(names(bob.players)).toEqual(['Bob*(me)']);
    expect(bob.room?.isHost).toBe(true);
    expect(bob.samplePlayer(room?.you ?? '')).toBeNull();
  });

  it('a dropped socket resumes on another instance within a second; the others never see the player leave', async () => {
    const hubA = makeHub('inst-a');
    const hubB = makeHub('inst-b');
    const network = new HubNetwork({ 'ws://a': hubA, 'ws://b': hubB });
    // Alice lands on instance A first and on B for every later connection; Bob stays on B.
    const alice = new NetClient(network.clientOptions());
    clients.push(alice);
    const bob = makeClient(network);
    const aliceLog = record(alice);
    const bobLog = record(bob);
    alice.connect({ url: (index) => (index === 0 ? 'ws://a' : 'ws://b'), nick: 'Alice', aircraft: 'c172s', create: { public: false } });
    await vi.advanceTimersByTimeAsync(0);
    bob.connect({ url: 'ws://b', nick: 'Bob', aircraft: 'c172s', room: alice.room?.code });
    await vi.advanceTimersByTimeAsync(0);
    await fly(1000, alice, bob);
    const aliceId = alice.room?.you ?? '';
    expect(bob.players.find((p) => p.id === aliceId)?.state).not.toBeNull();

    bobLog.players.length = 0;
    aliceLog.statuses.length = 0;
    const cutAt = Date.now();
    expect(hubA.terminatePlayer(aliceId)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(alice.status).toBe('reconnecting');
    // Written during the gap: queued, sent after the resume.
    expect(alice.sendChat('still here?')).toBe(true);
    expect(bob.sendChat('missed this one')).toBe(true);
    let onlineAt = 0;
    alice.on('status', (event) => {
      if (event.status === 'online' && onlineAt === 0) {
        onlineAt = Date.now();
      }
    });
    await fly(3000, alice, bob);

    expect(onlineAt - cutAt).toBeLessThan(1000);
    expect(alice.room?.you).toBe(aliceId);
    expect(alice.statusDetail.status).toBe('online');
    expect(aliceLog.statuses.map((s) => s.status)).toEqual(['reconnecting', 'online']);
    // Bob's player list never changed, and every chat line arrived exactly once, in order.
    expect(bobLog.players).toEqual([]);
    expect(aliceLog.chat.map((c) => c.text)).toEqual(['missed this one', 'still here?']);
    expect(bobLog.chat.map((c) => c.text)).toEqual(['missed this one', 'still here?']);
    // Alice's states flow again (now from instance B).
    const before = bob.players.find((p) => p.id === aliceId)?.state?.t ?? 0;
    await fly(500, alice, bob);
    expect(bob.players.find((p) => p.id === aliceId)?.state?.t ?? 0).toBeGreaterThan(before);
    expect(hubA.stats().connections).toBe(0);
  });

  it('migrate: make-before-break keeps the player online, with no lost, repeated or reordered chat', async () => {
    // Connections live 20 s; migrate comes 5 s before the end.
    const hub = makeHub('inst-a', { maxLifetimeMs: 20_000, migrateLeadMs: 5_000 });
    const network = new HubNetwork({ 'ws://a': hub });
    const alice = makeClient(network);
    const bob = makeClient(network);
    const aliceLog = record(alice);
    const bobLog = record(bob);
    alice.connect({ url: 'ws://a', nick: 'Alice', aircraft: 'c172s', create: { public: false } });
    await vi.advanceTimersByTimeAsync(0);
    bob.connect({ url: 'ws://a', nick: 'Bob', aircraft: 'c172s', room: alice.room?.code });
    await vi.advanceTimersByTimeAsync(0);
    bobLog.players.length = 0;
    aliceLog.players.length = 0;

    let sent = 0;
    const modes = { interpolated: 0, extrapolated: 0, held: 0 };
    const aliceId = alice.room?.you ?? '';
    const watch = () => {
      const pose = bob.samplePlayer(aliceId);
      if (pose) {
        modes[pose.mode] += 1;
      }
    };
    for (let second = 0; second < 50; second += 1) {
      // One line a second from Alice (her chat allowance), plus continuous flying.
      sent += 1;
      expect(alice.sendChat(`line ${sent}`)).toBe(true);
      await flyAndWatch(1000, [alice, bob], second === 0 ? () => undefined : watch);
    }
    await vi.advanceTimersByTimeAsync(1000);

    // Each player's connection was replaced at 15, 30 and 45 s.
    expect(network.pipes).toHaveLength(8);
    // Neither player ever saw anything but "online".
    expect(aliceLog.statuses.map((s) => s.status)).toEqual(['connecting', 'online']);
    expect(bobLog.statuses.map((s) => s.status)).toEqual(['connecting', 'online']);
    expect(bobLog.players).toEqual([]);
    expect(aliceLog.players).toEqual([]);
    const expected = Array.from({ length: sent }, (_, k) => `line ${k + 1}`);
    expect(bobLog.chat.map((c) => c.text)).toEqual(expected);
    expect(aliceLog.chat.map((c) => c.text)).toEqual(expected);
    expect(bobLog.chat.map((c) => c.seq)).toEqual(expected.map((_, k) => k + 1));
    expect(alice.pendingChatCount).toBe(0);
    // Bob kept receiving Alice's states throughout: her aircraft never froze, and was drawn
    // from interpolation in all but a handful of the ~2900 frames.
    expect(modes.held).toBe(0);
    expect(modes.interpolated).toBeGreaterThan(2800);
    expect(modes.extrapolated).toBeLessThan(30);
  });

  it('rooms are capped at 16 players: the 17th client goes offline with room-full', async () => {
    const hub = makeHub('inst-a', { ipConnectionsPerMinute: 1000 });
    const network = new HubNetwork({ 'ws://a': hub });
    const host = makeClient(network);
    host.connect({ url: 'ws://a', nick: 'Host', aircraft: 'c172s', create: { public: false } });
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 2; i <= 16; i += 1) {
      makeClient(network).connect({ url: 'ws://a', nick: `P${i}`, aircraft: 'c172s', room: host.room?.code });
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(host.players).toHaveLength(16);
    const late = makeClient(network);
    const log = record(late);
    late.connect({ url: 'ws://a', nick: 'Late', aircraft: 'c172s', room: host.room?.code });
    await vi.advanceTimersByTimeAsync(5000);
    expect(late.statusDetail).toMatchObject({ status: 'offline', reason: 'room-full' });
    expect(log.errors).toEqual([{ code: 'room-full', fatal: true }]);
  });
});
