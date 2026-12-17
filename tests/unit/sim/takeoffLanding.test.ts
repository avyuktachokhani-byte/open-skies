/**
 * Ground handling, take-off and landing acceptance tests. Everything is flown through the
 * public step() API by the test pilots in measure.ts; the published distances the results are
 * compared with are quoted next to their sources below.
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_IDS, CIVIL_AIRCRAFT_IDS, createFlightModel, type AircraftId, type CivilAircraftId } from '@/sim';
import { AIRCRAFT_DIMENSIONS } from '@/sim/aircraft/data';
import { geodesicDistance } from '@/lib/geo/geodesic';
import { DEG, FT, KT, controls, env, fly, groundPlane, headingDelta, isJet, modelOf } from './helpers';
import { RUNWAY, flyLanding, flyTakeoff, takeoffFlapIndex } from './measure';

const G = 9.80665;

function spawnOnRunway(id: AircraftId, slopeNorth = 0, slopeEast = 0, headingDeg = RUNWAY.headingDeg) {
  const ground = env(groundPlane(RUNWAY.latDeg, RUNWAY.lonDeg, RUNWAY.heightM, slopeNorth, slopeEast));
  const model = modelOf(id);
  const levers = model.reset({ latDeg: RUNWAY.latDeg, lonDeg: RUNWAY.lonDeg, altM: RUNWAY.heightM, headingDeg, speedMs: 0, onGround: true }, ground);
  return { model, ground, levers };
}

// =================================================================================================
// Parked
// =================================================================================================

describe.each(AIRCRAFT_IDS)('%s on the ground', (id) => {
  it('spawns on its wheels at the published parked attitude: stationary, idling, levers for the input layer', () => {
    const { model, ground, levers } = spawnOnRunway(id);
    expect(levers).toEqual({ throttle: 0, flapIndex: 0, gearDown: true });
    const t = model.telemetry(ground);
    expect(t.onGround).toBe(true);
    expect(t.crashed).toBeNull();
    expect(t.aglM).toBeCloseTo(0, 1);
    expect(t.groundSpeedMs).toBeLessThan(1e-3);
    expect(t.gearPos).toBe(1);
    expect(t.headingDeg).toBeCloseTo(RUNWAY.headingDeg, 2);
    expect(t.latDeg).toBeCloseTo(RUNWAY.latDeg, 6);
    expect(t.lonDeg).toBeCloseTo(RUNWAY.lonDeg, 6);
    // Sitting on the struts at the attitude and CG height of the manufacturer's drawing.
    const stance = AIRCRAFT_DIMENSIONS[id].stance;
    expect(Math.abs(t.pitchDeg - stance.groundPitchDeg)).toBeLessThan(0.5);
    expect(Math.abs(t.altEllipsoidM - RUNWAY.heightM - stance.cgHeightM)).toBeLessThan(0.05 + 0.25 * stance.gearStaticDeflectionM);
    expect(Math.abs(t.rollDeg)).toBeLessThan(0.2);
    // Engine idling, not stopped and not producing take-off power.
    expect(t.enginePower).toBeGreaterThan(0);
    expect(t.enginePower).toBeLessThan(isJet(id) ? 0.3 : 0.1);
    expect(t.engineRpm).toBeGreaterThan(0);
  });

  it('stays exactly where it is for two minutes with the brakes set (flat, and on a 5 % slope)', () => {
    for (const [slopeNorth, slopeEast] of [
      [0, 0],
      [0.05, 0.025],
    ]) {
      const { model, ground } = spawnOnRunway(id, slopeNorth, slopeEast, 30);
      const start = model.telemetry(ground);
      const startHeading = start.headingDeg;
      const input = controls({ brake: 1 });
      const end = fly(model, 120, input, ground, 'assisted');
      expect(end.crashed).toBeNull();
      expect(end.onGround).toBe(true);
      expect(geodesicDistance(start.latDeg, start.lonDeg, end.latDeg, end.lonDeg)).toBeLessThan(0.02);
      expect(Math.abs(headingDelta(end.headingDeg, startHeading))).toBeLessThan(0.05);
      expect(end.groundSpeedMs).toBeLessThan(1e-3);
      expect(Math.abs(end.gLoad - 1)).toBeLessThan(0.01);
    }
  });

  it('rolls away down a 5 % slope when the brakes are released', () => {
    // Facing downhill (the ground rises to the north, the aircraft points south).
    const { model, ground } = spawnOnRunway(id, 0.05, 0, 180);
    const start = model.telemetry(ground);
    const end = fly(model, 20, controls({ brake: 0 }), ground, 'assisted');
    expect(end.crashed).toBeNull();
    expect(end.groundSpeedMs).toBeGreaterThan(2);
    expect(end.latDeg).toBeLessThan(start.latDeg);
    expect(Math.abs(headingDelta(end.headingDeg, 180))).toBeLessThan(1);
  });

  it('taxies: accelerates under power, turns with the nose wheel in the commanded direction, stops on the brakes', () => {
    const { model, ground } = spawnOnRunway(id);
    const input = controls({ brake: 0, throttle: isJet(id) ? 0.35 : 0.5 });
    // Power up to a fast taxi (about 15 kt), then idle.
    fly(model, 60, input, ground, 'assisted', (t) => t.groundSpeedMs < 8);
    expect(model.telemetry(ground).groundSpeedMs).toBeGreaterThan(7.5);
    input.throttle = 0;
    // Half right rudder: a steady right turn, wings level, all wheels down.
    input.yaw = 0.5;
    let maxBank = 0;
    const turned = fly(model, 8, input, ground, 'assisted', (t) => {
      maxBank = Math.max(maxBank, Math.abs(t.rollDeg));
    });
    expect(turned.crashed).toBeNull();
    expect(turned.onGround).toBe(true);
    expect(headingDelta(turned.headingDeg, RUNWAY.headingDeg)).toBeGreaterThan(15);
    expect(maxBank).toBeLessThan(4);
    // Half left rudder brings the nose back the other way.
    input.yaw = -0.5;
    const back = fly(model, 4, input, ground, 'assisted');
    expect(headingDelta(back.headingDeg, turned.headingDeg)).toBeLessThan(-5);
    // Centre the pedals and brake to a halt.
    input.yaw = 0;
    input.brake = 1;
    const stopped = fly(model, 30, input, ground, 'assisted');
    expect(stopped.crashed).toBeNull();
    expect(stopped.groundSpeedMs).toBeLessThan(0.01);
  });
});

// =================================================================================================
// Take-off
// =================================================================================================

/**
 * Published take-off distances at maximum take-off mass, sea level, ISA, dry hard runway.
 *  - C172S: POH section 5, short-field take-off, flaps 10 degrees, 2550 lb: ground roll 960 ft, total over a 50 ft
 *    obstacle 1630 ft (lift-off at 51 KIAS, i.e. at the stall speed of the configuration).
 *  - DA62: Diamond specification sheet, "take-off performance (MSL, ground roll / take-off obstacle)": 480 m / 833 m.
 *  - A320neo 1951 m, 787-9 2800 m, A350-900 2600 m: the manufacturers' take-off field lengths (MTOW, SL, ISA) as
 *    tabulated by Wikipedia / EUROCONTROL. A field length is the distance to 35 ft with regulatory margins, so
 *    the all-engine distance to 35 ft flown here should be near it, not above it by much.
 */
