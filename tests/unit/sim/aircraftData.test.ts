import { describe, expect, it } from 'vitest';
import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS, bodyPoint, gearContact, highLiftPosition } from '@/sim/aircraft/data';
import { AIRCRAFT_IDS, CIVIL_AIRCRAFT_IDS, type AircraftData, type AircraftId, type CivilAircraftId, type GearPoint, type Vec3 } from '@/sim/types';

const PISTONS: readonly AircraftId[] = ['c172s', 'da62'];
const JETS: readonly AircraftId[] = ['a320neo', 'b789', 'a359'];

const KT = 0.514444;
const G = 9.80665;
const RHO0 = 1.225;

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
function parkedHeight(id: AircraftId, p: Vec3): number {
  const { stance } = AIRCRAFT_DIMENSIONS[id];
  const theta = (stance.groundPitchDeg * Math.PI) / 180;
  return stance.cgHeightM + p[0] * Math.sin(theta) - p[2] * Math.cos(theta);
}

/** 1-g lift coefficient needed to fly level at `kt` (sea level, ISA) at `massKg`. */
function liftCoefficient(massKg: number, kt: number, wingAreaM2: number): number {
  const v = kt * KT;
  return (2 * massKg * G) / (RHO0 * v * v * wingAreaM2);
}

describe('aircraft data registry', () => {
  it('has exactly the five flyable aircraft, each under its own id', () => {
    expect(Object.keys(AIRCRAFT_DATA).sort()).toEqual([...AIRCRAFT_IDS].sort());
    expect(Object.keys(AIRCRAFT_DIMENSIONS).sort()).toEqual([...AIRCRAFT_IDS].sort());
    for (const id of AIRCRAFT_IDS) {
      expect(AIRCRAFT_DATA[id].id).toBe(id);
    }
  });

  it('names and categorises each type', () => {
    expect(AIRCRAFT_DATA.c172s.category).toBe('single-piston');
    expect(AIRCRAFT_DATA.da62.category).toBe('twin-piston');
    expect(AIRCRAFT_DATA.a320neo.category).toBe('narrowbody-jet');
    expect(AIRCRAFT_DATA.b789.category).toBe('widebody-jet');
    expect(AIRCRAFT_DATA.a359.category).toBe('widebody-jet');
    for (const id of AIRCRAFT_IDS) {
      const d = AIRCRAFT_DATA[id];
      expect(d.name.length).toBeGreaterThan(3);
      expect(d.manufacturer.length).toBeGreaterThan(2);
      expect(d.short.length).toBeGreaterThan(1);
      expect(d.short.length).toBeLessThanOrEqual(10);
    }
  });

  it('orders the fleet by size and performance the way the real aircraft are ordered', () => {
    const order: AircraftId[] = ['c172s', 'da62', 'a320neo', 'b789', 'a359'];
    for (let i = 1; i < order.length; i += 1) {
      const smaller = AIRCRAFT_DATA[order[i - 1]].published;
      const larger = AIRCRAFT_DATA[order[i]].published;
      expect(larger.mtowKg).toBeGreaterThan(smaller.mtowKg);
      expect(larger.wingSpanM).toBeGreaterThan(smaller.wingSpanM);
      expect(larger.wingAreaM2).toBeGreaterThan(smaller.wingAreaM2);
      expect(larger.serviceCeilingFt).toBeGreaterThanOrEqual(smaller.serviceCeilingFt);
      expect(larger.cruiseKtas).toBeGreaterThanOrEqual(smaller.cruiseKtas);
    }
    expect(AIRCRAFT_DATA.c172s.published.serviceCeilingFt).toBeLessThan(AIRCRAFT_DATA.da62.published.serviceCeilingFt);
    expect(AIRCRAFT_DATA.da62.published.serviceCeilingFt).toBeLessThan(AIRCRAFT_DATA.a320neo.published.serviceCeilingFt);
    expect(AIRCRAFT_DATA.a320neo.published.serviceCeilingFt).toBeLessThan(AIRCRAFT_DATA.b789.published.serviceCeilingFt);
  });
});

