/**
 * The fighters' published figures and airframe geometry: the fighter equivalents of the civil
 * blocks of tests/unit/sim/aircraftData.test.ts (which hold airliner and light-aircraft facts
 * the fighters do not share: aspect ratio, three or more flap detents, a centreline fin, a seat
 * on the left).
 */
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS, oneGSpeedKt, stratosphereKtas } from '@/sim/aircraft/data';
import {
  AIRCRAFT_IDS,
  FIGHTER_IDS,
  isFighterId,
  type AircraftData,
  type FighterId,
  type FighterPublished,
  type GearPoint,
  type PublishedSpecs,
  type Vec3,
} from '@/sim/types';

const G = 9.80665;

function gearLeg(data: AircraftData, id: GearPoint['id']): GearPoint {
  const leg = data.geometry.gear.find((g) => g.id === id);
  if (!leg) throw new Error(`${data.id}: no '${id}' gear leg`);
  return leg;
}

function hullPoint(data: AircraftData, id: string): Vec3 {
  const point = data.geometry.hull.find((h) => h.id === id);
  if (!point) throw new Error(`${data.id}: no '${id}' hull point`);
  return point.pos;
}

/** Height above the ground of a body-frame point with the aircraft parked on compressed gear. */
function parkedHeight(id: FighterId, p: Vec3): number {
  const { stance } = AIRCRAFT_DIMENSIONS[id];
  const theta = (stance.groundPitchDeg * Math.PI) / 180;
  return stance.cgHeightM + p[0] * Math.sin(theta) - p[2] * Math.cos(theta);
}

function fighterOf(data: AircraftData): FighterPublished {
  const fighter = data.published.fighter;
  if (!fighter) throw new Error(`${data.id}: no fighter block`);
  return fighter;
}

/** The numeric top-level published fields (the engine block and the fighter block are checked separately). */
const NUMERIC_FIELDS = [
  'mtowKg',
  'emptyKg',
  'wingAreaM2',
  'wingSpanM',
  'lengthM',
  'heightM',
  'stallCleanKt',
  'stallLandingKt',
  'stallLandingMassKg',
  'cruiseKtas',
  'cruiseMach',
  'cruiseAltFt',
  'maxSpeedKt',
  'mmo',
  'serviceCeilingFt',
  'climbRateFpm',
] as const satisfies readonly (keyof PublishedSpecs)[];

/** Flap detents as the real types label them. */
const FLAP_LABELS: Record<FighterId, string[]> = {
  f16c: ['AUTO', 'ALT FLAPS'],
  fa18e: ['AUTO', 'HALF', 'FULL'],
  f35a: ['AUTO'],
  typhoon: ['AUTO'],
  su27: ['AUTO'],
};

/** Twin-fin types carry finTipL / finTipR; single-fin types carry finTip. */
const TWIN_FIN: Record<FighterId, boolean> = { f16c: false, fa18e: true, f35a: true, typhoon: false, su27: true };

describe('fighter registry', () => {
  it('registers the five fighters after the civil aircraft, each under its own id', () => {
    expect(FIGHTER_IDS).toEqual(['f16c', 'fa18e', 'f35a', 'typhoon', 'su27']);
    expect(AIRCRAFT_IDS.slice(5)).toEqual(FIGHTER_IDS);
    for (const id of FIGHTER_IDS) {
      expect(isFighterId(id)).toBe(true);
      expect(AIRCRAFT_DATA[id].id).toBe(id);
      expect(AIRCRAFT_DIMENSIONS[id]).toBeDefined();
    }
    for (const id of AIRCRAFT_IDS.slice(0, 5)) {
      expect(isFighterId(id)).toBe(false);
      expect(AIRCRAFT_DATA[id].category).not.toBe('fighter');
      expect(AIRCRAFT_DATA[id].published.fighter).toBeUndefined();
    }
  });

  it('names each type and marks it a single-seat afterburning fighter', () => {
    for (const id of FIGHTER_IDS) {
      const d = AIRCRAFT_DATA[id];
      expect(d.category).toBe('fighter');
      expect(d.published.engine.kind).toBe('afterburning-turbofan');
      expect(d.published.seats).toBe('1');
      expect(d.name.length).toBeGreaterThan(3);
      expect(d.manufacturer.length).toBeGreaterThan(2);
      expect(d.short.length).toBeGreaterThan(1);
      expect(d.short.length).toBeLessThanOrEqual(10);
    }
  });
});

