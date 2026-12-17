import { describe, expect, it } from 'vitest';
import { AIRCRAFT_IDS } from '@/sim/types';
import {
  type ClientMessage,
  decodeClient,
  decodeServer,
  encodeClient,
  encodeServer,
  encodeStateEntry,
  encodeStatesFrame,
  MAX_CLIENT_MESSAGE_BYTES,
  MAX_PLAYERS,
  type PlayerState,
  PROTOCOL_VERSION,
  type ServerMessage,
  SPEED_MAX_MS,
  clampPlayerState,
  stateFromWire,
  stateToWire,
} from '@/shared/protocol';

const STATE: PlayerState = {
  lat: 48.85837009,
  lon: 2.29448134,
  alt: 1234.567,
  heading: 359.99,
  pitch: -4.25,
  roll: 31.5,
  vn: 61.23,
  ve: -12.5,
  vd: 2.75,
  aircraft: 'a320neo',
  gear: 0.5,
  flaps: 0.25,
  throttle: 0.83,
  onGround: false,
  t: 123456.789,
};

const PLAYER_A = 'Ab3_-xYz';
const PLAYER_B = 'Q1w2E3r4';
const SECRET = 'abcdefghijklmnopqrstuvwxyzABCDEF';

function roundTripClient(msg: ClientMessage): ClientMessage {
  const result = decodeClient(encodeClient(msg));
  if (!result.ok) {
    throw new Error(`${result.code}: ${result.message}`);
  }
  return result.msg;
}

function roundTripServer(msg: ServerMessage): ServerMessage {
  const result = decodeServer(encodeServer(msg));
  if (!result.ok) {
    throw new Error(`${result.code}: ${result.message}`);
  }
  return result.msg;
}

/** A valid state frame with one element of the wire array replaced. */
function stateFrameWith(index: number, value: unknown): string {
  const wire: unknown[] = [...stateToWire(STATE)];
  wire[index] = value;
  return JSON.stringify({ t: 's', s: wire });
}

describe('client → server round trips', () => {
  it('hello: join, create, resume', () => {
    const join: ClientMessage = { type: 'hello', version: PROTOCOL_VERSION, nick: 'Amelia', aircraft: 'c172s', room: 'ABCDEF' };
    expect(roundTripClient(join)).toEqual(join);
    const create: ClientMessage = {
      type: 'hello',
      version: PROTOCOL_VERSION,
      nick: 'Amelia',
      aircraft: 'b789',
      create: { public: true },
    };
    expect(roundTripClient(create)).toEqual(create);
    const resume: ClientMessage = {
      type: 'hello',
      version: PROTOCOL_VERSION,
      nick: 'Amelia',
      aircraft: 'da62',
      room: 'XYZ234',
      resume: { playerId: PLAYER_A, secret: SECRET, lastSeq: 17 },
    };
    expect(roundTripClient(resume)).toEqual(resume);
  });

  it('state, chat, goto, setAircraft, ping, leave', () => {
    expect(roundTripClient({ type: 'state', state: STATE })).toEqual({ type: 'state', state: STATE });
    expect(roundTripClient({ type: 'chat', id: 3, text: 'hello there' })).toEqual({ type: 'chat', id: 3, text: 'hello there' });
    const goto: ClientMessage = { type: 'goto', lat: -33.8568, lon: 151.2153, label: 'Sydney Opera House' };
    expect(roundTripClient(goto)).toEqual(goto);
    expect(roundTripClient({ type: 'setAircraft', aircraft: 'a359' })).toEqual({ type: 'setAircraft', aircraft: 'a359' });
    expect(roundTripClient({ type: 'ping', clientTime: 1_797_000_000_123 })).toEqual({ type: 'ping', clientTime: 1_797_000_000_123 });
    expect(roundTripClient({ type: 'leave' })).toEqual({ type: 'leave' });
  });

  it('accepts raw bytes as well as strings', () => {
    const bytes = new TextEncoder().encode(encodeClient({ type: 'leave' }));
    expect(decodeClient(bytes)).toEqual({ ok: true, msg: { type: 'leave' } });
    expect(decodeClient(bytes.buffer)).toEqual({ ok: true, msg: { type: 'leave' } });
  });
});