describe.each(CIVIL_AIRCRAFT_IDS.map((id) => [id] as const))('%s published figures', (id) => {
  const data = AIRCRAFT_DATA[id];
  const pub = data.published;
  const isJet = JETS.includes(id);

  it('has positive, finite numbers throughout', () => {
    const numbers: Record<string, number | undefined> = {
      mtowKg: pub.mtowKg,
      emptyKg: pub.emptyKg,
      mlwKg: pub.mlwKg,
      wingAreaM2: pub.wingAreaM2,
      wingSpanM: pub.wingSpanM,
      lengthM: pub.lengthM,
      heightM: pub.heightM,
      stallCleanKt: pub.stallCleanKt,
      stallLandingKt: pub.stallLandingKt,
      stallLandingMassKg: pub.stallLandingMassKg,
      cruiseKtas: pub.cruiseKtas,
      cruiseAltFt: pub.cruiseAltFt,
      maxSpeedKt: pub.maxSpeedKt,
      serviceCeilingFt: pub.serviceCeilingFt,
      climbRateFpm: pub.climbRateFpm,
      rangeNm: pub.rangeNm,
      defaultMassKg: data.defaultMassKg,
    };
    for (const [name, value] of Object.entries(numbers)) {
      expect(value, name).toBeDefined();
      expect(Number.isFinite(value), name).toBe(true);
      expect(value, name).toBeGreaterThan(0);
    }
    expect((pub.seats ?? '').length).toBeGreaterThan(0);
  });

  it('has consistent masses: OEW < MLW <= MTOW', () => {
    const mlw = pub.mlwKg ?? Number.NaN;
    expect(pub.emptyKg).toBeLessThan(mlw);
    expect(mlw).toBeLessThanOrEqual(pub.mtowKg);
    expect(pub.emptyKg / pub.mtowKg).toBeGreaterThan(0.45);
    expect(pub.emptyKg / pub.mtowKg).toBeLessThan(0.75);
    expect(pub.stallLandingMassKg).toBe(isJet ? pub.mlwKg : pub.mtowKg);
  });

  it('has consistent speeds: Vs0 < Vs1 < cruise, and cruise inside the envelope', () => {
    expect(pub.stallLandingKt).toBeLessThan(pub.stallCleanKt);
    expect(pub.stallCleanKt).toBeLessThan(pub.cruiseKtas);
    expect(pub.stallCleanKt).toBeLessThan(pub.maxSpeedKt);
    expect(pub.cruiseAltFt).toBeLessThanOrEqual(pub.serviceCeilingFt);
    if (isJet) {
      const mach = pub.cruiseMach ?? Number.NaN;
      const mmo = pub.mmo ?? Number.NaN;
      expect(mach).toBeGreaterThan(0.7);
      expect(mach).toBeLessThan(mmo);
      expect(mmo).toBeLessThan(1);
      expect(pub.cruiseAltFt).toBeGreaterThanOrEqual(36089);
      // Cruise TAS must be the cruise Mach at the stratospheric speed of sound (573.57 kt).
      expect(pub.cruiseKtas / (mach * 573.57)).toBeCloseTo(1, 2);
      expect(pub.cruisePowerFraction).toBeUndefined();
    } else {
      const power = pub.cruisePowerFraction ?? Number.NaN;
      expect(power).toBeGreaterThan(0.5);
      expect(power).toBeLessThanOrEqual(1);
      expect(pub.cruiseKtas).toBeLessThan(pub.maxSpeedKt * 1.25);
      expect(pub.cruiseMach).toBeUndefined();
      expect(pub.mmo).toBeUndefined();
    }
  });

  it('implies physically plausible maximum lift coefficients', () => {
    const clClean = liftCoefficient(pub.mtowKg, pub.stallCleanKt, pub.wingAreaM2);
    const clLanding = liftCoefficient(pub.stallLandingMassKg, pub.stallLandingKt, pub.wingAreaM2);
    expect(clClean).toBeGreaterThan(1.1);
    expect(clClean).toBeLessThan(1.8);
    expect(clLanding).toBeGreaterThan(clClean);
    expect(clLanding).toBeLessThan(3.2);
  });

  it('has plausible dimensions, ceiling, climb rate and range for its class', () => {
    const aspectRatio = (pub.wingSpanM * pub.wingSpanM) / pub.wingAreaM2;
    expect(aspectRatio).toBeGreaterThan(6);
    expect(aspectRatio).toBeLessThan(13);
    expect(pub.heightM).toBeLessThan(pub.lengthM);
    if (isJet) {
      expect(pub.serviceCeilingFt).toBeGreaterThanOrEqual(39000);
      expect(pub.serviceCeilingFt).toBeLessThanOrEqual(45000);
      expect(pub.climbRateFpm).toBeGreaterThan(1500);
      expect(pub.climbRateFpm).toBeLessThan(4500);
      expect(pub.rangeNm).toBeGreaterThan(3000);
      expect(pub.maxSpeedKt).toBeGreaterThanOrEqual(330);
      expect(pub.maxSpeedKt).toBeLessThanOrEqual(365);
    } else {
      expect(pub.serviceCeilingFt).toBeGreaterThanOrEqual(12000);
      expect(pub.serviceCeilingFt).toBeLessThanOrEqual(25000);
      expect(pub.climbRateFpm).toBeGreaterThan(500);
      expect(pub.climbRateFpm).toBeLessThan(2000);
      expect(pub.rangeNm).toBeGreaterThan(400);
      expect(pub.rangeNm).toBeLessThan(2000);
      expect(pub.maxSpeedKt).toBeLessThan(250);
    }
  });

  it('describes the engines', () => {
    const { engine } = pub;
    expect(engine.model.length).toBeGreaterThan(5);
    expect(engine.count).toBe(id === 'c172s' ? 1 : 2);
    if (isJet) {
      expect(engine.kind).toBe('turbofan');
      const thrustKn = engine.thrustKn ?? Number.NaN;
      expect(thrustKn).toBeGreaterThan(100);
      expect(engine.powerKw).toBeUndefined();
      // Static thrust-to-weight of a twin-jet airliner at MTOW.
      const thrustToWeight = (engine.count * thrustKn * 1000) / (pub.mtowKg * G);
      expect(thrustToWeight).toBeGreaterThan(0.24);
      expect(thrustToWeight).toBeLessThan(0.36);
    } else {
      expect(engine.kind).toBe('piston');
      const powerKw = engine.powerKw ?? Number.NaN;
      expect(powerKw).toBeGreaterThan(100);
      expect(powerKw).toBeLessThan(200);
      expect(engine.thrustKn).toBeUndefined();
    }
  });

  it('cites at least two sources with https URLs', () => {
    expect(pub.sources.length).toBeGreaterThanOrEqual(2);
    for (const source of pub.sources) {
      expect(source.label.trim().length).toBeGreaterThan(10);
      expect(source.url.startsWith('https://')).toBe(true);
      const url = new URL(source.url);
      expect(url.protocol).toBe('https:');
      expect(url.hostname).toContain('.');
    }
    const hosts = new Set(pub.sources.map((s) => new URL(s.url).hostname));
    expect(hosts.size).toBeGreaterThanOrEqual(2);
    const labels = new Set(pub.sources.map((s) => s.label));
    expect(labels.size).toBe(pub.sources.length);
  });

  it('states in a source label which airliner stall speeds are derived', () => {
    const flagged = pub.sources.some((s) => s.label.includes('DERIVED'));
    expect(flagged).toBe(isJet);
  });

  it('starts at the specified fraction of MTOW', () => {
    const fraction = data.defaultMassKg / pub.mtowKg;
    expect(fraction).toBeCloseTo(isJet ? 0.8 : 0.9, 2);
    expect(data.defaultMassKg).toBeGreaterThan(pub.emptyKg);
    expect(data.defaultMassKg).toBeLessThanOrEqual(pub.mtowKg);
  });
});