describe.each(FIGHTER_IDS.map((id) => [id] as const))('%s published figures', (id) => {
  const data = AIRCRAFT_DATA[id];
  const pub = data.published;
  const fighter = fighterOf(data);
  const unpublished = new Set<string>(fighter.notPublished.filter((n) => n.kind === 'unpublished').map((n) => n.field));

  it('has positive, finite numbers throughout, NaN only where the figure is declared unpublished', () => {
    for (const field of NUMERIC_FIELDS) {
      const value = pub[field];
      if (unpublished.has(field)) {
        expect(Number.isNaN(value), `${field} is declared unpublished`).toBe(true);
      } else {
        expect(Number.isFinite(value), field).toBe(true);
        expect(value, field).toBeGreaterThan(0);
      }
    }
    expect(fighter.maxMach).toBeGreaterThan(0);
    expect(fighter.gLimitPos).toBeGreaterThan(0);
    expect(fighter.internalFuelKg).toBeGreaterThan(0);
    if (fighter.gLimitNeg !== null) expect(fighter.gLimitNeg).toBeLessThan(0);
    if (fighter.maxMachAltFt !== null) expect(fighter.maxMachAltFt).toBeGreaterThan(0);
  });

  it('declares each not-published field once, with a basis', () => {
    const fields = fighter.notPublished.map((n) => n.field);
    expect(new Set(fields).size).toBe(fields.length);
    for (const note of fighter.notPublished) {
      expect(note.basis.length, note.field).toBeGreaterThan(15);
    }
    // No fighter publishes a cruise: the cruise fields are the design point and say so.
    for (const field of ['cruiseKtas', 'cruiseMach', 'cruiseAltFt'] as const) {
      expect(fighter.notPublished.find((n) => n.field === field)?.kind, field).toBe('design-point');
    }
  });

  it('cruises at the design point: Mach 0.85 at the tropopause', () => {
    expect(pub.cruiseMach).toBe(0.85);
    expect(pub.cruiseAltFt).toBe(36089);
    expect(pub.cruiseKtas).toBeCloseTo(stratosphereKtas(0.85), 6);
  });

  it('has consistent masses: empty < default < MTOW, and the empty aircraft plus internal fuel inside MTOW', () => {
    expect(pub.emptyKg).toBeLessThan(pub.mtowKg);
    expect(pub.emptyKg + fighter.internalFuelKg).toBeLessThan(pub.mtowKg);
    expect(pub.stallLandingMassKg).toBeGreaterThan(pub.emptyKg);
    expect(pub.stallLandingMassKg).toBeLessThanOrEqual(pub.mtowKg);
    if (pub.mlwKg !== undefined) {
      expect(pub.mlwKg).toBeGreaterThan(pub.emptyKg);
      expect(pub.mlwKg).toBeLessThanOrEqual(pub.mtowKg);
    }
    // Design point: empty + half the internal fuel + 100 kg (pilot and oil).
    expect(Math.abs(data.defaultMassKg - (pub.emptyKg + fighter.internalFuelKg / 2 + 100))).toBeLessThan(1);
  });

  it('gives the afterburner a plausible gain and the aircraft a thrust-to-weight ratio above 1 at its default mass', () => {
    const { thrustKn, dryThrustKn, count } = pub.engine;
    if (thrustKn === undefined || dryThrustKn === undefined) throw new Error(`${id}: thrust missing`);
    expect(count === 1 || count === 2).toBe(true);
    expect(thrustKn / dryThrustKn).toBeGreaterThan(1.4);
    expect(thrustKn / dryThrustKn).toBeLessThan(1.9);
    expect((count * thrustKn * 1000) / (data.defaultMassKg * G)).toBeGreaterThan(1);
    expect(pub.engine.powerKw).toBeUndefined();
  });

  it('has a supersonic envelope consistent with its Mach limit', () => {
    expect(pub.mmo).toBe(fighter.maxMach);
    expect(fighter.maxMach).toBeGreaterThan(1.5);
    expect(fighter.maxMach).toBeLessThan(2.5);
    expect(pub.maxSpeedKt).toBeGreaterThan(650);
    expect(pub.maxSpeedKt).toBeLessThan(900);
    if (fighter.maxSeaLevelKtas !== undefined) expect(fighter.maxSeaLevelKtas).toBeGreaterThan(650);
    expect(pub.serviceCeilingFt).toBeGreaterThanOrEqual(45000);
    expect(pub.serviceCeilingFt).toBeLessThanOrEqual(65000);
    if (!unpublished.has('climbRateFpm')) {
      expect(pub.climbRateFpm).toBeGreaterThan(30000);
      expect(pub.climbRateFpm).toBeLessThan(70000);
    }
    expect(fighter.gLimitPos).toBeGreaterThanOrEqual(7);
    expect(fighter.gLimitPos).toBeLessThanOrEqual(9.5);
  });

  it('implies a fighter-like maximum lift coefficient in the stall fields', () => {
    expect(pub.stallLandingKt).toBeLessThanOrEqual(pub.stallCleanKt);
    for (const [kt, massKg] of [
      [pub.stallCleanKt, pub.mtowKg],
      [pub.stallLandingKt, pub.stallLandingMassKg],
    ]) {
      const cl = (oneGSpeedKt(massKg, pub.wingAreaM2, 1) / kt) ** 2;
      expect(cl).toBeGreaterThan(1.2);
      expect(cl).toBeLessThan(2);
    }
  });

  it('names flap labels that exist in its approach and take-off figures', () => {
    const labels = data.flaps.map((f) => f.label);
    if (fighter.approach) expect(labels).toContain(fighter.approach.flapLabel);
    if (fighter.takeoff) expect(labels).toContain(fighter.takeoff.flapLabel);
  });

  it('cites at least two https sources with unique labels, and marks the measured geometry an ESTIMATE', () => {
    expect(pub.sources.length).toBeGreaterThanOrEqual(2);
    const labels = pub.sources.map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const source of pub.sources) {
      expect(source.url, source.label).toMatch(/^https:\/\//);
      expect(source.label.length).toBeGreaterThan(10);
    }
    expect(labels.some((label) => label.includes('[CC0M] ESTIMATE'))).toBe(true);
  });
});

