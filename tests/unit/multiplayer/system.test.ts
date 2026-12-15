import { describe, expect, it } from 'vitest';
import { AIRCRAFT_MODELS } from '@/data/modelManifest';
import {
  FOLLOW_BASE_DISTANCE_M,
  FOLLOW_MIN_AGL_M,
  followDistanceM,
  followSpawnRequest,
  playerStateFrom,
  rosterChanges,
  rosterOf,
  shouldShareState,
} from '@/engine/net/MultiplayerSystem';
import type { NetPlayer } from '@/engine/net/netClient';
import { DEFAULT_SPAWN_AGL_M } from '@/engine/flight/FlightSystem';
import { geodesicInverse } from '@/lib/geo/geodesic';
import type { RosterEntry } from '@/state/multiplayerStore';

function angleBetween(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

describe('the state sent to the room', () => {
  it('is the flight telemetry, the velocity and the simulated time', () => {
    const state = playerStateFrom(
      {
        latDeg: 46.5,
        lonDeg: 7.9,
        altEllipsoidM: 3200,
        headingDeg: 271,
        pitchDeg: 3,
        rollDeg: -10,
        aircraftId: 'da62',
        gearPos: 0.5,
        flapPos: 0.25,
        throttle: 0.8,
        onGround: false,
      },
      [1, -70, -2],
      123_456,
    );
    expect(state).toEqual({
      lat: 46.5,
      lon: 7.9,
      alt: 3200,
      heading: 271,
      pitch: 3,
      roll: -10,
      vn: 1,
      ve: -70,
      vd: -2,
      aircraft: 'da62',
      gear: 0.5,
      flaps: 0.25,
      throttle: 0.8,
      onGround: false,
      t: 123_456,
    });
  });
});

describe('when this player is shown to the room', () => {
  const ready = { online: true, spawning: false, spawnReady: true, flying: true };

  it('sends state only when online, placed and flying', () => {
    expect(shouldShareState(ready)).toBe(true);
    expect(shouldShareState({ ...ready, online: false })).toBe(false);
    expect(shouldShareState({ ...ready, spawning: true })).toBe(false);
    expect(shouldShareState({ ...ready, spawnReady: false })).toBe(false);
  });

  it('sends nothing while the player is still in the main menu before the first flight', () => {
    // Joined from the menu (a share link): listed in the room, but not parked at the default start.
    expect(shouldShareState({ ...ready, flying: false })).toBe(false);
  });
});

describe('fly to friend', () => {
  it('keeps more distance behind bigger aircraft', () => {
    const small = followDistanceM('c172s', 'c172s');
    expect(small).toBeCloseTo(FOLLOW_BASE_DISTANCE_M + 4 * 2 * AIRCRAFT_MODELS.c172s.boundingRadiusM, 6);
    expect(followDistanceM('a359', 'b789')).toBeGreaterThan(followDistanceM('a359', 'c172s'));
    expect(followDistanceM('a359', 'c172s')).toBe(followDistanceM('c172s', 'a359'));
    expect(followDistanceM('a359', 'b789')).toBeLessThan(500);
  });

  it('places the player behind the friend, on the same heading, flying', () => {
    const friend = { latDeg: 46.5, lonDeg: 7.9, altM: 3200, headingDeg: 30 };
    const request = followSpawnRequest(friend, 200, 1200);
    const fromFriend = geodesicInverse(friend.latDeg, friend.lonDeg, request.latDeg, request.lonDeg);
    expect(fromFriend.distanceM).toBeCloseTo(200, 3);
    expect(angleBetween(fromFriend.initialBearingDeg, 210)).toBeLessThan(0.01);
    expect(request.headingDeg).toBe(30);
    expect(request.mode).toBe('air');
    // The friend's own height above the ground.
    expect(request.aglM).toBeCloseTo(2000, 6);
  });

  it('never lower than the safe minimum, a standard height when the ground is unknown, and capped', () => {
    const lowFriend = { latDeg: 10, lonDeg: -30, altM: 40, headingDeg: -90 };
    const low = followSpawnRequest(lowFriend, 200, 0);
    expect(low.aglM).toBe(FOLLOW_MIN_AGL_M);
    expect(low.headingDeg).toBe(270);
    expect(followSpawnRequest(lowFriend, 200, null).aglM).toBe(DEFAULT_SPAWN_AGL_M);
    expect(followSpawnRequest({ ...lowFriend, altM: 30_000 }, 200, 0).aglM).toBe(12_000);
  });

  it('works across the antimeridian', () => {
    const request = followSpawnRequest({ latDeg: 0, lonDeg: -179.9995, altM: 1000, headingDeg: 270 }, 300, 0);
    expect(request.lonDeg).toBeLessThan(180);
    expect(geodesicInverse(0, -179.9995, request.latDeg, request.lonDeg).distanceM).toBeCloseTo(300, 3);
  });
});

describe('roster changes', () => {
  const player = (id: string, isYou = false): NetPlayer => ({
    id,
    nick: id.slice(0, 4),
    aircraft: 'c172s',
    order: 1,
    isHost: id === 'Host_001',
    isYou,
    state: null,
  });

  it('copies what the panel shows', () => {
    expect(rosterOf([player('Host_001'), player('Me_00001', true)])).toEqual([
      { id: 'Host_001', nick: 'Host', aircraft: 'c172s', isHost: true, isYou: false },
      { id: 'Me_00001', nick: 'Me_0', aircraft: 'c172s', isHost: false, isYou: true },
    ]);
  });

  it('lists who joined and who left, never the player themselves', () => {
    const before: RosterEntry[] = rosterOf([player('Host_001'), player('Me_00001', true), player('Gone_001')]);
    const after: RosterEntry[] = rosterOf([player('Host_001'), player('Me_00001', true), player('New_0001')]);
    const changes = rosterChanges(before, after);
    expect(changes.joined.map((p) => p.id)).toEqual(['New_0001']);
    expect(changes.left.map((p) => p.id)).toEqual(['Gone_001']);
    expect(rosterChanges([], after).joined.map((p) => p.id)).toEqual(['Host_001', 'New_0001']);
  });
});
