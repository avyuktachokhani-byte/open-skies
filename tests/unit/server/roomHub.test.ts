import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SERVER_CONFIG, type ServerConfig } from '@/server/config';
import { MemoryRoomStore } from '@/server/memoryRoomStore';
import { STRIKE_LIMIT, TOTAL_LIMIT } from '@/server/rateLimit';
import { RoomHub } from '@/server/roomHub';
import { Rooms } from '@/server/rooms';
import { CloseCode, isRoomCode, MAX_PLAYERS, PROTOCOL_VERSION, randomSecretForTests } from './protocolTestUtils';
import { connect, FakeSocket, flush, join, state } from './helpers';

const START = 1_797_000_000_000;

describe('RoomHub on MemoryRoomStore', () => {
  let store: MemoryRoomStore;
  let hub: RoomHub;

  const makeHub = (config: Partial<ServerConfig> = {}, instanceId = 'inst-a') =>
    new RoomHub({ store, config: { ...DEFAULT_SERVER_CONFIG, ...config }, instanceId });

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    store = new MemoryRoomStore();
    hub = makeHub();
  });

  /** Shuts a hub down while the fake clock runs, so that its last store updates can complete. */
  const stop = async (target: RoomHub) => {
    const done = target.shutdown();
    await vi.advanceTimersByTimeAsync(2000);
    await done;
  };

  afterEach(async () => {
    await stop(hub);
    vi.useRealTimers();
  });

  describe('joining', () => {
    it('create: the creator is welcomed as host of a new room with a valid code', async () => {
      const a = await join(hub, { nick: '  Amelia\u0007  ', aircraft: 'da62', create: { public: true } });
      expect(isRoomCode(a.welcome.room.code)).toBe(true);
      expect(a.welcome).toMatchObject({
        version: PROTOCOL_VERSION,
        resumed: false,
        serverTime: START,
        lastSeq: 0,
        backlog: [],
        room: { public: true, hostId: a.id, players: [{ id: a.id, nick: 'Amelia', aircraft: 'da62', order: 1 }] },
      });
      // Nothing but the welcome: no echo of the player's own join.
      expect(a.socket.messages().map((m) => m.type)).toEqual(['welcome']);
    });

    it('join by code: the newcomer gets the full player list, the others a playerJoined', async () => {
      const a = await join(hub, { nick: 'Amelia', create: { public: false } });
      const b = await join(hub, { nick: 'Bessie', aircraft: 'a320neo', room: a.welcome.room.code });
      expect(b.welcome.room.hostId).toBe(a.id);
      expect(b.welcome.room.players.map((p) => p.nick)).toEqual(['Amelia', 'Bessie']);
      expect(a.socket.of('playerJoined')).toEqual([
        { type: 'playerJoined', player: { id: b.id, nick: 'Bessie', aircraft: 'a320neo', order: 2 } },
      ]);
      expect(b.socket.of('playerJoined')).toEqual([]);
      expect(b.welcome.secret).not.toBe(a.welcome.secret);
    });

    it('an unknown room code is refused with room-not-found and the socket closed', async () => {
      const socket = await connect(hub, { room: 'ZZZZZZ' });
      expect(socket.errors()).toEqual(['room-not-found']);
      expect(socket.closed).toEqual({ code: CloseCode.Rejected, reason: 'room-not-found' });
    });

    it('the 17th player is refused with room-full; a seat freed by a leave can be taken', async () => {
      const first = await join(hub, { create: { public: false }, ip: '198.51.100.1' });
      const code = first.welcome.room.code;
      const others = [];
      for (let i = 2; i <= MAX_PLAYERS; i += 1) {
        others.push(await join(hub, { nick: `Pilot ${i}`, room: code, ip: `198.51.100.${i}` }));
      }
      expect(others[others.length - 1].welcome.room.players).toHaveLength(MAX_PLAYERS);

      const refused = await connect(hub, { nick: 'Seventeen', room: code, ip: '198.51.100.17' });
      expect(refused.of('welcome')).toEqual([]);
      expect(refused.errors()).toEqual(['room-full']);
      expect(refused.closed?.code).toBe(CloseCode.Rejected);
      expect(first.socket.of('playerJoined')).toHaveLength(MAX_PLAYERS - 1);

      others[3].socket.receive({ type: 'leave' });
      await flush();
      const late = await join(hub, { nick: 'Seventeen', room: code, ip: '198.51.100.17' });
      expect(late.welcome.room.players).toHaveLength(MAX_PLAYERS);
    });

    it('a hello with another protocol version or an empty nickname is refused with the matching code', async () => {
      const old = new FakeSocket();
      hub.attach(old, { ip: '203.0.113.1' });
      old.receive(JSON.stringify({ t: 'h', v: PROTOCOL_VERSION + 1, n: 'Amelia', a: 'c172s', c: { p: false } }));
      await flush();
      expect(old.errors()).toEqual(['version-mismatch']);
      expect(old.closed).toEqual({ code: CloseCode.Rejected, reason: 'version-mismatch' });

      const nameless = new FakeSocket();
      hub.attach(nameless, { ip: '203.0.113.1' });
      nameless.receive(JSON.stringify({ t: 'h', v: PROTOCOL_VERSION, n: ' ​ ', a: 'c172s', c: { p: false } }));
      await flush();
      expect(nameless.errors()).toEqual(['nick-invalid']);
      expect(nameless.closed?.code).toBe(CloseCode.Rejected);
    });

    it('hello is accepted once; a second one and messages before the first are bad-message', async () => {
      const early = new FakeSocket();
      hub.attach(early, { ip: '203.0.113.1' });
      early.receive({ type: 'chat', id: 1, text: 'hi' });
      await flush();
      expect(early.errors()).toEqual(['bad-message']);

      const a = await join(hub, { create: { public: false } });
      a.socket.receive({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Again', aircraft: 'c172s', create: { public: true } });
      await flush();
      expect(a.socket.errors()).toEqual(['bad-message']);
      expect(a.socket.of('welcome')).toHaveLength(1);
    });
  });

  describe('leaving and host hand-over', () => {
    it('host leaves → playerLeft and hostChanged to the longest-seated remaining player', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      const c = await join(hub, { nick: 'C', room: code });
      a.socket.receive({ type: 'leave' });
      await flush();
      expect(a.socket.closed).toEqual({ code: CloseCode.Normal, reason: 'left' });
      for (const member of [b, c]) {
        expect(member.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: a.id }]);
        expect(member.socket.of('hostChanged')).toEqual([{ type: 'hostChanged', hostId: b.id }]);
      }
      // The new host may now use "Everyone go to…".
      b.socket.receive({ type: 'goto', lat: 1, lon: 2, label: 'x' });
      await flush();
      expect(c.socket.of('goto')).toHaveLength(1);
    });

    it('the last player leaving deletes the room immediately', async () => {
      const a = await join(hub, { create: { public: true } });
      const code = a.welcome.room.code;
      expect(await store.read(code)).not.toBeNull();
      a.socket.receive({ type: 'leave' });
      await flush();
      expect(await store.read(code)).toBeNull();
      expect(await hub.rooms.listPublic()).toEqual([]);
      expect(hub.stats()).toMatchObject({ connections: 0, rooms: 0 });
      const late = await connect(hub, { room: code });
      expect(late.errors()).toEqual(['room-not-found']);
    });
  });

  describe('grace period and resume', () => {
    it('a dropped socket is not announced; the player resumes silently with id and secret', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      a.socket.clear();

      b.socket.drop();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs - 1000);
      expect(a.socket.messages()).toEqual([]);

      const back = await join(hub, { nick: 'B', room: code, resume: { playerId: b.id, secret: b.welcome.secret, lastSeq: 0 } });
      expect(back.welcome).toMatchObject({ you: b.id, secret: b.welcome.secret, resumed: true });
      expect(back.welcome.room.players.map((p) => p.id)).toEqual([a.id, b.id]);

      // The resumed socket is fully in the room: its states reach the other player.
      back.socket.receive({ type: 'state', state: state({ t: 10 }) });
      await vi.advanceTimersByTimeAsync(100);
      expect(a.socket.of('states')[0].states.map((s) => s.id)).toEqual([b.id]);

      // Long after the original grace period nobody has heard of a leave or a join.
      a.socket.clear();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 5000);
      expect(a.socket.messages()).toEqual([]);
      expect(a.socket.closed).toBeNull();
      expect(Object.keys((await store.read(code))?.seats ?? {})).toHaveLength(2);
    });

    it('without a resume the player is announced gone when the grace period ends, not before', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      a.socket.clear();
      b.socket.drop();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs - 100);
      expect(a.socket.of('playerLeft')).toEqual([]);
      await vi.advanceTimersByTimeAsync(400);
      expect(a.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: b.id }]);
    });

    it('a host who drops stays host during the grace period and hands over when it ends', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      a.socket.drop();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs - 100);
      expect(b.socket.of('hostChanged')).toEqual([]);
      b.socket.receive({ type: 'goto', lat: 0, lon: 0, label: '' });
      await flush();
      expect(b.socket.errors()).toEqual(['not-host']);
      await vi.advanceTimersByTimeAsync(400);
      expect(b.socket.of('hostChanged')).toEqual([{ type: 'hostChanged', hostId: b.id }]);
    });

    it('a resume after the grace period, or with a wrong secret, gets a new seat instead', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });

      const thief = await join(hub, { nick: 'Thief', room: code, resume: { playerId: b.id, secret: randomSecretForTests(), lastSeq: 0 } });
      expect(thief.welcome.resumed).toBe(false);
      expect(thief.id).not.toBe(b.id);
      expect(b.socket.closed).toBeNull();

      b.socket.drop();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 500);
      const late = await join(hub, { nick: 'B', room: code, resume: { playerId: b.id, secret: b.welcome.secret, lastSeq: 0 } });
      expect(late.welcome.resumed).toBe(false);
      expect(late.id).not.toBe(b.id);
      expect(a.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: b.id }]);
    });

    it('the last player dropping: the room survives the grace period for a resume, then is deleted', async () => {
      const a = await join(hub, { create: { public: true } });
      const code = a.welcome.room.code;
      a.socket.drop();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs - 500);
      expect(await store.read(code)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await store.read(code)).toBeNull();
    });

    it('make-before-break: resuming while the old socket is open closes the old one, and nobody notices', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      a.socket.receive({ type: 'chat', id: 1, text: 'before' });
      await flush();
      a.socket.clear();

      const b2 = await join(hub, { nick: 'B', room: code, resume: { playerId: b.id, secret: b.welcome.secret, lastSeq: 1 } });
      expect(b2.welcome).toMatchObject({ you: b.id, resumed: true, lastSeq: 1, backlog: [] });
      expect(b.socket.closed).toEqual({ code: CloseCode.Superseded, reason: 'superseded' });
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 5000);
      expect(a.socket.messages()).toEqual([]);
      expect(a.socket.closed).toBeNull();

      // Chat now reaches the new socket only.
      const before = b.socket.sent.length;
      a.socket.receive({ type: 'chat', id: 2, text: 'after' });
      await flush();
      expect(b2.socket.of('chat').map((m) => m.text)).toEqual(['after']);
      expect(b.socket.sent.length).toBe(before);
    });

    it('a resume replays the chat and goto events missed since lastSeq', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      a.socket.receive({ type: 'chat', id: 1, text: 'one' });
      await flush();
      b.socket.drop();
      a.socket.receive({ type: 'chat', id: 2, text: 'two' });
      a.socket.receive({ type: 'goto', lat: 10, lon: 20, label: 'meet here' });
      await flush();
      const back = await join(hub, { nick: 'B', room: code, resume: { playerId: b.id, secret: b.welcome.secret, lastSeq: 1 } });
      expect(back.welcome.lastSeq).toBe(3);
      expect(back.welcome.backlog.map((e) => (e.type === 'chat' ? e.text : e.label))).toEqual(['two', 'meet here']);
    });
  });

  describe('chat and goto', () => {
    it('chat is sanitised, stamped by the server and delivered to everyone including the sender', async () => {
      const a = await join(hub, { nick: 'Amelia', create: { public: false } });
      const b = await join(hub, { nick: 'Bessie', room: a.welcome.room.code });
      vi.setSystemTime(START + 5000);
      // Raw frame: control characters, a bidi override, runs of whitespace, and forged fields.
      b.socket.receive(JSON.stringify({ t: 'c', i: 1, m: '  gear\u0000 ‮  down \n now  ' }));
      await flush();
      const expected = { type: 'chat', seq: 1, from: b.id, nick: 'Bessie', text: 'gear down now', ts: START + 5000 };
      expect(a.socket.of('chat')).toEqual([expected]);
      expect(b.socket.of('chat')).toEqual([expected]);
      expect(b.socket.of('chatAck')).toEqual([{ type: 'chatAck', id: 1 }]);
    });

    it('a frame that tries to set the sender or the timestamp is rejected outright', async () => {
      const a = await join(hub, { nick: 'Amelia', create: { public: false } });
      a.socket.receive(JSON.stringify({ t: 'c', i: 1, m: 'hi', f: 'someone', n: 'Admin', ts: 1 }));
      await flush();
      expect(a.socket.errors()).toEqual(['bad-message']);
      expect(a.socket.of('chat')).toEqual([]);
    });

    it('a resent chat message is acknowledged but not shown twice', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      a.socket.receive({ type: 'chat', id: 1, text: 'once' });
      await flush();
      a.socket.receive({ type: 'chat', id: 1, text: 'once' });
      await flush();
      expect(b.socket.of('chat')).toHaveLength(1);
      expect(a.socket.of('chatAck')).toHaveLength(2);
    });

    it('goto: only the host; everyone (host included) receives it with the host’s name', async () => {
      const a = await join(hub, { nick: 'Amelia', create: { public: false } });
      const b = await join(hub, { nick: 'Bessie', room: a.welcome.room.code });
      b.socket.receive({ type: 'goto', lat: 48.8584, lon: 2.2945, label: 'Eiffel Tower' });
      await flush();
      expect(b.socket.errors()).toEqual(['not-host']);
      expect(a.socket.of('goto')).toEqual([]);

      a.socket.receive({ type: 'goto', lat: 48.8584, lon: 2.2945, label: ' Eiffel\tTower ' });
      await flush();
      const expected = { type: 'goto', seq: 1, from: a.id, nick: 'Amelia', lat: 48.8584, lon: 2.2945, label: 'Eiffel Tower', ts: START };
      expect(a.socket.of('goto')).toEqual([expected]);
      expect(b.socket.of('goto')).toEqual([expected]);
    });

    it('setAircraft is announced to the others and shows in later snapshots', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      b.socket.receive({ type: 'setAircraft', aircraft: 'b789' });
      await flush();
      expect(a.socket.of('aircraftChanged')).toEqual([{ type: 'aircraftChanged', playerId: b.id, aircraft: 'b789' }]);
      const c = await join(hub, { nick: 'C', room: a.welcome.room.code });
      expect(c.welcome.room.players.find((p) => p.id === b.id)?.aircraft).toBe('b789');
    });
  });

  describe('state relay', () => {
    it('batches the other players’ fresh states at 15 Hz and never echoes a player’s own', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      const c = await join(hub, { nick: 'C', room: code });
      for (const s of [a, b, c]) {
        s.socket.clear();
      }
      // A and B send at 15 Hz for two seconds; C only listens.
      for (let i = 0; i < 30; i += 1) {
        a.socket.receive({ type: 'state', state: state({ lon: 8 + i * 1e-4, t: i * 66.667 }) });
        b.socket.receive({ type: 'state', state: state({ lat: 46, t: i * 66.667, aircraft: 'a359' }) });
        await vi.advanceTimersByTimeAsync(1000 / 15);
      }
      const framesC = c.socket.of('states');
      expect(framesC.length).toBeGreaterThanOrEqual(29);
      expect(framesC.length).toBeLessThanOrEqual(30);
      expect(framesC.every((f) => f.states.map((s) => s.id).join() === [a.id, b.id].join())).toBe(true);
      expect(framesC[5].states[0].state).toEqual(state({ lon: 8.0005, t: 333.335 }));
      expect(framesC[5].states[1].state.aircraft).toBe('a359');
      // A sees only B, B only A.
      expect(a.socket.of('states').every((f) => f.states.length === 1 && f.states[0].id === b.id)).toBe(true);
      expect(b.socket.of('states').every((f) => f.states.length === 1 && f.states[0].id === a.id)).toBe(true);
      // Nobody sends: nothing is relayed (a state is forwarded once, not repeated).
      c.socket.clear();
      await vi.advanceTimersByTimeAsync(1000);
      expect(c.socket.of('states')).toEqual([]);
    });

    it('a client sending faster than 15 Hz is still relayed at 15 Hz, with the newest state each time', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      b.socket.clear();
      // 20 states per second (the most the server accepts without objection) for one second.
      for (let i = 0; i < 20; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i * 50 }) });
        await vi.advanceTimersByTimeAsync(50);
      }
      const frames = b.socket.of('states');
      expect(frames.length).toBeGreaterThanOrEqual(14);
      expect(frames.length).toBeLessThanOrEqual(15);
      const times = frames.map((f) => f.states[0].state.t);
      expect([...times].sort((x, y) => x - y)).toEqual(times);
      expect(a.socket.errors()).toEqual([]);
    });

    it('an out-of-range state is rejected and not relayed', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      b.socket.clear();
      a.socket.receive(JSON.stringify({ t: 's', s: [91, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }));
      await vi.advanceTimersByTimeAsync(200);
      expect(a.socket.errors()).toEqual(['bad-message']);
      expect(b.socket.of('states')).toEqual([]);
    });

    it('a single instance never publishes states to the store', async () => {
      const publish = vi.spyOn(store, 'publish');
      const a = await join(hub, { nick: 'A', create: { public: false } });
      await join(hub, { nick: 'B', room: a.welcome.room.code });
      for (let i = 0; i < 30; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i * 66 }) });
        await vi.advanceTimersByTimeAsync(66);
      }
      expect(publish).not.toHaveBeenCalled();
    });
  });

  describe('abuse', () => {
    it('chat beyond the burst of five is answered with rate-limited and not delivered', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      for (let i = 1; i <= 8; i += 1) {
        a.socket.receive({ type: 'chat', id: i, text: `message ${i}` });
      }
      await flush();
      expect(b.socket.of('chat').map((m) => m.text)).toEqual(['message 1', 'message 2', 'message 3', 'message 4', 'message 5']);
      expect(a.socket.errors()).toEqual(['rate-limited', 'rate-limited', 'rate-limited']);
      expect(a.socket.closed).toBeNull();
      // One second later one more is allowed.
      await vi.advanceTimersByTimeAsync(1000);
      a.socket.receive({ type: 'chat', id: 9, text: 'patient now' });
      await flush();
      expect(b.socket.of('chat')).toHaveLength(6);
    });

    it('goto more often than once per five seconds is refused', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      a.socket.receive({ type: 'goto', lat: 1, lon: 1, label: 'one' });
      a.socket.receive({ type: 'goto', lat: 2, lon: 2, label: 'two' });
      await flush();
      expect(a.socket.of('goto').map((g) => g.label)).toEqual(['one']);
      expect(a.socket.errors()).toEqual(['rate-limited']);
      await vi.advanceTimersByTimeAsync(5000);
      a.socket.receive({ type: 'goto', lat: 3, lon: 3, label: 'three' });
      await flush();
      expect(a.socket.of('goto').map((g) => g.label)).toEqual(['one', 'three']);
    });

    it('a flood of states is cut off: the connection is closed with 1008 after the allowance', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      for (let i = 0; i < 500 && a.socket.readyState === 1; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i }) });
      }
      await flush();
      expect(a.socket.closed).toEqual({ code: CloseCode.PolicyViolation, reason: 'rate-limited' });
      expect(a.socket.errors()).toEqual(['rate-limited']);
      // The seat goes through the normal grace period; the room carries on.
      expect(b.socket.closed).toBeNull();
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 500);
      expect(b.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: a.id }]);
    });

    it('a flood of garbage is closed with 1008 after one bad-message reply per frame', async () => {
      const socket = new FakeSocket();
      hub.attach(socket, { ip: '203.0.113.9' });
      let sent = 0;
      while (socket.readyState === 1 && sent < 1000) {
        socket.receive('{"nonsense":true}');
        sent += 1;
      }
      await flush();
      expect(sent).toBe(STRIKE_LIMIT[1] + 1);
      expect(socket.closed).toEqual({ code: CloseCode.PolicyViolation, reason: 'rate-limited' });
      expect(socket.errors().filter((c) => c === 'bad-message')).toHaveLength(STRIKE_LIMIT[1] + 1);
    });

    it('a flood of valid pings exhausts the overall frame allowance', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      let sent = 0;
      while (a.socket.readyState === 1 && sent < 1000) {
        a.socket.receive({ type: 'ping', clientTime: START });
        sent += 1;
      }
      expect(sent).toBeLessThanOrEqual(TOTAL_LIMIT[1] + STRIKE_LIMIT[1] + 1);
      expect(a.socket.closed?.code).toBe(CloseCode.PolicyViolation);
    });

    it('binary frames are not part of the protocol', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      a.socket.receive(new Uint8Array([1, 2, 3]), true);
      await flush();
      expect(a.socket.errors()).toEqual(['bad-message']);
    });

    it('limits connection attempts per IP', async () => {
      hub = makeHub({ ipConnectionsPerMinute: 3 });
      const first = await join(hub, { create: { public: false }, ip: '198.51.100.50' });
      await join(hub, { room: first.welcome.room.code, ip: '198.51.100.50' });
      await join(hub, { room: first.welcome.room.code, ip: '198.51.100.50' });
      const fourth = await connect(hub, { room: first.welcome.room.code, ip: '198.51.100.50' });
      expect(fourth.of('welcome')).toEqual([]);
      expect(fourth.errors()).toEqual(['rate-limited']);
      expect(fourth.closed).toEqual({ code: CloseCode.PolicyViolation, reason: 'rate-limited' });
      // Another address is unaffected; a minute later the first one is welcome again.
      await join(hub, { room: first.welcome.room.code, ip: '198.51.100.51' });
      await vi.advanceTimersByTimeAsync(60_000);
      await join(hub, { create: { public: false }, ip: '198.51.100.50' });
    });

    it('limits room creation per IP', async () => {
      hub = makeHub({ ipRoomCreatesPerMinute: 2 });
      await join(hub, { create: { public: false }, ip: '198.51.100.60' });
      await join(hub, { create: { public: false }, ip: '198.51.100.60' });
      const third = await connect(hub, { create: { public: false }, ip: '198.51.100.60' });
      expect(third.errors()).toEqual(['rate-limited']);
      expect(third.closed?.code).toBe(CloseCode.Rejected);
    });
  });

  describe('timeouts and the connection deadline', () => {
    it('a socket that never says hello is closed', async () => {
      const socket = new FakeSocket();
      hub.attach(socket, { ip: '203.0.113.1' });
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.helloTimeoutMs + 5000);
      expect(socket.closed).toEqual({ code: CloseCode.Idle, reason: 'no hello' });
    });

    it('a silent member is closed after the idle timeout; one that pings is not', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      for (let elapsed = 0; elapsed < DEFAULT_SERVER_CONFIG.idleTimeoutMs + 6000; elapsed += 5000) {
        a.socket.receive({ type: 'ping', clientTime: Date.now() });
        await vi.advanceTimersByTimeAsync(5000);
      }
      expect(a.socket.closed).toBeNull();
      expect(a.socket.of('pong').length).toBeGreaterThan(5);
      expect(a.socket.of('pong')[0]).toEqual({ type: 'pong', clientTime: START, serverTime: START });
      expect(b.socket.closed).toEqual({ code: CloseCode.Idle, reason: 'idle' });
    });

    it('sends migrate 30 s before the deadline and closes normally at 295 s; the seat is kept for a resume', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const b = await join(hub, { nick: 'B', room: a.welcome.room.code });
      const keepAlive = setInterval(() => {
        a.socket.receive({ type: 'ping', clientTime: Date.now() });
        b.socket.receive({ type: 'ping', clientTime: Date.now() });
      }, 5000);

      await vi.advanceTimersByTimeAsync(264_900);
      expect(a.socket.of('migrate')).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(a.socket.of('migrate')).toHaveLength(1);
      expect(a.socket.of('migrate')[0].closesInMs).toBeGreaterThan(29_800);
      expect(a.socket.of('migrate')[0].closesInMs).toBeLessThanOrEqual(30_000);
      expect(a.socket.closed).toBeNull();

      await vi.advanceTimersByTimeAsync(30_000);
      clearInterval(keepAlive);
      expect(a.socket.closed).toEqual({ code: CloseCode.Normal, reason: 'deadline' });
      expect(b.socket.closed).toEqual({ code: CloseCode.Normal, reason: 'deadline' });
      // Both seats wait in their grace period: either player can come back as themselves.
      const back = await join(hub, {
        nick: 'A',
        room: a.welcome.room.code,
        resume: { playerId: a.id, secret: a.welcome.secret, lastSeq: 0 },
      });
      expect(back.welcome.resumed).toBe(true);
      expect(back.welcome.room.players).toHaveLength(2);
    });

    it('the deadline counts from when the platform accepted the connection', async () => {
      const socket = new FakeSocket();
      hub.attach(socket, { ip: '203.0.113.1', acceptedAt: START - 290_000 });
      socket.receive({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Late', aircraft: 'c172s', create: { public: false } });
      await vi.advanceTimersByTimeAsync(4_900);
      expect(socket.closed).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(socket.closed).toEqual({ code: CloseCode.Normal, reason: 'deadline' });
    });

    it('a deadline announced by the platform wins when it is earlier: migrate 35 s and close 5 s before it', async () => {
      const socket = new FakeSocket();
      hub.attach(socket, { ip: '203.0.113.1', acceptedAt: START, deadlineAt: START + 100_000 });
      socket.receive({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Short', aircraft: 'c172s', create: { public: false } });
      const keepAlive = setInterval(() => socket.receive({ type: 'ping', clientTime: Date.now() }), 5000);
      await vi.advanceTimersByTimeAsync(64_900);
      expect(socket.of('migrate')).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(socket.of('migrate')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(29_800);
      expect(socket.closed).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      clearInterval(keepAlive);
      expect(socket.closed).toEqual({ code: CloseCode.Normal, reason: 'deadline' });

      // A later deadline than the configured lifetime changes nothing.
      const late = new FakeSocket();
      hub.attach(late, { ip: '203.0.113.1', deadlineAt: Date.now() + 3_600_000 });
      late.receive({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Long', aircraft: 'c172s', create: { public: false } });
      const lateAlive = setInterval(() => late.receive({ type: 'ping', clientTime: Date.now() }), 5000);
      await vi.advanceTimersByTimeAsync(294_900);
      expect(late.closed).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      clearInterval(lateAlive);
      expect(late.closed).toEqual({ code: CloseCode.Normal, reason: 'deadline' });
    });
  });

  describe('shutdown', () => {
    it('tells clients to reconnect, closes with 1001 and keeps their seats for the grace period', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      await stop(hub);
      expect(a.socket.errors()).toEqual(['server-closing']);
      expect(a.socket.closed).toEqual({ code: CloseCode.GoingAway, reason: 'server-closing' });
      expect((await store.read(code))?.seats[a.id]).toMatchObject({ c: 0 });

      const refused = new FakeSocket();
      hub.attach(refused, { ip: '203.0.113.1' });
      expect(refused.errors()).toEqual(['server-closing']);

      // Another instance takes the player back.
      const other = makeHub({}, 'inst-b');
      const back = await join(other, { nick: 'A', room: code, resume: { playerId: a.id, secret: a.welcome.secret, lastSeq: 0 } });
      expect(back.welcome.resumed).toBe(true);
      await stop(other);
    });
  });

  describe('two instances sharing one store', () => {
    let other: RoomHub;

    beforeEach(() => {
      other = makeHub({}, 'inst-b');
    });

    afterEach(async () => {
      await stop(other);
    });

    it('join, chat, goto and leave fan out across instances in the same order for everyone', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(other, { nick: 'B', room: code });
      expect(a.socket.of('playerJoined').map((m) => m.player.id)).toEqual([b.id]);

      a.socket.receive({ type: 'chat', id: 1, text: 'from A' });
      b.socket.receive({ type: 'chat', id: 1, text: 'from B' });
      a.socket.receive({ type: 'goto', lat: 5, lon: 6, label: 'rendezvous' });
      // The two instances race for the room record; the loser retries a few milliseconds later.
      await vi.advanceTimersByTimeAsync(500);
      const seen = (s: FakeSocket) =>
        s
          .messages()
          .filter((m) => m.type === 'chat' || m.type === 'goto')
          .map((m) => (m.type === 'chat' ? `${m.seq}:${m.text}` : m.type === 'goto' ? `${m.seq}:${m.label}` : ''));
      expect(seen(a.socket)).toHaveLength(3);
      expect(seen(b.socket)).toEqual(seen(a.socket));
      expect(seen(a.socket).map((entry) => Number(entry.split(':')[0]))).toEqual([1, 2, 3]);

      b.socket.receive({ type: 'goto', lat: 0, lon: 0, label: 'nope' });
      await flush();
      expect(b.socket.errors()).toEqual(['not-host']);

      a.socket.receive({ type: 'leave' });
      await flush();
      expect(b.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: a.id }]);
      expect(b.socket.of('hostChanged')).toEqual([{ type: 'hostChanged', hostId: b.id }]);
    });

    it('states cross instances through the store at the configured 10 Hz, and only while two instances share the room', async () => {
      const publish = vi.spyOn(store, 'publish');
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const a2 = await join(hub, { nick: 'A2', room: code });
      for (let i = 0; i < 15; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i * 66.667 }) });
        await vi.advanceTimersByTimeAsync(1000 / 15);
      }
      expect(publish).not.toHaveBeenCalled();
      expect(a2.socket.of('states').length).toBeGreaterThanOrEqual(14);

      const b = await join(other, { nick: 'B', room: code });
      publish.mockClear();
      a2.socket.clear();
      for (let i = 15; i < 45; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i * 66.667 }) });
        await vi.advanceTimersByTimeAsync(1000 / 15);
      }
      // Two seconds: 15 Hz to the player on the same instance, 10 Hz through the store to the other.
      expect(a2.socket.of('states').length).toBeGreaterThanOrEqual(29);
      expect(publish.mock.calls.length).toBeGreaterThanOrEqual(19);
      expect(publish.mock.calls.length).toBeLessThanOrEqual(21);
      const remote = b.socket.of('states');
      expect(remote.length).toBeGreaterThanOrEqual(19);
      expect(remote.length).toBeLessThanOrEqual(21);
      expect(remote.every((f) => f.states.length === 1 && f.states[0].id === a.id)).toBe(true);

      // B leaves: the room is back on one instance and publishing stops.
      b.socket.receive({ type: 'leave' });
      await flush();
      publish.mockClear();
      for (let i = 45; i < 60; i += 1) {
        a.socket.receive({ type: 'state', state: state({ t: i * 66.667 }) });
        await vi.advanceTimersByTimeAsync(1000 / 15);
      }
      expect(publish).not.toHaveBeenCalled();
    });

    it('a dropped player resumes on the other instance; nobody is told, and the old instance lets go', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      const b = await join(hub, { nick: 'B', room: code });
      a.socket.clear();
      b.socket.drop();
      await vi.advanceTimersByTimeAsync(2000);
      const back = await join(other, { nick: 'B', room: code, resume: { playerId: b.id, secret: b.welcome.secret, lastSeq: 0 } });
      expect(back.welcome).toMatchObject({ you: b.id, resumed: true });
      expect((await store.read(code))?.seats[b.id]).toMatchObject({ i: 'inst-b', c: 1 });
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 5000);
      expect(a.socket.messages()).toEqual([]);
      expect(a.socket.closed).toBeNull();
      expect(Object.keys((await store.read(code))?.seats ?? {})).toHaveLength(2);
    });

    it('make-before-break across instances: the old instance closes the superseded socket', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const moved = await join(other, {
        nick: 'A',
        room: a.welcome.room.code,
        resume: { playerId: a.id, secret: a.welcome.secret, lastSeq: 0 },
      });
      expect(moved.welcome.resumed).toBe(true);
      expect(a.socket.closed).toEqual({ code: CloseCode.Superseded, reason: 'superseded' });
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.graceMs + 5000);
      expect((await store.read(a.welcome.room.code))?.seats[a.id]).toMatchObject({ i: 'inst-b', c: 1 });
      expect(moved.socket.closed).toBeNull();
    });

    it('an instance that dies without a word: its players expire with their lease and are announced gone', async () => {
      const a = await join(hub, { nick: 'A', create: { public: false } });
      const code = a.welcome.room.code;
      // A seat held by an instance that never refreshes it (it crashed right after seating the player).
      const dead = new Rooms(store, 'inst-dead', DEFAULT_SERVER_CONFIG);
      const ghost = await dead.join(code, { nick: 'Ghost', aircraft: 'c172s', connId: 'gone' });
      await flush();
      expect(a.socket.of('playerJoined')).toHaveLength(1);
      const keepAlive = setInterval(() => a.socket.receive({ type: 'ping', clientTime: Date.now() }), 5000);

      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.leaseMs - 1000);
      expect(a.socket.of('playerLeft')).toEqual([]);
      await vi.advanceTimersByTimeAsync(DEFAULT_SERVER_CONFIG.heartbeatMs + 1500);
      clearInterval(keepAlive);
      expect(a.socket.of('playerLeft')).toEqual([{ type: 'playerLeft', playerId: ghost.ok ? ghost.playerId : '' }]);
      // The surviving instance kept its own seat and the room alive all along.
      expect(a.socket.closed).toBeNull();
      expect(Object.keys((await store.read(code))?.seats ?? {})).toEqual([a.id]);
    });
  });
});