describe.each(CIVIL_AIRCRAFT_IDS.map((id) => [id] as const))('%s flaps and spoilers', (id) => {
  const data = AIRCRAFT_DATA[id];

  it('has flap positions strictly increasing from 0 to 1', () => {
    const { flaps } = data;
    expect(flaps.length).toBeGreaterThanOrEqual(3);
    expect(flaps[0].position).toBe(0);
    expect(flaps[0].deg).toBe(0);
    expect(flaps[flaps.length - 1].position).toBe(1);
    for (let i = 1; i < flaps.length; i += 1) {
      expect(flaps[i].position).toBeGreaterThan(flaps[i - 1].position);
      expect(flaps[i].deg).toBeGreaterThanOrEqual(flaps[i - 1].deg);
    }
    expect(flaps[flaps.length - 1].deg).toBeGreaterThanOrEqual(25);
    expect(flaps[flaps.length - 1].deg).toBeLessThanOrEqual(45);
    expect(new Set(flaps.map((f) => f.label)).size).toBe(flaps.length);
  });

  it('uses the real placard labels', () => {
    const labels = data.flaps.map((f) => f.label);
    const expected: Record<CivilAircraftId, string[]> = {
      c172s: ['UP', '10°', '20°', 'FULL'],
      da62: ['UP', 'T/O', 'LDG'],
      a320neo: ['0', '1', '1+F', '2', '3', 'FULL'],
      b789: ['UP', '1', '5', '15', '20', '25', '30'],
      a359: ['0', '1', '1+F', '2', '3', 'FULL'],
    };
    expect(labels).toEqual(expected[id]);
    expect(labels.length).toBeLessThanOrEqual(7);
  });

  it('has spoilers only on the jets', () => {
    expect(data.hasSpoilers).toBe(JETS.includes(id));
  });
});

