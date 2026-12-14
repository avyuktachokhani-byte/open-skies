import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SERVER_CONFIG, loadServerConfig } from '@/server/config';
import { hashSecret, randomPlayerId, randomRoomCode, randomSecret, secretMatches } from '@/server/ids';
import { MemoryRoomStore } from '@/server/memoryRoomStore';
import {
  chat,
  disconnectSeat,
  gotoAll,
  heartbeatSeats,
  instancesOf,
  isAbandoned,
  joinSeat,
  leaveSeat,
  newRoom,
  nextGraceExpiry,
  reapExpired,
  resumeSeat,
  type RoomEvent,
  type RoomRecord,
  snapshot,
} from '@/server/roomLogic';
import { type ChannelMessage, Rooms } from '@/server/rooms';
import { isRoomCode, MAX_PLAYERS, PLAYER_ID_PATTERN, SECRET_PATTERN } from '@/shared/protocol';

const LEASE = 40_000;
const GRACE = 15_000;

function seat(room: RoomRecord, id: string, now: number, instance = 'i1', events: RoomEvent[] = []) {
  return joinSeat(
    room,
    { playerId: id, secretHash: hashSecret(`secret-${id}`), nick: `nick-${id}`, aircraft: 'c172s', instanceId: instance, connId: `c-${id}`, now, leaseMs: LEASE },
    events,
  );
}

describe('ids', () => {
  it('come from the CSPRNG in the documented formats', () => {
    const ids = new Set(Array.from({ length: 500 }, randomPlayerId));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id).toMatch(PLAYER_ID_PATTERN);
    }
    expect(randomSecret()).toMatch(SECRET_PATTERN);
    expect(isRoomCode(randomRoomCode())).toBe(true);
  });

  it('secrets are stored hashed and compared in constant time', () => {
    const secret = randomSecret();
    const hash = hashSecret(secret);
    expect(hash).not.toContain(secret);
    expect(secretMatches(secret, hash)).toBe(true);
    expect(secretMatches(randomSecret(), hash)).toBe(false);
    expect(secretMatches(secret, 'not-a-hash')).toBe(false);
  });
});

