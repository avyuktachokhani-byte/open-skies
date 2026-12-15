import { describe, expect, it } from 'vitest';
import { buildHudModel, gearFlag, hudWarnings, sameHudModel, spoilerFlag, brakeFlag, flapFlag } from '@/components/hud/hudModel';
import type { FlightTelemetry } from '@/engine/flight/FlightSystem';
import { assessHazard, type HazardInput } from '@/engine/flight/hazards';
import { GROUND_SPAWN_AREA, airSpawnArea, spawnAreaReachM, surveySpawnArea } from '@/engine/flight/spawnArea';
import { flapDegrees, modelMatrixColumns, propVisualStep, PROP_MAX_STEP_RAD } from '@/engine/render/aircraftPose';
import { quatFromEuler, quatToMatrix, nedToEcefQuat, quatMultiply } from '@/lib/geo/attitude';
import { meridianRadius, primeVerticalRadius, type Mat3 } from '@/lib/geo/wgs84';
import { AIRCRAFT } from '@/sim';
import type { Quat, Vec3 } from '@/sim/types';

const DEG = Math.PI / 180;

function telemetry(partial: Partial<FlightTelemetry> = {}): FlightTelemetry {
  return {
    latDeg: 10,
    lonDeg: -30,
    altEllipsoidM: 610,
    altMslM: 609.6,
    aglM: 600,
    tasMs: 55,
    iasMs: 54,
    mach: 0.16,
    groundSpeedMs: 55,
    verticalSpeedMs: 0,
    headingDeg: 90,
    trackDeg: 90,
    pitchDeg: 2,
    rollDeg: 0,
    alphaDeg: 3,
    betaDeg: 0,
    gLoad: 1,
    throttle: 0.7,
    enginePower: 0.7,
    engineRpm: 2400,
    flapIndex: 0,
    flapPos: 0,
    gearPos: 1,
    spoilerPos: 0,
    brake: 0,
    onGround: false,
    stallWarning: false,
    stalled: false,
    overspeed: false,
    stallSpeedMs: 27,
    crashed: null,
    aircraftId: 'c172s',
    hazard: null,
    parkingBrake: false,
    gearLeverDown: true,
    spoilerLever: 0,
    flightTimeS: 12,
    ...partial,
  };
}

describe('HUD model', () => {
  it('formats the readouts in aviation units', () => {
    const model = buildHudModel(telemetry(), AIRCRAFT.c172s, 'aviation', false);
    expect(model.speed).toBe('105');
    expect(model.speedUnit).toBe('kt');
    expect(model.groundSpeed).toBe('GS 107 kt');
    expect(model.mach).toBeNull();
    expect(model.altitude).toBe('2,000');
    expect(model.agl).toBe('AGL 1,969 ft');
    expect(model.heading).toBe('090');
    expect(model.verticalSpeed).toBe('0 fpm');
    expect(model.throttle).toBe('70%');
    expect(model.gear).toEqual({ text: 'FIXED', tone: 'dim' });
    expect(model.flaps.text).toBe(AIRCRAFT.c172s.flaps[0].label);
    expect(model.spoilers).toBeNull();
    expect(model.warnings).toEqual([]);
  });

  it('follows the unit setting', () => {
    const metric = buildHudModel(telemetry(), AIRCRAFT.c172s, 'metric', false);
    expect(metric.speedUnit).toBe('km/h');
    expect(metric.altitude).toBe('610');
    expect(metric.agl).toBe('AGL 600 m');
  });

  it('says when the ground is unknown', () => {
    expect(buildHudModel(telemetry({ aglM: null }), AIRCRAFT.c172s, 'aviation', false).agl).toBe('AGL --- ft');
  });

  it('shows Mach for jets at speed', () => {
    const model = buildHudModel(telemetry({ mach: 0.78, aircraftId: 'a320neo' }), AIRCRAFT.a320neo, 'aviation', false);
    expect(model.mach).toBe('M 0.78');
    expect(model.spoilers).toEqual({ text: 'RET', tone: 'dim' });
  });

  it('describes gear, brakes, spoilers and flaps', () => {
    expect(gearFlag(true, 1, true).text).toBe('DOWN');
    expect(gearFlag(true, 0, false).text).toBe('UP');
    expect(gearFlag(true, 0.5, true).text).toBe('TRANSIT');
    expect(gearFlag(false, 1, true).text).toBe('FIXED');
    expect(brakeFlag(true, 1).text).toBe('PARK');
    expect(brakeFlag(false, 1).text).toBe('ON');
    expect(brakeFlag(false, 0).text).toBe('OFF');
    expect(spoilerFlag(true, 1)?.text).toBe('EXT 100%');
    expect(spoilerFlag(false, 1)).toBeNull();
    const spec = AIRCRAFT.c172s;
    expect(flapFlag(spec, 1, spec.flaps[1].position).text).toBe(spec.flaps[1].label);
    expect(flapFlag(spec, 2, spec.flaps[1].position).text).toBe(`${spec.flaps[2].label} ↓`);
  });

  it('raises warnings, most urgent first, and none while crashed', () => {
    const warnings = hudWarnings(telemetry({ hazard: 'pull-up', stalled: true, overspeed: true }), true);
    expect(warnings.map((warning) => warning.id)).toEqual(['pull-up', 'stall', 'overspeed', 'estimated']);
    expect(hudWarnings(telemetry({ stalled: true, crashed: 'terrain' }), false)).toEqual([]);
    // The stall warning horn sounds on the ground at low speed in a real aircraft; the HUD keeps quiet there.
    expect(hudWarnings(telemetry({ stallWarning: true, onGround: true }), false)).toEqual([]);
    expect(hudWarnings(telemetry({ stallWarning: true }), false).map((warning) => warning.id)).toEqual(['stall']);
  });

  it('compares models by what they show', () => {
    const a = buildHudModel(telemetry(), AIRCRAFT.c172s, 'aviation', false);
    const b = buildHudModel(telemetry({ latDeg: 10.001 }), AIRCRAFT.c172s, 'aviation', false);
    const c = buildHudModel(telemetry({ iasMs: 60 }), AIRCRAFT.c172s, 'aviation', false);
    expect(sameHudModel(a, b)).toBe(true);
    expect(sameHudModel(a, c)).toBe(false);
    expect(sameHudModel(null, a)).toBe(false);
  });
});