describe.each(CIVIL_AIRCRAFT_IDS.map((id) => [id] as const))('%s geometry', (id) => {
  const data = AIRCRAFT_DATA[id];
  const dims = AIRCRAFT_DIMENSIONS[id];
  const { geometry } = data;
  const pub = data.published;
  const nose = gearLeg(data, 'nose');
  const mainL = gearLeg(data, 'mainL');
  const mainR = gearLeg(data, 'mainR');

  it('has a tricycle gear: steerable nose leg, two braked main legs', () => {
    expect(geometry.gear.map((g) => g.id).sort()).toEqual(['mainL', 'mainR', 'nose']);
    expect(nose.steerable).toBe(true);
    expect(nose.braked).toBe(false);
    for (const main of [mainL, mainR]) {
      expect(main.steerable).toBe(false);
      expect(main.braked).toBe(true);
    }
    expect(geometry.gearRetractable).toBe(id !== 'c172s');
  });

  it('has a symmetric gear with the nose leg ahead of the CG and the mains behind it', () => {
    expect(nose.pos[1]).toBe(0);
    expect(mainL.pos[1]).toBeLessThan(0);
    expect(mainL.pos[1]).toBe(-mainR.pos[1]);
    expect(mainL.pos[0]).toBe(mainR.pos[0]);
    expect(mainL.pos[2]).toBe(mainR.pos[2]);
    expect(nose.pos[0]).toBeGreaterThan(0);
    expect(mainL.pos[0]).toBeLessThan(0);
    for (const leg of [nose, mainL, mainR]) {
      expect(leg.pos[2]).toBeGreaterThan(0);
    }
  });

  it('matches the published wheelbase and track within 3 %', () => {
    const wheelbase = nose.pos[0] - mainL.pos[0];
    const track = mainR.pos[1] - mainL.pos[1];
    expect(dims.wheelbaseM).toBeGreaterThan(0);
    expect(dims.trackM).toBeGreaterThan(0);
    expect(Math.abs(wheelbase / dims.wheelbaseM - 1)).toBeLessThan(0.03);
    expect(Math.abs(track / dims.trackM - 1)).toBeLessThan(0.03);
  });

  it('carries a plausible share of the weight on the nose gear at the nominal CG', () => {
    const wheelbase = nose.pos[0] - mainL.pos[0];
    const noseShare = -mainL.pos[0] / wheelbase;
    // Airliners carry 5-10 % on the nose gear; a Cessna 172 (short wheelbase, engine well
    // ahead of the nose wheel) carries over a quarter.
    expect(noseShare).toBeGreaterThan(0.04);
    expect(noseShare).toBeLessThan(JETS.includes(id) ? 0.12 : 0.32);
  });

  it('sits at the documented ground attitude on its gear', () => {
    const pitchDeg = (Math.atan2(nose.pos[2] - mainL.pos[2], nose.pos[0] - mainL.pos[0]) * 180) / Math.PI;
    expect(pitchDeg).toBeCloseTo(dims.stance.groundPitchDeg, 1);
    expect(Math.abs(pitchDeg)).toBeLessThan(3);
    // With every leg compressed by the static deflection, all three tyres touch the ground.
    for (const leg of [nose, mainL, mainR]) {
      const parked: Vec3 = [leg.pos[0], leg.pos[1], leg.pos[2] - dims.stance.gearStaticDeflectionM];
      expect(Math.abs(parkedHeight(id, parked))).toBeLessThan(0.002);
    }
    expect(dims.stance.gearStaticDeflectionM).toBeGreaterThan(0);
    expect(dims.stance.gearStaticDeflectionM).toBeLessThan(0.5);
  });

  it('has every required hull point, symmetric left to right', () => {
    const ids = geometry.hull.map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
    const required = ['nose', 'tail', 'wingtipL', 'wingtipR', 'belly', 'finTip'];
    if (JETS.includes(id)) required.push('nacelleBottomL', 'nacelleBottomR', 'tailplaneTipL', 'tailplaneTipR');
    if (id === 'c172s') required.push('propArcBottom');
    if (id === 'da62') required.push('propArcBottomL', 'propArcBottomR', 'tailplaneTipL', 'tailplaneTipR');
    for (const name of required) {
      expect(ids, name).toContain(name);
    }
    for (const leftId of ids.filter((name) => name.endsWith('L'))) {
      const left = hullPoint(data, leftId);
      const right = hullPoint(data, `${leftId.slice(0, -1)}R`);
      expect(left[1]).toBeLessThan(0);
      expect(right).toEqual([left[0], -left[1], left[2]]);
    }
  });

  it('has hull extremities that reproduce the published span, length and height', () => {
    const noseTip = hullPoint(data, 'nose');
    const tail = hullPoint(data, 'tail');
    const wingtipL = hullPoint(data, 'wingtipL');
    const wingtipR = hullPoint(data, 'wingtipR');
    const finTip = hullPoint(data, 'finTip');
    expect(wingtipR[1] - wingtipL[1]).toBeCloseTo(pub.wingSpanM, 1);
    expect(noseTip[0]).toBeCloseTo(dims.stance.cgStationM, 2);
    const hullLength = noseTip[0] - Math.min(...geometry.hull.map((h) => h.pos[0]));
    expect(hullLength).toBeLessThanOrEqual(pub.lengthM + 0.01);
    expect(hullLength / pub.lengthM).toBeGreaterThan(0.95);
    expect(tail[0]).toBeLessThan(mainL.pos[0]);
    // The fin tip is the highest point; published overall height within 2 %.
    const top = Math.max(...geometry.hull.map((h) => parkedHeight(id, h.pos)));
    expect(parkedHeight(id, finTip)).toBe(top);
    expect(Math.abs(top / pub.heightM - 1)).toBeLessThan(0.02);
  });

  it('keeps every hull point clear of the ground when parked, lowest point being belly, nacelle or propeller', () => {
    for (const point of geometry.hull) {
      expect(parkedHeight(id, point.pos), point.id).toBeGreaterThan(0.15);
    }
    const nacelleOrProp = geometry.hull.filter((h) => h.id.startsWith('nacelleBottom') || h.id.startsWith('propArcBottom'));
    expect(nacelleOrProp.length).toBe(pub.engine.count);
    for (const point of nacelleOrProp) {
      expect(parkedHeight(id, point.pos), point.id).toBeLessThan(1);
    }
  });

  it('puts the pilot eye in the left seat, ahead of the CG and above it', () => {
    const [x, y, z] = geometry.eye;
    expect(y).toBeLessThan(0);
    expect(y).toBeGreaterThan(-0.7);
    expect(z).toBeLessThan(0);
    expect(x).toBeLessThan(hullPoint(data, 'nose')[0]);
    if (JETS.includes(id)) {
      expect(x).toBeGreaterThan(nose.pos[0]);
    } else {
      expect(x).toBeGreaterThan(mainL.pos[0]);
    }
  });

  it('has one engine position per engine, symmetric, with propeller data only on the pistons', () => {
    expect(geometry.engines.length).toBe(pub.engine.count);
    if (pub.engine.count === 1) {
      expect(geometry.engines[0][1]).toBe(0);
    } else {
      const [left, right] = geometry.engines;
      expect(left[1]).toBeLessThan(0);
      expect(right).toEqual([left[0], -left[1], left[2]]);
      expect(right[1]).toBeLessThan(pub.wingSpanM / 2);
    }
    if (PISTONS.includes(id)) {
      const diameter = geometry.propDiameterM ?? Number.NaN;
      expect(diameter).toBeGreaterThan(1.5);
      expect(diameter).toBeLessThan(2.2);
      // The propeller arc bottom is half a diameter below the hub and clear of the ground.
      const arcBottoms = geometry.hull.filter((h) => h.id.startsWith('propArcBottom'));
      arcBottoms.forEach((bottom, i) => {
        const hubHeight = parkedHeight(id, geometry.engines[i]);
        expect(hubHeight - parkedHeight(id, bottom.pos)).toBeCloseTo(diameter / 2, 1);
      });
    } else {
      expect(geometry.propDiameterM).toBeUndefined();
    }
  });
});