describe.each(FIGHTER_IDS.map((id) => [id] as const))('%s flaps and speedbrake', (id) => {
  const data = AIRCRAFT_DATA[id];

  it('has the detents the real type labels, starting at AUTO', () => {
    const { flaps } = data;
    expect(flaps.map((f) => f.label)).toEqual(FLAP_LABELS[id]);
    expect(flaps[0]).toEqual({ label: 'AUTO', deg: 0, position: 0 });
    if (flaps.length > 1) expect(flaps[flaps.length - 1].position).toBe(1);
    for (let i = 1; i < flaps.length; i += 1) {
      expect(flaps[i].position).toBeGreaterThan(flaps[i - 1].position);
      expect(flaps[i].deg).toBeGreaterThan(flaps[i - 1].deg);
      expect(flaps[i].deg).toBeLessThanOrEqual(45);
    }
  });

  it('has a speedbrake', () => {
    expect(data.hasSpoilers).toBe(true);
  });
});

describe.each(FIGHTER_IDS.map((id) => [id] as const))('%s geometry', (id) => {
  const data = AIRCRAFT_DATA[id];
  const dims = AIRCRAFT_DIMENSIONS[id];
  const { geometry } = data;
  const pub = data.published;
  const nose = gearLeg(data, 'nose');
  const mainL = gearLeg(data, 'mainL');
  const mainR = gearLeg(data, 'mainR');

  it('has a retractable tricycle gear: steerable nose leg, two braked main legs', () => {
    expect(geometry.gear.map((g) => g.id).sort()).toEqual(['mainL', 'mainR', 'nose']);
    expect(geometry.gearRetractable).toBe(true);
    expect(nose.steerable).toBe(true);
    expect(nose.braked).toBe(false);
    for (const main of [mainL, mainR]) {
      expect(main.steerable).toBe(false);
      expect(main.braked).toBe(true);
    }
  });

  it('has a symmetric gear with the nose leg ahead of the CG and the mains behind it', () => {
    expect(nose.pos[1]).toBe(0);
    expect(mainL.pos[1]).toBeLessThan(0);
    expect(mainL.pos[1]).toBe(-mainR.pos[1]);
    expect(mainL.pos[0]).toBe(mainR.pos[0]);
    expect(mainL.pos[2]).toBe(mainR.pos[2]);
    expect(nose.pos[0]).toBeGreaterThan(0);
    expect(mainL.pos[0]).toBeLessThan(0);
    expect(nose.pos[0]).toBeCloseTo(dims.stance.cgStationM - dims.noseGearStationM, 6);
  });

  it('matches its wheelbase and track within 3 %, with a plausible nose-gear share of the weight', () => {
    const wheelbase = nose.pos[0] - mainL.pos[0];
    const track = mainR.pos[1] - mainL.pos[1];
    expect(Math.abs(wheelbase / dims.wheelbaseM - 1)).toBeLessThan(0.03);
    expect(Math.abs(track / dims.trackM - 1)).toBeLessThan(0.03);
    const noseShare = -mainL.pos[0] / wheelbase;
    expect(noseShare).toBeGreaterThan(0.08);
    expect(noseShare).toBeLessThan(0.2);
  });

  it('sits at the documented ground attitude, all three tyres on the ground', () => {
    const pitchDeg = (Math.atan2(nose.pos[2] - mainL.pos[2], nose.pos[0] - mainL.pos[0]) * 180) / Math.PI;
    expect(pitchDeg).toBeCloseTo(dims.stance.groundPitchDeg, 1);
    expect(Math.abs(pitchDeg)).toBeLessThan(1);
    for (const leg of [nose, mainL, mainR]) {
      const parked: Vec3 = [leg.pos[0], leg.pos[1], leg.pos[2] - dims.stance.gearStaticDeflectionM];
      expect(Math.abs(parkedHeight(id, parked))).toBeLessThan(0.002);
    }
    expect(dims.stance.gearStaticDeflectionM).toBeGreaterThan(0);
    expect(dims.stance.gearStaticDeflectionM).toBeLessThan(0.3);
  });

  it('has every required hull point, symmetric left to right', () => {
    const ids = geometry.hull.map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
    const required = ['nose', 'tail', 'wingtipL', 'wingtipR', 'belly'];
    required.push(...(TWIN_FIN[id] ? ['finTipL', 'finTipR'] : ['finTip']));
    // The Typhoon is a canard delta: foreplanes, no tailplane.
    required.push(...(id === 'typhoon' ? ['canardTipL', 'canardTipR'] : ['tailplaneTipL', 'tailplaneTipR']));
    for (const name of required) {
      expect(ids, name).toContain(name);
    }
    expect(ids.includes('finTip')).toBe(!TWIN_FIN[id]);
    for (const leftId of ids.filter((name) => name.endsWith('L'))) {
      const left = hullPoint(data, leftId);
      const right = hullPoint(data, `${leftId.slice(0, -1)}R`);
      expect(left[1]).toBeLessThan(0);
      expect(right).toEqual([left[0], -left[1], left[2]]);
    }
  });

  it('has hull extremities that reproduce the published span, length and height', () => {
    const noseTip = hullPoint(data, 'nose');
    expect(hullPoint(data, 'wingtipR')[1] - hullPoint(data, 'wingtipL')[1]).toBeCloseTo(pub.wingSpanM, 2);
    expect(noseTip[0]).toBeCloseTo(dims.stance.cgStationM, 2);
    const hullLength = noseTip[0] - Math.min(...geometry.hull.map((h) => h.pos[0]));
    expect(hullLength).toBeLessThanOrEqual(pub.lengthM + 0.01);
    expect(hullLength / pub.lengthM).toBeGreaterThan(0.95);
    expect(hullPoint(data, 'tail')[0]).toBeLessThan(mainL.pos[0]);
    // A fin tip is the highest point; published overall height within 2 %.
    const top = Math.max(...geometry.hull.map((h) => parkedHeight(id, h.pos)));
    const fin = hullPoint(data, TWIN_FIN[id] ? 'finTipL' : 'finTip');
    expect(parkedHeight(id, fin)).toBe(top);
    expect(Math.abs(top / pub.heightM - 1)).toBeLessThan(0.02);
    // Nothing reaches past the published span.
    for (const h of geometry.hull) {
      expect(Math.abs(h.pos[1]), h.id).toBeLessThanOrEqual(pub.wingSpanM / 2 + 1e-9);
    }
  });

  it('keeps every hull point clear of the ground when parked', () => {
    for (const point of geometry.hull) {
      expect(parkedHeight(id, point.pos), point.id).toBeGreaterThan(0.15);
    }
  });

  it('puts the pilot eye on the centreline, ahead of the nose gear, above the CG, under the canopy', () => {
    const [x, y, z] = geometry.eye;
    expect(y).toBe(0);
    expect(z).toBeLessThan(0);
    expect(x).toBeGreaterThan(nose.pos[0]);
    expect(x).toBeLessThan(hullPoint(data, 'nose')[0]);
    expect(parkedHeight(id, geometry.eye)).toBeGreaterThan(2.5);
    expect(parkedHeight(id, geometry.eye)).toBeLessThan(pub.heightM);
  });

  it('has one nozzle per engine, symmetric, aft of the main gear and inside the hull; intakes ahead of the CG', () => {
    expect(geometry.engines.length).toBe(pub.engine.count);
    if (pub.engine.count === 1) {
      expect(geometry.engines[0][1]).toBe(0);
    } else {
      const [left, right] = geometry.engines;
      expect(left[1]).toBeLessThan(0);
      expect(right).toEqual([left[0], -left[1], left[2]]);
    }
    const aftmost = Math.min(...geometry.hull.map((h) => h.pos[0]));
    for (const nozzle of geometry.engines) {
      expect(nozzle[0]).toBeLessThan(mainL.pos[0]);
      expect(nozzle[0]).toBeGreaterThanOrEqual(aftmost - 0.01);
    }
    const intakes = geometry.intakes ?? [];
    expect(intakes.length).toBeGreaterThanOrEqual(1);
    for (const intake of intakes) {
      expect(intake[0]).toBeGreaterThan(0);
      expect(intakes.some((other) => other[0] === intake[0] && other[1] === -intake[1] && other[2] === intake[2])).toBe(true);
    }
    expect(geometry.propDiameterM).toBeUndefined();
  });
});
