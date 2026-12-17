/**
 * Protocol 2: the five fighters on the wire, the 900 m/s speed range and the refusal of
 * protocol-1 clients. The civil aircraft keep the wire indices they had in protocol 1.
 */
import { describe, expect, it } from 'vitest';
import {
  type ClientMessage,
  type PlayerState,
  PROTOCOL_VERSION,
  type ServerMessage,
  SPEED_MAX_MS,
  clampPlayerState,
  decodeClient,
  decodeServer,
  encodeClient,
  encodeServer,
  encodeStateEntry,
  encodeStatesFrame,
  stateFromWire,
  stateToWire,
} from '@/shared/protocol';
import { AIRCRAFT_IDS, CIVIL_AIRCRAFT_IDS, FIGHTER_IDS, type AircraftId } from '@/sim/types';

const STATE: PlayerState = {
  lat: 51.4775,
  lon: -0.4614,
  alt: 11_000,
  heading: 270,
  pitch: 2,
  roll: 0,
  vn: 0,
  ve: -600,
  vd: 0,
  aircraft: 'f16c',
  gear: 0,
  flaps: 0,
  throttle: 1,
  onGround: false,
  t: 5_000,
};

const PLAYER = 'Ab3_-xYz';

function code(raw: string): string | null {
  const result = decodeClient(raw);
  return result.ok ? null : result.code;
}

function stateFrame(state: PlayerState): string {
  return JSON.stringify({ t: 's', s: stateToWire(state) });
}

function decodedState(raw: string): PlayerState {
  const result = decodeClient(raw);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  if (result.msg.type !== 'state') throw new Error(`decoded a ${result.msg.type}`);
  return result.msg.state;
}

function roundTripClient(msg: ClientMessage): ClientMessage {
  const result = decodeClient(encodeClient(msg));
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.msg;
}

function roundTripServer(msg: ServerMessage): ServerMessage {
  const result = decodeServer(encodeServer(msg));
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.msg;
}

describe('aircraft indices on the wire', () => {
  it('keeps the protocol-1 indices of the civil aircraft', () => {
    expect(AIRCRAFT_IDS.slice(0, 5)).toEqual(['c172s', 'da62', 'a320neo', 'b789', 'a359']);
    expect(CIVIL_AIRCRAFT_IDS).toEqual(['c172s', 'da62', 'a320neo', 'b789', 'a359']);
    const civil: [AircraftId, number][] = [
      ['c172s', 0],
      ['da62', 1],
      ['a320neo', 2],
      ['b789', 3],
      ['a359', 4],
    ];
    for (const [id, index] of civil) {
      expect(stateToWire({ ...STATE, aircraft: id })[9], id).toBe(index);
    }
  });

  it('appends the fighters as indices 5 to 9', () => {
    expect(FIGHTER_IDS).toEqual(['f16c', 'fa18e', 'f35a', 'typhoon', 'su27']);
    expect(AIRCRAFT_IDS).toEqual([...CIVIL_AIRCRAFT_IDS, ...FIGHTER_IDS]);
    FIGHTER_IDS.forEach((id, i) => {
      expect(stateToWire({ ...STATE, aircraft: id })[9], id).toBe(5 + i);
    });
  });

  it('round-trips every aircraft through a state frame', () => {
    for (const id of AIRCRAFT_IDS) {
      const state = decodedState(stateFrame({ ...STATE, aircraft: id }));
      expect(state.aircraft).toBe(id);
      expect(stateFromWire(stateToWire({ ...STATE, aircraft: id })).aircraft).toBe(id);
    }
  });

  it('refuses an index past the last aircraft', () => {
    const wire: unknown[] = [...stateToWire(STATE)];
    wire[9] = 10;
    expect(code(JSON.stringify({ t: 's', s: wire }))).toBe('bad-message');
    wire[9] = 9;
    expect(code(JSON.stringify({ t: 's', s: wire }))).toBeNull();
  });

  it('accepts the fighters in hello, setAircraft and the server messages that carry an aircraft', () => {
    for (const id of FIGHTER_IDS) {
      const hello: ClientMessage = { type: 'hello', version: PROTOCOL_VERSION, nick: 'Amelia', aircraft: id, room: 'ABCDEF' };
      expect(roundTripClient(hello)).toEqual(hello);
      const setAircraft: ClientMessage = { type: 'setAircraft', aircraft: id };
      expect(roundTripClient(setAircraft)).toEqual(setAircraft);
      const changed: ServerMessage = { type: 'aircraftChanged', playerId: PLAYER, aircraft: id };
      expect(roundTripServer(changed)).toEqual(changed);
    }
    const relayed = decodeServer(encodeStatesFrame([encodeStateEntry(PLAYER, { ...STATE, aircraft: 'su27' })]));
    expect(relayed.ok && relayed.msg.type === 'states' && relayed.msg.states[0].state.aircraft).toBe('su27');
  });

  it('still refuses an aircraft it does not know', () => {
    expect(code(JSON.stringify({ t: 'a', a: 'f22' }))).toBe('bad-message');
    expect(code(JSON.stringify({ t: 'h', v: PROTOCOL_VERSION, n: 'Amelia', a: 'mig29', r: 'ABCDEF' }))).toBe('bad-message');
  });
});

