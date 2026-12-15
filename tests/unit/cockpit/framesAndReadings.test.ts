import { describe, expect, it } from 'vitest';
import {
  bodyPointToCockpit,
  bodyVectorToCockpit,
  cockpitEyePoint,
  cockpitLighting,
  cockpitLookBasis,
  verticalFovFromCesium,
} from '@/engine/render/cockpit/frames';
import { createReadings, readingsKey, updateReadings, type InstrumentSource } from '@/engine/render/cockpit/instruments/readings';
import { sunDirectionEcef, sunElevation } from '@/engine/render/cockpit/sun';
import { AIRCRAFT } from '@/sim/aircraft';
import type { Vec3 } from '@/sim/types';

const DEG = Math.PI / 180;

describe('cockpit frame', () => {
  const eye: Vec3 = [1.2, -0.53, -2.0];

  it('puts the eye station on the origin plane, x right, y up, z aft', () => {
    expect(cockpitEyePoint(eye)).toEqual([-0.53, 0, 0]);
    // A point 1 m ahead of the eye, 0.2 m right and 0.3 m below it.
    const p = bodyPointToCockpit(eye, [2.2, 0.2, -1.7], [0, 0, 0]);
    expect(p[0]).toBeCloseTo(0.2, 12);
    expect(p[1]).toBeCloseTo(-0.3, 12);
    expect(p[2]).toBeCloseTo(-1, 12);
    const ahead = bodyVectorToCockpit([1, 0, 0], [0, 0, 0]);
    expect(ahead[2]).toBe(-1);
    expect(Math.hypot(ahead[0], ahead[1])).toBe(0);
  });

  it('turns the head exactly as the Cesium camera does', () => {
    const forward: Vec3 = [0, 0, 0];
    const up: Vec3 = [0, 0, 0];
    cockpitLookBasis({ yaw: 0, pitch: 0 }, forward, up);
    const expectVector = (v: Vec3, x: number, y: number, z: number) => {
      expect(v[0]).toBeCloseTo(x, 12);
      expect(v[1]).toBeCloseTo(y, 12);
      expect(v[2]).toBeCloseTo(z, 12);
    };
    expectVector(forward, 0, 0, -1);
    expectVector(up, 0, 1, 0);
    cockpitLookBasis({ yaw: 90 * DEG, pitch: 0 }, forward, up);
    expect(forward[0]).toBeCloseTo(1, 12);
    cockpitLookBasis({ yaw: 0, pitch: -20 * DEG }, forward, up);
    expect(forward[1]).toBeCloseTo(-Math.sin(20 * DEG), 12);
    expect(forward[0] * up[0] + forward[1] * up[1] + forward[2] * up[2]).toBeCloseTo(0, 12);
  });

  it('reads the vertical field of view off a Cesium frustum', () => {
    const fov = 80 * DEG;
    expect(verticalFovFromCesium(fov, 0.5)).toBe(fov);
    expect(verticalFovFromCesium(fov, 16 / 9)).toBeCloseTo(2 * Math.atan(Math.tan(40 * DEG) / (16 / 9)), 12);
  });

  it('lights the panel by day and the flood lights by night', () => {
    const day = cockpitLighting(40 * DEG);
    const night = cockpitLighting(-30 * DEG);
    expect(day.ambient).toBeCloseTo(1, 6);
    expect(day.panelLights).toBe(0);
    expect(night.ambient).toBeLessThan(0.1);
    expect(night.sun).toBe(0);
    expect(night.panelLights).toBe(1);
    expect(night.displays).toBeLessThan(day.displays);
  });
});

describe('sun', () => {
  it('stands over the tropic of Cancer at the June solstice and is up at noon, down at midnight', () => {
    const sun = sunDirectionEcef(Date.UTC(2026, 5, 21, 12, 0, 0));
    const declination = Math.asin(sun[2]) / DEG;
    expect(declination).toBeCloseTo(23.4, 0);
    // Greenwich at noon UTC: high sun; the antimeridian: below the horizon.
    const greenwich: Vec3 = [Math.cos(51.5 * DEG), 0, Math.sin(51.5 * DEG)];
    expect(sunElevation(sun, greenwich) / DEG).toBeGreaterThan(55);
    const antipode: Vec3 = [-Math.cos(51.5 * DEG), 0, Math.sin(51.5 * DEG)];
    expect(sunElevation(sun, antipode)).toBeLessThan(0);
  });
});

describe('instrument readings', () => {
  const spec = AIRCRAFT.a320neo;
  const source: InstrumentSource = {
    latDeg: 10,
    lonDeg: -30,
    altEllipsoidM: 3048,
    altMslM: 3048,
    aglM: 3048,
    tasMs: 150,
    iasMs: 128.6111,
    mach: 0.45,
    groundSpeedMs: 150,
    verticalSpeedMs: 5.08,
    headingDeg: -10,
    trackDeg: 355,
    pitchDeg: 3,
    rollDeg: -15,
    alphaDeg: 3,
    betaDeg: 0,
    gLoad: 1,
    throttle: 0.6,
    enginePower: 0.6,
    engineRpm: 80,
    flapIndex: 2,
    flapPos: spec.flaps[1].position,
    gearPos: 0.5,
    spoilerPos: 0,
    brake: 0,
    onGround: false,
    stallWarning: false,
    stalled: false,
    overspeed: false,
    stallSpeedMs: 60,
    crashed: null,
    gearLeverDown: true,
    spoilerLever: 0,
    parkingBrake: false,
  };

  it('converts telemetry to the units on the instruments', () => {
    const r = updateReadings(spec, source, { omega: [0, 0, 0], massKg: 66_000, utcHours: 12 }, createReadings(spec));
    expect(r.iasKt).toBeCloseTo(250, 1);
    expect(r.altFt).toBeCloseTo(10_000, 6);
    expect(r.vsFpm).toBeCloseTo(1000, 0);
    expect(r.headingDeg).toBeCloseTo(350, 9);
    expect(r.flaps.selectedLabel).toBe('1+F');
    expect(r.flaps.inTransit).toBe(true);
    expect(r.gear.state).toBe('transit');
    expect(r.gear.unsafe).toBe(true);
    expect(r.grossWeightT).toBe(66);
    // ISA at 10 000 ft: -4.8 C; total temperature adds the ram rise.
    expect(r.satC).toBeCloseTo(-4.8, 1);
    expect(r.tatC).toBeGreaterThan(r.satC);
  });

  it('changes its key when a displayed value changes, not otherwise', () => {
    const extras = { omega: [0, 0, 0], massKg: 66_000, utcHours: 12 };
    const a = readingsKey(updateReadings(spec, source, extras, createReadings(spec)));
    expect(readingsKey(updateReadings(spec, { ...source }, extras, createReadings(spec)))).toBe(a);
    expect(readingsKey(updateReadings(spec, { ...source, pitchDeg: 4 }, extras, createReadings(spec)))).not.toBe(a);
    expect(readingsKey(updateReadings(spec, { ...source, gearPos: 1 }, extras, createReadings(spec)))).not.toBe(a);
  });
});