describe('server → client round trips', () => {
  const chat: ServerMessage = { type: 'chat', seq: 4, from: PLAYER_A, nick: 'Amelia', text: 'hi', ts: 1_797_000_000_000 };
  const goto: ServerMessage = {
    type: 'goto',
    seq: 5,
    from: PLAYER_A,
    nick: 'Amelia',
    lat: 27.9881,
    lon: 86.925,
    label: 'Everest',
    ts: 1_797_000_000_500,
  };

  it('every message type', () => {
    const messages: ServerMessage[] = [
      {
        type: 'welcome',
        version: PROTOCOL_VERSION,
        you: PLAYER_B,
        secret: SECRET,
        resumed: true,
        serverTime: 1_797_000_001_000,
        room: {
          code: 'HJKLMN',
          public: true,
          hostId: PLAYER_A,
          players: [
            { id: PLAYER_A, nick: 'Amelia', aircraft: 'c172s', order: 1 },
            { id: PLAYER_B, nick: 'Bessie', aircraft: 'a320neo', order: 2 },
          ],
        },
        lastSeq: 5,
        backlog: [chat, goto],
      },
      { type: 'playerJoined', player: { id: PLAYER_B, nick: 'Bessie', aircraft: 'a320neo', order: 2 } },
      { type: 'playerLeft', playerId: PLAYER_B },
      { type: 'states', states: [{ id: PLAYER_A, state: STATE }] },
      chat,
      goto,
      { type: 'hostChanged', hostId: PLAYER_B },
      { type: 'aircraftChanged', playerId: PLAYER_B, aircraft: 'b789' },
      { type: 'chatAck', id: 9 },
      { type: 'migrate', closesInMs: 30_000 },
      { type: 'pong', clientTime: 1_797_000_000_100, serverTime: 1_797_000_000_140 },
      { type: 'error', code: 'room-full', message: 'This room is full (16 players).' },
    ];
    for (const message of messages) {
      expect(roundTripServer(message)).toEqual(message);
    }
  });

  it('the pre-encoded states frame the server relays decodes like a regular one', () => {
    const frame = encodeStatesFrame([encodeStateEntry(PLAYER_A, STATE), encodeStateEntry(PLAYER_B, { ...STATE, lat: -10 })]);
    expect(frame).toBe(
      encodeServer({
        type: 'states',
        states: [
          { id: PLAYER_A, state: STATE },
          { id: PLAYER_B, state: { ...STATE, lat: -10 } },
        ],
      }),
    );
    const decoded = decodeServer(frame);
    expect(decoded.ok && decoded.msg.type === 'states' && decoded.msg.states.map((s) => s.id)).toEqual([PLAYER_A, PLAYER_B]);
  });

  it('rejects malformed server frames without throwing', () => {
    for (const raw of ['', 'nope', '[]', '{"t":"?"}', '{"t":"l","id":"short"}', '{"t":"e","c":"made-up","m":"x"}', 42, null]) {
      expect(decodeServer(raw).ok).toBe(false);
    }
  });
});

describe('compact encoding', () => {
  it('a state frame is a short array without key names, well under the frame limit', () => {
    const frame = encodeClient({ type: 'state', state: STATE });
    expect(frame).toBe(
      '{"t":"s","s":[48.85837009,2.29448134,1234.567,359.99,-4.25,31.5,61.23,-12.5,2.75,2,0.5,0.25,0.83,0,123456.789]}',
    );
    expect(frame.length).toBeLessThan(160);
  });

  it('a relay frame with fifteen other players fits comfortably in one small message', () => {
    const entries = Array.from({ length: MAX_PLAYERS - 1 }, () => encodeStateEntry(PLAYER_A, STATE));
    expect(encodeStatesFrame(entries).length).toBeLessThan(2048);
  });

  it('rounds to millimetres / centidegrees and survives the trip unchanged afterwards', () => {
    const noisy: PlayerState = { ...STATE, lat: 48.858370091234, alt: 1234.56789, heading: 12.3456789, vn: 61.23456, t: 1000.1234567 };
    const once = stateFromWire(stateToWire(noisy));
    expect(once.lat).toBe(48.85837009);
    expect(once.alt).toBe(1234.568);
    expect(once.heading).toBe(12.35);
    expect(once.vn).toBe(61.23);
    expect(once.t).toBe(1000.123);
    expect(stateFromWire(stateToWire(once))).toEqual(once);
  });
});