const TAKEOFF_PUBLISHED: Record<CivilAircraftId, { groundRollM?: number; over50ftM?: number; fieldLengthM?: number }> = {
  c172s: { groundRollM: 960 * FT, over50ftM: 1630 * FT },
  da62: { groundRollM: 480, over50ftM: 833 },
  a320neo: { fieldLengthM: 1951 },
  b789: { fieldLengthM: 2800 },
  a359: { fieldLengthM: 2600 },
};

describe.each(CIVIL_AIRCRAFT_IDS)('%s take-off at MTOW (simulated)', (id) => {
  const published = TAKEOFF_PUBLISHED[id];

  it.each(['assisted', 'realistic'] as const)('%s mode: lifts off between 1.0 and 1.35 Vs after a plausible ground roll and climbs away', (mode) => {
    const r = flyTakeoff(id, mode);
    expect(r.crashed).toBeNull();
    // The stall speed of the take-off configuration lies between the landing and clean figures (scaled to MTOW).
    const pub = AIRCRAFT[id].published;
    expect(r.stallKt).toBeLessThan(pub.stallCleanKt);
    expect(r.stallKt).toBeGreaterThan(pub.stallLandingKt);
    // It left the ground, at a speed a real aircraft does.
    expect(r.liftoffKt).toBeGreaterThan(0);
    expect(r.liftoffKt / r.stallKt).toBeGreaterThan(1.0);
    expect(r.liftoffKt / r.stallKt).toBeLessThan(1.35);
    // Ground roll and distance to the screen height against the published figures. The light-aircraft
    // band is asymmetric because the POH figures are a maximum-performance short-field technique.
    if (published.groundRollM !== undefined) {
      expect(r.groundRollM / published.groundRollM).toBeGreaterThan(0.8);
      expect(r.groundRollM / published.groundRollM).toBeLessThan(mode === 'assisted' ? 1.35 : 1.45);
    }
    if (published.over50ftM !== undefined) {
      expect(r.distanceTo50ftM / published.over50ftM).toBeGreaterThan(0.8);
      expect(r.distanceTo50ftM / published.over50ftM).toBeLessThan(1.35);
    }
    if (published.fieldLengthM !== undefined) {
      expect(r.distanceTo35ftM / published.fieldLengthM).toBeGreaterThan(0.75);
      expect(r.distanceTo35ftM / published.fieldLengthM).toBeLessThan(1.1);
      // The ground roll is the larger part of it.
      expect(r.groundRollM / r.distanceTo35ftM).toBeGreaterThan(0.6);
    }
    // Straight down the runway.
    expect(r.groundHeadingErrorDeg).toBeLessThan(1.5);
    expect(r.centrelineDeviationM).toBeLessThan(isJet(id) ? 1 : 4);
    // No tail strike attitude, wings level, and a positive climb at a safe speed at the end.
    expect(r.maxPitchDeg).toBeLessThan(17);
    expect(r.maxBankDeg).toBeLessThan(5);
    expect(r.endAglM).toBeGreaterThan(149);
    expect(r.endClimbMs).toBeGreaterThan(1.5);
    expect(r.endIasKt).toBeGreaterThan(1.1 * r.stallKt);
  });

  it('does not fly below flying speed: full back stick from brake release cannot lift it off before the stall speed', () => {
    const { model, ground } = spawnOnRunway(id);
    const input = controls({ brake: 1, flapIndex: takeoffFlapIndex(id) });
    const held = fly(model, isJet(id) ? 30 : 10, input, ground, 'assisted');
    const stall = held.stallSpeedMs;
    input.brake = 0;
    input.throttle = 1;
    input.pitch = 1;
    let liftoff = 0;
    fly(model, 120, input, ground, 'assisted', (t) => {
      if (!t.onGround && (t.aglM ?? 0) > 0.3) liftoff = t.iasMs;
      return liftoff === 0;
    });
    expect(model.state.crashed).toBeNull();
    expect(liftoff).toBeGreaterThan(stall);
  });
});