describe('room rules (pure)', () => {
  it('the first player becomes host; the snapshot lists players in join order', () => {
    const room = newRoom('ABCDEF', true, 1000);
    const events: RoomEvent[] = [];
    expect(seat(room, 'p1', 1000, 'i1', events)).toBe('ok');
    expect(seat(room, 'p2', 1001, 'i1', events)).toBe('ok');
    expect(events.map((e) => e.e)).toEqual(['join', 'host', 'join']);
    expect(snapshot(room)).toEqual({
      code: 'ABCDEF',
      public: true,
      hostId: 'p1',
      players: [
        { id: 'p1', nick: 'nick-p1', aircraft: 'c172s', order: 1 },
        { id: 'p2', nick: 'nick-p2', aircraft: 'c172s', order: 2 },
      ],
    });
  });

  it('refuses the 17th player, and an id that is already seated', () => {
    const room = newRoom('ABCDEF', false, 0);
    for (let i = 1; i <= MAX_PLAYERS; i += 1) {
      expect(seat(room, `p${i}`, 0)).toBe('ok');
    }
    expect(seat(room, 'p17', 0)).toBe('room-full');
    expect(seat(room, 'p3', 0)).toBe('id-taken');
    expect(Object.keys(room.seats)).toHaveLength(MAX_PLAYERS);
  });

  it('an expired seat never blocks the cap: it is cleared when the next player sits down', () => {
    const room = newRoom('ABCDEF', false, 0);
    for (let i = 1; i <= MAX_PLAYERS; i += 1) {
      seat(room, `p${i}`, 0);
    }
    disconnectSeat(room, 'p5', 'c-p5', 0, GRACE);
    expect(seat(room, 'late', GRACE - 1)).toBe('room-full');
    const events: RoomEvent[] = [];
    expect(seat(room, 'late', GRACE, 'i1', events)).toBe('ok');
    expect(events).toEqual([
      { e: 'leave', id: 'p5' },
      { e: 'join', p: { id: 'late', nick: 'nick-late', aircraft: 'c172s', order: 17 } },
    ]);
  });

  it('host leaves → the longest-seated remaining player becomes host', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    seat(room, 'p2', 1);
    seat(room, 'p3', 2);
    const events: RoomEvent[] = [];
    expect(leaveSeat(room, 'p1', 'c-p1', events)).toBe(true);
    expect(events).toEqual([
      { e: 'leave', id: 'p1' },
      { e: 'host', id: 'p2' },
    ]);
    expect(room.host).toBe('p2');
  });

  it('a connected player is preferred as the new host over one in the grace period', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    seat(room, 'p2', 1);
    seat(room, 'p3', 2);
    disconnectSeat(room, 'p2', 'c-p2', 10, GRACE);
    const events: RoomEvent[] = [];
    leaveSeat(room, 'p1', 'c-p1', events);
    expect(room.host).toBe('p3');
  });

  it('a non-host leaving changes no host; leaving needs the connection that holds the seat', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    seat(room, 'p2', 1);
    const events: RoomEvent[] = [];
    expect(leaveSeat(room, 'p2', 'someone-else', events)).toBe(false);
    expect(leaveSeat(room, 'p2', 'c-p2', events)).toBe(true);
    expect(events).toEqual([{ e: 'leave', id: 'p2' }]);
    expect(room.host).toBe('p1');
  });

  it('grace: a disconnected seat stays, silently, until its grace period is over', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    seat(room, 'p2', 0);
    expect(disconnectSeat(room, 'p2', 'c-p2', 1000, GRACE)).toBe(true);
    expect(nextGraceExpiry(room)).toBe(1000 + GRACE);
    const events: RoomEvent[] = [];
    expect(reapExpired(room, 1000 + GRACE - 1, events)).toBe(false);
    expect(events).toEqual([]);
    expect(reapExpired(room, 1000 + GRACE, events)).toBe(true);
    expect(events).toEqual([{ e: 'leave', id: 'p2' }]);
    expect(nextGraceExpiry(room)).toBeNull();
  });

  it('a stale disconnect (the seat already moved to a newer connection) changes nothing', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    const events: RoomEvent[] = [];
    expect(
      resumeSeat(room, { playerId: 'p1', secretOk: () => true, instanceId: 'i2', connId: 'c-new', now: 5, leaseMs: LEASE }, events),
    ).toBe(true);
    expect(events).toEqual([{ e: 'resume', id: 'p1', cn: 'c-new' }]);
    expect(disconnectSeat(room, 'p1', 'c-p1', 6, GRACE)).toBe(false);
    expect(room.seats.p1).toMatchObject({ c: 1, i: 'i2', cn: 'c-new' });
  });

  it('resume needs the right secret and an existing seat', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    disconnectSeat(room, 'p1', 'c-p1', 0, GRACE);
    const base = { playerId: 'p1', instanceId: 'i2', connId: 'c2', leaseMs: LEASE };
    expect(resumeSeat(room, { ...base, secretOk: (h) => secretMatches('wrong', h), now: 10 }, [])).toBe(false);
    expect(resumeSeat(room, { ...base, playerId: 'nobody', secretOk: () => true, now: 10 }, [])).toBe(false);
    expect(resumeSeat(room, { ...base, secretOk: (h) => secretMatches('secret-p1', h), now: 10 }, [])).toBe(true);
    expect(room.seats.p1).toMatchObject({ c: 1, i: 'i2', cn: 'c2', x: 10 + LEASE });
    // After the grace period the seat is gone and cannot be resumed.
    disconnectSeat(room, 'p1', 'c2', 20, GRACE);
    expect(resumeSeat(room, { ...base, secretOk: () => true, now: 20 + GRACE }, [])).toBe(false);
  });

  it('heartbeat renews only the seats the instance still holds, and clears the rest', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0, 'i1');
    seat(room, 'p2', 0, 'i1');
    seat(room, 'p3', 0, 'i2');
    const events: RoomEvent[] = [];
    // i1 still has p1's connection, but not p2's (a close it failed to record).
    heartbeatSeats(room, 'i1', new Set(['c-p1']), 10_000, LEASE, events);
    expect(room.seats.p1.x).toBe(10_000 + LEASE);
    expect(room.seats.p2).toBeUndefined();
    expect(room.seats.p3.x).toBe(LEASE);
    expect(events).toEqual([{ e: 'leave', id: 'p2' }]);
    expect(instancesOf(room)).toEqual(['i1', 'i2']);
    // i2 died: its lease runs out and i1's next heartbeat clears the seat.
    events.length = 0;
    heartbeatSeats(room, 'i1', new Set(['c-p1']), LEASE, LEASE, events);
    expect(events).toEqual([{ e: 'leave', id: 'p3' }]);
    expect(instancesOf(room)).toEqual(['i1']);
  });

  it('a room is abandoned only after it had players; a freshly created one is not', () => {
    const room = newRoom('ABCDEF', false, 0);
    expect(isAbandoned(room)).toBe(false);
    seat(room, 'p1', 0);
    expect(isAbandoned(room)).toBe(false);
    leaveSeat(room, 'p1', 'c-p1', []);
    expect(isAbandoned(room)).toBe(true);
  });

  it('chat is numbered, stamped with the seat’s nickname, and resends are recognised', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    const events: RoomEvent[] = [];
    expect(chat(room, 'p1', 'c-p1', 1, 'hello', 500, events)).toBe('ok');
    expect(chat(room, 'p1', 'c-p1', 1, 'hello', 600, events)).toBe('duplicate');
    expect(chat(room, 'p1', 'c-p1', 2, 'again', 700, events)).toBe('ok');
    expect(chat(room, 'p1', 'old-connection', 3, 'x', 800, events)).toBe('not-member');
    expect(chat(room, 'ghost', 'c', 1, 'x', 800, events)).toBe('not-member');
    expect(events).toEqual([
      { e: 'chat', q: 1, f: 'p1', n: 'nick-p1', m: 'hello', ts: 500 },
      { e: 'chat', q: 2, f: 'p1', n: 'nick-p1', m: 'again', ts: 700 },
    ]);
  });

  it('goto is for the host only', () => {
    const room = newRoom('ABCDEF', false, 0);
    seat(room, 'p1', 0);
    seat(room, 'p2', 0);
    const events: RoomEvent[] = [];
    const target = { lat: 48.8584, lon: 2.2945, label: 'Eiffel Tower' };
    expect(gotoAll(room, 'p2', 'c-p2', target, 10, events)).toBe('not-host');
    expect(events).toEqual([]);
    expect(gotoAll(room, 'p1', 'c-p1', target, 10, events)).toBe('ok');
    expect(events).toEqual([{ e: 'goto', q: 1, f: 'p1', n: 'nick-p1', la: 48.8584, lo: 2.2945, lb: 'Eiffel Tower', ts: 10 }]);
  });
});