describe('speed range', () => {
  it('is 900 m/s in protocol 2', () => {
    expect(PROTOCOL_VERSION).toBe(2);
    expect(SPEED_MAX_MS).toBe(900);
  });

  it('carries the fastest fighter: Mach 2.35 at 11 km (about 694 m/s)', () => {
    const ve = -2.35 * 295.07;
    const state = decodedState(stateFrame({ ...STATE, aircraft: 'su27', ve }));
    expect(state.ve).toBeCloseTo(ve, 2);
  });

  it('accepts 899 m/s and refuses 901 m/s, per component and as a vector', () => {
    expect(code(stateFrame({ ...STATE, vn: 899, ve: 0, vd: 0 }))).toBeNull();
    expect(code(stateFrame({ ...STATE, vn: 0, ve: -899, vd: 0 }))).toBeNull();
    expect(code(stateFrame({ ...STATE, vn: 0, ve: 0, vd: 899 }))).toBeNull();
    expect(code(stateFrame({ ...STATE, vn: 901, ve: 0, vd: 0 }))).toBe('bad-message');
    expect(code(stateFrame({ ...STATE, vn: 0, ve: -901, vd: 0 }))).toBe('bad-message');
    // Each component inside the range, the vector 901 m/s long.
    expect(code(stateFrame({ ...STATE, vn: 540.6, ve: 720.8, vd: 0 }))).toBe('bad-message');
    expect(code(stateFrame({ ...STATE, vn: 540, ve: 720, vd: 0 }))).toBeNull();
  });

  it('clamps a local state above the limit to a speed the server accepts', () => {
    const clamped = clampPlayerState({ ...STATE, vn: 1_000, ve: 1_000, vd: 100 });
    const speed = Math.hypot(clamped.vn, clamped.ve, clamped.vd);
    expect(speed).toBeLessThan(SPEED_MAX_MS);
    expect(speed).toBeGreaterThan(SPEED_MAX_MS - 0.1);
    expect(code(stateFrame(clamped))).toBeNull();
    // A state inside the limit is left alone.
    expect(clampPlayerState({ ...STATE, ve: -600 }).ve).toBe(-600);
  });
});

describe('protocol-1 clients', () => {
  it('get version-mismatch, not bad-message, for a protocol-1 hello', () => {
    const v1Hello = JSON.stringify({ t: 'h', v: 1, n: 'Amelia', a: 'c172s', r: 'ABCDEF' });
    expect(code(v1Hello)).toBe('version-mismatch');
    const v1Create = JSON.stringify({ t: 'h', v: 1, n: 'Amelia', a: 'a320neo', c: { p: true } });
    expect(code(v1Create)).toBe('version-mismatch');
  });

  it('let the same hello through at protocol 2', () => {
    expect(code(JSON.stringify({ t: 'h', v: 2, n: 'Amelia', a: 'c172s', r: 'ABCDEF' }))).toBeNull();
  });
});