// =================================================================================================
// Landing
// =================================================================================================

/**
 * Published landing ground rolls (maximum landing mass, sea level, ISA, dry hard runway):
 * C172S POH short-field landing 575 ft; DA62 specification sheet 441 m. No all-engine landing
 * ground roll is published for the airliners (their landing field lengths carry a 1.67 factor
 * and an air distance), so those are checked against the deceleration real wheel brakes and
 * ground spoilers give without reverse thrust.
 */
const LANDING_ROLL_PUBLISHED: Partial<Record<AircraftId, number>> = { c172s: 575 * FT, da62: 441 };

describe.each(CIVIL_AIRCRAFT_IDS)('%s landing at the landing reference mass (simulated, assisted mode)', (id) => {
  const pub = AIRCRAFT[id].published;

  it('flies the approach, flares, touches down gently, brakes to a stop in a plausible distance and stays stopped', () => {
    const r = flyLanding(id, 'flared');
    expect(r.crashed).toBeNull();
    // Touchdown: below approach speed, still flying speed, main wheels first, modest sink.
    expect(r.touchdownKt).toBeLessThan(r.approachKt);
    expect(r.touchdownKt).toBeGreaterThan(pub.stallLandingKt);
    expect(r.touchdownPitchDeg).toBeGreaterThan(1);
    expect(r.touchdownSinkMs).toBeGreaterThan(0);
    expect(r.touchdownSinkMs).toBeLessThan(3.05); // 10 ft/s: the certification design sink rate
    expect(r.maxG).toBeLessThan(2.7);
    expect(r.contacts).toBeLessThanOrEqual(2);
    // Braking: it stops, with a mean deceleration between 0.15 g and 0.5 g.
    expect(r.stopTimeS).toBeGreaterThan(0);
    const touchdownMs = r.touchdownKt * KT;
    const meanDecelG = (touchdownMs * touchdownMs) / (2 * r.stopDistanceM) / G;
    expect(meanDecelG).toBeGreaterThan(0.15);
    expect(meanDecelG).toBeLessThan(0.5);
    const published = LANDING_ROLL_PUBLISHED[id];
    if (published !== undefined) {
      expect(r.stopDistanceM / published).toBeGreaterThan(0.75);
      expect(r.stopDistanceM / published).toBeLessThan(1.3);
    }
    expect(r.maxHeadingErrorDeg).toBeLessThan(2);
    // And it stays stopped: half a minute later it has not crept away.
    expect(r.creepM).toBeLessThan(0.15);
    expect(r.restSpeedMs).toBeLessThan(1e-3);
  });

  it('survives a firm arrival: a 3 degree approach flown onto the runway without any flare', () => {
    const r = flyLanding(id, 'unflared');
    expect(r.crashed).toBeNull();
    expect(r.touchdownSinkMs).toBeGreaterThan(1.3);
    expect(r.maxG).toBeGreaterThan(1.5);
    expect(r.stopTimeS).toBeGreaterThan(0);
  });

  it('breaks on a hard landing: a 9 degree dive into the runway is a hard-landing crash', () => {
    const r = flyLanding(id, 'steep');
    expect(r.touchdownSinkMs).toBeGreaterThan(4.5);
    expect(r.crashed).toBe('hard-landing');
  });

  it.runIf(AIRCRAFT[id].geometry.gearRetractable)('breaks on a gear-up landing: the belly touching the runway is a structural crash', () => {
    const r = flyLanding(id, 'gear-up');
    expect(r.touchdownSinkMs).toBeLessThan(3);
    expect(r.crashed).toBe('structure');
  });

  it.runIf(!AIRCRAFT[id].geometry.gearRetractable)('ignores the gear lever: the fixed gear stays down and the landing is normal', () => {
    const r = flyLanding(id, 'gear-up');
    expect(r.crashed).toBeNull();
    expect(r.stopTimeS).toBeGreaterThan(0);
  });
});