describe('invalid client messages are rejected with a stable code', () => {
  const bad = (raw: unknown) => {
    const result = decodeClient(raw);
    expect(result.ok).toBe(false);
    return result.ok ? null : result.code;
  };

  it('not text, not JSON, not an object, unknown type', () => {
    expect(bad(undefined)).toBe('bad-message');
    expect(bad(12)).toBe('bad-message');
    expect(bad({ t: 'x' })).toBe('bad-message');
    expect(bad('')).toBe('bad-message');
    expect(bad('{')).toBe('bad-message');
    expect(bad('null')).toBe('bad-message');
    expect(bad('[1,2,3]')).toBe('bad-message');
    expect(bad('"s"')).toBe('bad-message');
    expect(bad('{"t":"zz"}')).toBe('bad-message');
    expect(bad('{}')).toBe('bad-message');
    expect(bad(new Uint8Array([0xff, 0xfe, 0x7b]))).toBe('bad-message');
  });

  it('unknown or missing fields', () => {
    expect(bad('{"t":"x","extra":1}')).toBe('bad-message');
    expect(bad('{"t":"c","m":"hi"}')).toBe('bad-message');
    expect(bad('{"t":"c","i":1}')).toBe('bad-message');
    expect(bad('{"t":"p"}')).toBe('bad-message');
    expect(bad('{"t":"a","a":"concorde"}')).toBe('bad-message');
    expect(bad('{"t":"s"}')).toBe('bad-message');
  });

  it('a hello with another protocol version', () => {
    const raw = JSON.stringify({ t: 'h', v: PROTOCOL_VERSION + 1, n: 'Amelia', a: 'c172s', r: 'ABCDEF' });
    expect(bad(raw)).toBe('version-mismatch');
    // Even when the rest of that future hello has a shape this version does not know.
    expect(bad(JSON.stringify({ t: 'h', v: 99, future: true }))).toBe('version-mismatch');
  });

  it('a hello with an unusable nickname', () => {
    const hello = (n: string) => JSON.stringify({ t: 'h', v: PROTOCOL_VERSION, n, a: 'c172s', r: 'ABCDEF' });
    expect(bad(hello(''))).toBe('nick-invalid');
    expect(bad(hello('   ​\u0007 '))).toBe('nick-invalid');
    expect(bad(hello('x'.repeat(21)))).toBe('nick-invalid');
    expect(decodeClient(hello('x'.repeat(20))).ok).toBe(true);
  });

  it('a hello with neither or both of room and create, a bad code, or resume without a room', () => {
    const base = { t: 'h', v: PROTOCOL_VERSION, n: 'Amelia', a: 'c172s' };
    expect(bad(JSON.stringify(base))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, r: 'ABCDEF', c: { p: true } }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, r: 'ABCDE' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, r: 'ABCDE0' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, r: 'abcdef' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, c: { p: 'yes' } }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, c: { p: true }, x: { id: PLAYER_A, k: SECRET, q: 0 } }))).toBe('bad-message');
    expect(bad(JSON.stringify({ ...base, r: 'ABCDEF', x: { id: 'tooshort', k: 'short', q: 0 } }))).toBe('bad-message');
  });

  it('state values out of range', () => {
    const cases: [number, unknown][] = [
      [0, 90.0001],
      [0, -91],
      [1, 180.5],
      [1, -181],
      [2, -500.01],
      [2, 30_000.5],
      [3, -0.01],
      [3, 360.01],
      [4, 91],
      [5, -181],
      [6, SPEED_MAX_MS + 1],
      [9, AIRCRAFT_IDS.length],
      [9, 1.5],
      [9, -1],
      [10, 1.01],
      [11, -0.01],
      [12, 2],
      [13, 2],
      [13, true],
      [14, -1],
      [0, '48.8'],
      [2, null],
    ];
    for (const [index, value] of cases) {
      expect(bad(stateFrameWith(index, value)), `element ${index} = ${String(value)}`).toBe('bad-message');
    }
  });

  it('a velocity vector longer than SPEED_MAX_MS although each component is within range', () => {
    const wire: number[] = [...stateToWire(STATE)];
    wire[6] = 700;
    wire[7] = 700;
    wire[8] = 0;
    expect(bad(JSON.stringify({ t: 's', s: wire }))).toBe('bad-message');
    wire[6] = 540;
    wire[7] = 720;
    expect(decodeClient(JSON.stringify({ t: 's', s: wire })).ok).toBe(true);
  });

  it('non-finite numbers, however they are spelled', () => {
    for (const literal of ['1e999', '-1e999', 'NaN', 'Infinity']) {
      const frame = stateFrameWith(2, 0).replace(',0,', `,${literal},`);
      expect(bad(frame), literal).toBe('bad-message');
    }
  });

  it('a state array of the wrong length', () => {
    expect(bad(JSON.stringify({ t: 's', s: stateToWire(STATE).slice(0, 14) }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 's', s: [...stateToWire(STATE), 0] }))).toBe('bad-message');
  });

  it('chat that is empty after sanitising, too long, or without a positive id', () => {
    expect(bad(JSON.stringify({ t: 'c', i: 1, m: ' \n\t ' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'c', i: 1, m: 'x'.repeat(201) }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'c', i: 0, m: 'hi' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'c', i: 1.5, m: 'hi' }))).toBe('bad-message');
    expect(decodeClient(JSON.stringify({ t: 'c', i: 1, m: 'x'.repeat(200) })).ok).toBe(true);
    // 200 astral characters are 200 characters, not 400.
    expect(decodeClient(JSON.stringify({ t: 'c', i: 1, m: '🛩'.repeat(200) })).ok).toBe(true);
  });

  it('goto outside the globe or with an oversized label', () => {
    expect(bad(JSON.stringify({ t: 'g', la: 91, lo: 0, lb: '' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'g', la: 0, lo: 181, lb: '' }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'g', la: 0, lo: 0, lb: 'x'.repeat(81) }))).toBe('bad-message');
    expect(bad(JSON.stringify({ t: 'g', la: 0, lo: 0 }))).toBe('bad-message');
  });

  it('frames above the size limit, measured in bytes', () => {
    const padded = (length: number) => {
      const head = '{"t":"c","i":1,"m":"';
      return `${head}${'a'.repeat(length - head.length - 2)}"}`;
    };
    expect(padded(MAX_CLIENT_MESSAGE_BYTES).length).toBe(MAX_CLIENT_MESSAGE_BYTES);
    const tooBig = decodeClient(padded(MAX_CLIENT_MESSAGE_BYTES + 1));
    expect(tooBig.ok === false && tooBig.message).toMatch(/larger than 2048 bytes/);
    // 700 three-byte characters: 700 UTF-16 units but 2100 bytes.
    const multibyte = decodeClient(`{"t":"c","i":1,"m":"${'€'.repeat(700)}"}`);
    expect(multibyte.ok === false && multibyte.message).toMatch(/larger than 2048 bytes/);
    expect(decodeClient(new Uint8Array(MAX_CLIENT_MESSAGE_BYTES + 1).fill(0x20)).ok).toBe(false);
  });

  it('never throws, whatever arrives', () => {
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    const valid = [
      encodeClient({ type: 'state', state: STATE }),
      encodeClient({ type: 'hello', version: PROTOCOL_VERSION, nick: 'Amelia', aircraft: 'c172s', room: 'ABCDEF' }),
      encodeClient({ type: 'chat', id: 1, text: 'hello' }),
    ];
    for (let i = 0; i < 3000; i += 1) {
      const source = valid[i % valid.length];
      const chars = [...source];
      // Flip, drop or duplicate a few characters of a valid frame.
      for (let k = 0; k < 1 + Math.floor(random() * 4); k += 1) {
        const at = Math.floor(random() * chars.length);
        const roll = random();
        if (roll < 0.34) {
          chars[at] = String.fromCharCode(Math.floor(random() * 0x800));
        } else if (roll < 0.67) {
          chars.splice(at, 1);
        } else {
          chars.splice(at, 0, chars[Math.floor(random() * chars.length)]);
        }
      }
      const mutated = chars.join('');
      expect(() => decodeClient(mutated)).not.toThrow();
      expect(() => decodeServer(mutated)).not.toThrow();
    }
  });
});

describe('clampPlayerState', () => {
  it('turns whatever the local simulation produced into a state the server accepts', () => {
    const wild: PlayerState = {
      lat: 95,
      lon: 190,
      alt: 99_999,
      heading: -10,
      pitch: 120,
      roll: 200,
      vn: 500,
      ve: 500,
      vd: Number.NaN,
      aircraft: 'c172s',
      gear: 1.2,
      flaps: -0.1,
      throttle: Number.POSITIVE_INFINITY,
      onGround: false,
      t: -5,
    };
    const clamped = clampPlayerState(wild);
    expect(clamped.lon).toBeCloseTo(-170, 9);
    expect(clamped.heading).toBeCloseTo(350, 9);
    expect(Math.hypot(clamped.vn, clamped.ve, clamped.vd)).toBeLessThanOrEqual(SPEED_MAX_MS);
    expect(decodeClient(encodeClient({ type: 'state', state: clamped })).ok).toBe(true);
  });

  it('leaves a valid state alone', () => {
    expect(clampPlayerState(STATE)).toEqual(STATE);
  });
});