describe('Rooms on MemoryRoomStore', () => {
  let store: MemoryRoomStore;
  let rooms: Rooms;

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_797_000_000_000 });
    store = new MemoryRoomStore();
    rooms = new Rooms(store, 'inst-a', DEFAULT_SERVER_CONFIG);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const who = (n: number) => ({ nick: `Pilot ${n}`, aircraft: 'c172s' as const, connId: `conn-${n}` });

  it('creates rooms with distinct valid codes', async () => {
    const codes = await Promise.all(Array.from({ length: 50 }, () => rooms.createRoom(false)));
    expect(new Set(codes).size).toBe(50);
    expect(codes.every(isRoomCode)).toBe(true);
  });

  it('never creates over an existing room, even when the same code is drawn again', async () => {
    const code = await rooms.createRoom(false);
    const first = await rooms.join(code, who(1));
    expect(first.ok).toBe(true);
    // A write that expects "no such room" must fail now.
    expect(await store.write({ code, expectedVersion: 0, next: newRoom(code, true, 0), ttlMs: 1000, publish: null, log: [], publicChange: null })).toBe(false);
    expect((await store.read(code))?.jc).toBe(1);
  });

  it('joining an unknown room fails with room-not-found', async () => {
    expect(await rooms.join('ZZZZZZ', who(1))).toEqual({ ok: false, code: 'room-not-found' });
  });

  it('40 players racing for one room: exactly 16 get a seat, with distinct ids and join orders', async () => {
    const code = await rooms.createRoom(false);
    const pending = Array.from({ length: 40 }, (_, n) => rooms.join(code, who(n)));
    await vi.advanceTimersByTimeAsync(5_000);
    const results = await Promise.all(pending);
    const granted = results.filter((r) => r.ok);
    expect(granted).toHaveLength(MAX_PLAYERS);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.code === 'room-full')).toBe(true);
    const room = await store.read(code);
    expect(Object.keys(room?.seats ?? {})).toHaveLength(MAX_PLAYERS);
    expect(new Set(granted.map((g) => g.ok && g.playerId)).size).toBe(MAX_PLAYERS);
    expect(Object.values(room?.seats ?? {}).map((s) => s.j).sort((a, b) => a - b)).toEqual(
      Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1),
    );
    // Exactly one host, the first to be seated.
    const hostSeat = room?.host ? room.seats[room.host] : undefined;
    expect(hostSeat?.j).toBe(1);
  });

  it('the stored record holds only the hash of the secret', async () => {
    const code = await rooms.createRoom(false);
    const grant = await rooms.join(code, who(1));
    if (!grant.ok) {
      throw new Error('join failed');
    }
    const raw = JSON.stringify(await store.read(code));
    expect(raw).not.toContain(grant.secret);
    expect(raw).toContain(hashSecret(grant.secret));
  });

  it('resume returns the events missed since lastSeq; a wrong secret gets a fresh seat instead', async () => {
    const code = await rooms.createRoom(false);
    const a = await rooms.join(code, who(1));
    const b = await rooms.join(code, who(2));
    if (!a.ok || !b.ok) {
      throw new Error('join failed');
    }
    await rooms.chat(code, a.playerId, 'conn-1', 1, 'one');
    await rooms.disconnect(code, b.playerId, 'conn-2');
    await rooms.chat(code, a.playerId, 'conn-1', 2, 'two');
    await rooms.goto(code, a.playerId, 'conn-1', { lat: 1, lon: 2, label: 'there' });

    const back = await rooms.resume(code, { ...who(2), connId: 'conn-2b', playerId: b.playerId, secret: b.secret, lastSeq: 1 });
    expect(back.ok && back.resumed).toBe(true);
    expect(back.ok && back.playerId).toBe(b.playerId);
    expect(back.ok && back.backlog.map((e) => [e.type, e.seq])).toEqual([
      ['chat', 2],
      ['goto', 3],
    ]);
    expect(back.ok && back.lastSeq).toBe(3);

    const intruder = await rooms.resume(code, { ...who(3), playerId: a.playerId, secret: randomSecret(), lastSeq: 0 });
    expect(intruder.ok && intruder.resumed).toBe(false);
    expect(intruder.ok && intruder.playerId).not.toBe(a.playerId);
    expect(intruder.ok && intruder.backlog).toEqual([]);
    // The real owner still holds the seat.
    expect((await store.read(code))?.seats[a.playerId]).toMatchObject({ cn: 'conn-1', c: 1 });
  });

  it('the last player leaving deletes the room at once', async () => {
    const code = await rooms.createRoom(true);
    const a = await rooms.join(code, who(1));
    if (!a.ok) {
      throw new Error('join failed');
    }
    expect((await rooms.listPublic()).map((r) => r.code)).toEqual([code]);
    const pulse = await rooms.leave(code, a.playerId, 'conn-1');
    expect(pulse.exists).toBe(false);
    expect(await store.read(code)).toBeNull();
    expect(await store.readLog(code)).toEqual([]);
    vi.advanceTimersByTime(3000);
    expect(await rooms.listPublic()).toEqual([]);
  });

  it('a room nobody refreshes expires by itself (the backstop for crashed instances)', async () => {
    const code = await rooms.createRoom(true);
    await rooms.join(code, who(1));
    vi.advanceTimersByTime(DEFAULT_SERVER_CONFIG.roomTtlMs - 1);
    expect(await store.read(code)).not.toBeNull();
    vi.advanceTimersByTime(2);
    expect(await store.read(code)).toBeNull();
    expect(await rooms.listPublic()).toEqual([]);
  });

  it('a created room that nobody joins expires after a minute and is never listed', async () => {
    const code = await rooms.createRoom(true);
    expect(await rooms.listPublic()).toEqual([]);
    vi.advanceTimersByTime(DEFAULT_SERVER_CONFIG.emptyRoomTtlMs + 1);
    expect(await store.read(code)).toBeNull();
  });

  it('lists only public rooms, with live player counts', async () => {
    const open = await rooms.createRoom(true);
    const hidden = await rooms.createRoom(false);
    await rooms.join(open, who(1));
    const second = await rooms.join(open, who(2));
    await rooms.join(hidden, who(3));
    expect(await rooms.listPublic()).toEqual([
      { code: open, players: 2, maxPlayers: 16, createdAt: 1_797_000_000_000 },
    ]);
    // A player in the grace period still counts; once it is over they do not.
    if (!second.ok) {
      throw new Error('join failed');
    }
    await rooms.disconnect(open, second.playerId, 'conn-2');
    vi.advanceTimersByTime(DEFAULT_SERVER_CONFIG.graceMs + 1);
    expect((await rooms.listPublic())[0].players).toBe(1);
  });

  it('publishes one envelope per change, in version order, with the instances serving the room', async () => {
    const code = await rooms.createRoom(false);
    const heard: ChannelMessage[] = [];
    await rooms.subscribe(code, (message) => heard.push(message));
    const other = new Rooms(store, 'inst-b', DEFAULT_SERVER_CONFIG);
    const a = await rooms.join(code, who(1));
    const b = await other.join(code, who(2));
    if (!a.ok || !b.ok) {
      throw new Error('join failed');
    }
    await other.disconnect(code, b.playerId, 'conn-2');
    await Promise.resolve();
    const envelopes = heard.filter((m) => m.k === 'ev');
    expect(envelopes.map((m) => m.v)).toEqual([2, 3, 4]);
    expect(envelopes.map((m) => m.inst)).toEqual([['inst-a'], ['inst-a', 'inst-b'], ['inst-a']]);
    expect(envelopes.map((m) => m.ev.map((e) => e.e))).toEqual([['join', 'host'], ['join'], []]);
    expect(envelopes[2].next).toBe(Date.now() + DEFAULT_SERVER_CONFIG.graceMs);
  });

  it('counts per-IP attempts in one-minute windows', async () => {
    expect(await rooms.allow('create', '198.51.100.1', 2)).toBe(true);
    expect(await rooms.allow('create', '198.51.100.1', 2)).toBe(true);
    expect(await rooms.allow('create', '198.51.100.1', 2)).toBe(false);
    expect(await rooms.allow('create', '198.51.100.2', 2)).toBe(true);
    expect(await rooms.allow('conn', '198.51.100.1', 2)).toBe(true);
    vi.advanceTimersByTime(60_001);
    expect(await rooms.allow('create', '198.51.100.1', 2)).toBe(true);
  });
});

describe('server configuration', () => {
  it('has the documented defaults', () => {
    expect(loadServerConfig({})).toEqual(DEFAULT_SERVER_CONFIG);
    expect(DEFAULT_SERVER_CONFIG).toMatchObject({
      stateHz: 15,
      redisStateHz: 10,
      maxLifetimeMs: 295_000,
      migrateLeadMs: 30_000,
      graceMs: 15_000,
    });
  });

  it('reads overrides, ignores nonsense, and keeps leases longer than two heartbeats', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const config = loadServerConfig({
      OPEN_SKIES_REDIS_STATE_HZ: '5',
      OPEN_SKIES_STATE_HZ: '60',
      OPEN_SKIES_WS_MAX_LIFETIME_MS: 'soon',
      OPEN_SKIES_HEARTBEAT_MS: '30000',
      OPEN_SKIES_SEAT_LEASE_MS: '1000',
    });
    expect(config.redisStateHz).toBe(5);
    expect(config.stateHz).toBe(15);
    expect(config.maxLifetimeMs).toBe(295_000);
    expect(config.leaseMs).toBe(60_000);
    expect(config.roomTtlMs).toBeGreaterThanOrEqual(config.leaseMs + config.heartbeatMs);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