// =================================================================================================
// Crashes
// =================================================================================================

describe('crash handling', () => {
  it('freezes the aircraft after a crash and reports the reason until the next reset', () => {
    const r = modelOf('a320neo', AIRCRAFT.a320neo.published.stallLandingMassKg);
    const ground = env(groundPlane(RUNWAY.latDeg, RUNWAY.lonDeg, RUNWAY.heightM));
    r.resetTrimmed(
      { tasMs: 140 * KT, altEllipsoidM: RUNWAY.heightM + 40, latDeg: RUNWAY.latDeg, lonDeg: RUNWAY.lonDeg, flapIndex: 5, gearDown: true, pathAngleRad: -9 * DEG },
      ground,
    );
    const input = controls({ flapIndex: 5 });
    fly(r, 30, input, ground, 'assisted');
    expect(r.state.crashed).toBe('hard-landing');
    const pos = [...r.state.pos];
    const time = r.state.time;
    for (let i = 0; i < 240; i++) r.step(1 / 120, input, ground, 'assisted');
    expect(r.state.pos).toEqual(pos);
    expect(r.state.vel).toEqual([0, 0, 0]);
    expect(r.state.time).toBe(time);
    expect(r.telemetry(ground).crashed).toBe('hard-landing');
    // A reset clears it.
    r.reset({ latDeg: RUNWAY.latDeg, lonDeg: RUNWAY.lonDeg, altM: RUNWAY.heightM, headingDeg: 90, speedMs: 0, onGround: true }, ground);
    expect(r.state.crashed).toBeNull();
    expect(r.telemetry(ground).onGround).toBe(true);
  });

  it('accepts a crash flagged by the world layer (terrain / obstacle / water) through the public interface', () => {
    const model = createFlightModel('c172s');
    const calm = env();
    model.reset({ latDeg: 47, lonDeg: 8, altM: 1500, headingDeg: 270, speedMs: 55, onGround: false }, calm);
    const input = controls({ throttle: 0.7, gearDown: true });
    for (let i = 0; i < 120; i++) model.step(1 / 120, input, calm, 'assisted');
    expect(model.state.crashed).toBeNull();
    model.crash('obstacle');
    expect(model.state.crashed).toBe('obstacle');
    const pos = [...model.state.pos];
    for (let i = 0; i < 120; i++) model.step(1 / 120, input, calm, 'assisted');
    expect(model.state.pos).toEqual(pos);
    expect(model.telemetry(calm).crashed).toBe('obstacle');
    // The first reason is kept.
    model.crash('water');
    expect(model.state.crashed).toBe('obstacle');
  });

  it('flies into rising terrain: touching a slope with anything but the wheels at flying speed is a terrain crash', () => {
    const model = modelOf('da62');
    // A hillside rising 30 % to the east, 60 m below the aircraft at the reference point.
    const ground = env(groundPlane(RUNWAY.latDeg, RUNWAY.lonDeg, RUNWAY.heightM, 0, 0.3));
    model.reset({ latDeg: RUNWAY.latDeg, lonDeg: RUNWAY.lonDeg, altM: RUNWAY.heightM + 60, headingDeg: 90, speedMs: 140 * KT, onGround: false }, ground);
    const input = controls({ throttle: 0.6, gearDown: false });
    fly(model, 20, input, ground, 'assisted');
    expect(model.state.crashed).toBe('terrain');
  });

  it('breaks up when pulled far beyond the structural limit (realistic mode, full back stick at Vne)', () => {
    const model = modelOf('c172s');
    const calm = env();
    model.reset({ latDeg: 0, lonDeg: 0, altM: 2000, headingDeg: 0, speedMs: 160 * KT, onGround: false }, calm);
    const input = controls({ throttle: 1, pitch: 1 });
    let maxG = 0;
    fly(model, 5, input, calm, 'realistic', (t) => {
      maxG = Math.max(maxG, t.gLoad);
    });
    expect(maxG).toBeGreaterThan(4.4); // beyond the +3.8 g limit load of the normal category
    expect(model.state.crashed).toBe('overstress');
  });

  it('is protected from that in assisted mode: the same pull stays inside the load limits', () => {
    const model = modelOf('c172s');
    const calm = env();
    model.reset({ latDeg: 0, lonDeg: 0, altM: 2000, headingDeg: 0, speedMs: 160 * KT, onGround: false }, calm);
    const input = controls({ throttle: 1, pitch: 1 });
    let maxG = 0;
    fly(model, 5, input, calm, 'assisted', (t) => {
      maxG = Math.max(maxG, t.gLoad);
    });
    expect(model.state.crashed).toBeNull();
    expect(maxG).toBeLessThan(3.0);
  });
});