function hazard(partial: Partial<HazardInput>): HazardInput {
  return {
    onGround: false,
    crashed: false,
    aglM: 600,
    verticalSpeedMs: 0,
    speedMs: 60,
    gearRetractable: true,
    gearPos: 1,
    aheadDistanceM: null,
    aheadSource: null,
    aheadRiseM: null,
    ...partial,
  };
}

describe('ground-proximity warnings', () => {
  it('is quiet in normal flight, on the ground and on a stabilised approach', () => {
    expect(assessHazard(hazard({}))).toBeNull();
    expect(assessHazard(hazard({ onGround: true, aglM: 0 }))).toBeNull();
    expect(
      assessHazard(
        hazard({ aglM: 60, verticalSpeedMs: -3.5, aheadDistanceM: 400, aheadSource: 'terrain', aheadRiseM: 0 }),
      ),
    ).toBeNull();
  });

  it('calls pull up when sinking fast close to the ground', () => {
    expect(assessHazard(hazard({ aglM: 100, verticalSpeedMs: -25 }))).toBe('pull-up');
  });

  it('warns of terrain and obstacles in the flight path', () => {
    expect(assessHazard(hazard({ aheadDistanceM: 300, aheadSource: 'terrain', aheadRiseM: 200 }))).toBe('terrain');
    expect(assessHazard(hazard({ aheadDistanceM: 300, aheadSource: 'fixture', aheadRiseM: 30 }))).toBe('obstacle');
    expect(assessHazard(hazard({ aheadDistanceM: 5000, aheadSource: 'terrain', aheadRiseM: 200 }))).toBeNull();
  });

  it('reminds about the gear when low and descending with it up', () => {
    expect(assessHazard(hazard({ aglM: 100, verticalSpeedMs: -2, gearPos: 0 }))).toBe('gear');
    expect(assessHazard(hazard({ aglM: 100, verticalSpeedMs: -2, gearPos: 0, gearRetractable: false }))).toBeNull();
  });
});