describe('stance helpers', () => {
  const stance = { cgStationM: 10, cgHeightM: 2, groundPitchDeg: 0, gearStaticDeflectionM: 0.1 };

  it('converts station / height pairs into the body frame (x forward, z down)', () => {
    expect(bodyPoint(stance, 4, 1.5, 3)).toEqual([6, 1.5, -1]);
    expect(bodyPoint(stance, 12, -2, 0)).toEqual([-2, -2, 2]);
  });

  it('places gear contact points one static deflection below the parked ground plane', () => {
    expect(gearContact(stance, 12, 3)).toEqual([-2, 3, 2.1]);
  });

  it('accounts for the parked pitch attitude', () => {
    const pitched = { ...stance, groundPitchDeg: 2 };
    const theta = (2 * Math.PI) / 180;
    const [x, , z] = bodyPoint(pitched, 4, 0, 0);
    // Height of that body point above the ground must come back as the 0 m that was asked for.
    expect(pitched.cgHeightM + x * Math.sin(theta) - z * Math.cos(theta)).toBeCloseTo(0, 3);
  });

  it('maps slat and flap fractions onto a monotonic 0..1 high-lift position', () => {
    expect(highLiftPosition(0, 0)).toBe(0);
    expect(highLiftPosition(1, 1)).toBe(1);
    expect(highLiftPosition(1, 0)).toBe(0.2);
    expect(highLiftPosition(0.5, 0.5)).toBe(0.5);
  });
});