describe('spawn area survey', () => {
  const lat = 10 * DEG;
  const lon = -30 * DEG;
  const perLat = meridianRadius(lat);
  const perLon = primeVerticalRadius(lat) * Math.cos(lat);
  const flat = () => 0;

  it('measures from the highest surface in the disc and the corridor ahead', () => {
    const area = airSpawnArea(60);
    // A 300 m tower 1.4 km north (ahead on heading 000) and a 900 m mast 1.4 km south (behind).
    const towers = (latRad: number, lonRad: number) => {
      const north = (latRad - lat) * perLat;
      const east = (lonRad - lon) * perLon;
      if (Math.abs(east) < 40 && Math.abs(north - 1400) < 40) {
        return 300;
      }
      if (Math.abs(east) < 40 && Math.abs(north + 1400) < 40) {
        return 900;
      }
      return 5;
    };
    const ahead = surveySpawnArea(towers, lat, lon, 0, area);
    expect(ahead.maxHeightM).toBe(300);
    expect(ahead.centreHeightM).toBe(5);
    expect(ahead.known).toBe(ahead.total);
    // Facing south, the 900 m mast is ahead instead.
    expect(surveySpawnArea(towers, lat, lon, Math.PI, area).maxHeightM).toBe(900);
  });

  it('reports unknown ground as unknown', () => {
    const survey = surveySpawnArea(() => undefined, lat, lon, 0, GROUND_SPAWN_AREA);
    expect(survey.known).toBe(0);
    expect(survey.maxHeightM).toBeNull();
    expect(survey.centreHeightM).toBeNull();
    expect(surveySpawnArea(flat, lat, lon, 0, GROUND_SPAWN_AREA).maxHeightM).toBe(0);
  });

  it('reaches further for faster aircraft, within limits', () => {
    expect(spawnAreaReachM(airSpawnArea(250))).toBeGreaterThan(spawnAreaReachM(airSpawnArea(50)));
    expect(airSpawnArea(1000).corridorLengthM).toBe(5_000);
    expect(airSpawnArea(Number.NaN).corridorLengthM).toBeGreaterThan(0);
  });
});

function columnAxis(columns: number[], index: number): Vec3 {
  return [columns[index * 4], columns[index * 4 + 1], columns[index * 4 + 2]];
}

describe('aircraft pose', () => {
  it('maps the body frame onto the Cesium model frame (X nose, Y left wing, Z up)', () => {
    // Level, heading east at 10 N 30 W.
    const latRad = 10 * DEG;
    const lonRad = -30 * DEG;
    const local: Quat = [0, 0, 0, 1];
    quatFromEuler(90 * DEG, 0, 0, local);
    const nedToEcef: Quat = [0, 0, 0, 1];
    nedToEcefQuat(latRad, lonRad, nedToEcef);
    const bodyToEcef = quatMultiply(nedToEcef, local, [0, 0, 0, 1]);
    const r: Mat3 = quatToMatrix(bodyToEcef, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const columns = modelMatrixColumns(r, [1, 2, 3], new Array<number>(16).fill(0));

    const east: Vec3 = [-Math.sin(lonRad), Math.cos(lonRad), 0];
    const up: Vec3 = [Math.cos(latRad) * Math.cos(lonRad), Math.cos(latRad) * Math.sin(lonRad), Math.sin(latRad)];
    const north: Vec3 = [-Math.sin(latRad) * Math.cos(lonRad), -Math.sin(latRad) * Math.sin(lonRad), Math.cos(latRad)];
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // Model X (nose) points east, Y (left wing) north, Z (up) up.
    expect(dot(columnAxis(columns, 0), east)).toBeCloseTo(1, 9);
    expect(dot(columnAxis(columns, 1), north)).toBeCloseTo(1, 9);
    expect(dot(columnAxis(columns, 2), up)).toBeCloseTo(1, 9);
    expect(columns.slice(12)).toEqual([1, 2, 3, 1]);
    // A proper rotation: right-handed, so Cesium does not flip the triangle winding.
    const [x, y, z] = [columnAxis(columns, 0), columnAxis(columns, 1), columnAxis(columns, 2)];
    const cross: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    expect(dot(cross, z)).toBeCloseTo(1, 9);
  });

  it('interpolates flap angles between the placarded detents', () => {
    const spec = AIRCRAFT.c172s;
    expect(flapDegrees(spec, 0)).toBe(spec.flaps[0].deg);
    const last = spec.flaps[spec.flaps.length - 1];
    expect(flapDegrees(spec, 1)).toBe(last.deg);
    const a = spec.flaps[1];
    const b = spec.flaps[2];
    expect(flapDegrees(spec, (a.position + b.position) / 2)).toBeCloseTo((a.deg + b.deg) / 2, 9);
  });

  it('caps the drawn propeller step so it never strobes backwards', () => {
    const fullPower = propVisualStep(2700, 2700, 1 / 60);
    expect(fullPower).toBeLessThanOrEqual(PROP_MAX_STEP_RAD);
    expect(fullPower).toBeGreaterThan(0);
    expect(propVisualStep(700, 2700, 1 / 60)).toBeLessThan(fullPower);
    expect(propVisualStep(2700, 2700, 1 / 5)).toBeLessThanOrEqual(PROP_MAX_STEP_RAD);
    expect(propVisualStep(0, 2700, 1 / 60)).toBe(0);
    // Very slow rotation (engine starting) is drawn at its true speed.
    expect(propVisualStep(30, 2700, 1 / 60)).toBeCloseTo((30 / 60) * 2 * Math.PI * (1 / 60), 12);
  });
});
