/**
 * The fixture world (`?e2e=1&world=fixture`): a small synthetic scene for deterministic tests.
 * Nothing in it comes from the network. It is the open world's machinery (TerrainStore, Cesium
 * terrain provider, GroundProbe, layers) fed with a function instead of terrain tiles, plus a
 * few boxes that exist both as collision geometry and as visible Cesium geometry
 * (fixtureLayer.ts). This file is pure (no Cesium, no DOM): tests import the layout from here.
 *
 * Layout, in metres east / north of the origin (10.0 N, 30.0 W). All heights are ellipsoidal,
 * and the ground is at 0 m everywhere except the hill.
 *
 *                                   north
 *                                     ^            (hill: 300 m, centre 1 060.66 E, 1 060.66 N,
 *                                     |      /\      i.e. 1 500 m to the north-east, radius 600 m)
 *     arch                            |
 *     ||   =========================origin======            [building]
 *   -2 000 -1 500        runway 09/27 |      +500             +800           -> east
 *
 *   runway    45 m wide strip along the east-west line through the origin, from 1 500 m west
 *             to 500 m east. Painted on the ground only: the ground there is flat at 0 m.
 *   building  60 m (east-west) x 40 m (north-south) x 40 m tall, centred 800 m east.
 *   arch      2 000 m west: two pillars with a 120 m clear opening between them (inner faces at
 *             60 m north and 60 m south), carrying a deck whose underside is at 60 m and whose
 *             top is at 70 m. The deck is 20 m wide along the flight line, so an aircraft
 *             following the runway line passes under it.
 */
import { meridianRadius, primeVerticalRadius } from '@/lib/geo/wgs84';
import { BoxCollisionSource, type CollisionBox } from './collision';
import { FunctionTerrainSource } from './terrain/sources';

const DEG = Math.PI / 180;

export const FIXTURE = {
  originLatDeg: 10,
  originLonDeg: -30,
  /** Ellipsoidal height of the flat ground, metres. */
  groundHeightM: 0,
  hill: { eastM: 1060.66, northM: 1060.66, heightM: 300, radiusM: 600 },
  runway: { headingDeg: 90, westEndEastM: -1500, eastEndEastM: 500, widthM: 45 },
  building: { eastM: 800, northM: 0, sizeEastM: 60, sizeNorthM: 40, heightM: 40 },
  arch: {
    eastM: -2000,
    northM: 0,
    /** Clear distance between the pillars' inner faces. */
    openingM: 120,
    /** Pillar size across the opening (north-south). */
    pillarWidthM: 10,
    /** Size of pillars and deck along the flight line (east-west). */
    depthM: 20,
    deckBottomM: 60,
    deckTopM: 70,
  },
} as const;

const ORIGIN_LAT = FIXTURE.originLatDeg * DEG;
const ORIGIN_LON = FIXTURE.originLonDeg * DEG;
const METRES_PER_RAD_LAT = meridianRadius(ORIGIN_LAT);
const METRES_PER_RAD_LON = primeVerticalRadius(ORIGIN_LAT) * Math.cos(ORIGIN_LAT);

/** Geodetic position (radians) of a point given in metres east / north of the fixture origin. */
export function fixturePoint(eastM: number, northM: number): { latRad: number; lonRad: number } {
  return { latRad: ORIGIN_LAT + northM / METRES_PER_RAD_LAT, lonRad: ORIGIN_LON + eastM / METRES_PER_RAD_LON };
}

/** The same in degrees, for tests written against the e2e hook. */
export function fixturePointDeg(eastM: number, northM: number): { latDeg: number; lonDeg: number } {
  const point = fixturePoint(eastM, northM);
  return { latDeg: point.latRad / DEG, lonDeg: point.lonRad / DEG };
}

/**
 * The fixture terrain as a function: 0 m everywhere, plus the hill, a raised-cosine bump
 * (height * (1 + cos(pi * d / radius)) / 2 for d < radius; steepest slope 0.785, or 38 degrees).
 */
export function fixtureTerrainHeight(latRad: number, lonRad: number): number {
  const east = (lonRad - ORIGIN_LON) * METRES_PER_RAD_LON;
  const north = (latRad - ORIGIN_LAT) * METRES_PER_RAD_LAT;
  const { hill } = FIXTURE;
  const distance = Math.hypot(east - hill.eastM, north - hill.northM);
  if (distance >= hill.radiusM) {
    return FIXTURE.groundHeightM;
  }
  return FIXTURE.groundHeightM + (hill.heightM * (1 + Math.cos((Math.PI * distance) / hill.radiusM))) / 2;
}

/** Terrain source for a TerrainStore: `fixtureTerrainHeight` sampled into tiles, no network. */
export function createFixtureTerrainSource(): FunctionTerrainSource {
  return new FunctionTerrainSource({ name: 'fixture', maxLevel: 15, heightAt: fixtureTerrainHeight });
}

export interface FixtureBox extends CollisionBox {
  /** CSS colour the box is drawn in. */
  color: string;
}

function box(
  eastM: number,
  northM: number,
  sizeEastM: number,
  sizeNorthM: number,
  bottomM: number,
  topM: number,
  color: string,
): FixtureBox {
  return { ...fixturePoint(eastM, northM), sizeXM: sizeEastM, sizeYM: sizeNorthM, bottomM, topM, color };
}

/** The solids of the fixture world: the building, the two arch pillars and the arch deck. */
export function fixtureBoxes(): FixtureBox[] {
  const { building, arch } = FIXTURE;
  const ground = FIXTURE.groundHeightM;
  const pillarNorth = arch.openingM / 2 + arch.pillarWidthM / 2;
  const deckSpan = arch.openingM + 2 * arch.pillarWidthM;
  const concrete = '#b9b4a8';
  return [
    box(
      building.eastM,
      building.northM,
      building.sizeEastM,
      building.sizeNorthM,
      ground,
      ground + building.heightM,
      '#c9703f',
    ),
    box(arch.eastM, arch.northM + pillarNorth, arch.depthM, arch.pillarWidthM, ground, arch.deckBottomM, concrete),
    box(arch.eastM, arch.northM - pillarNorth, arch.depthM, arch.pillarWidthM, ground, arch.deckBottomM, concrete),
    box(
      arch.eastM,
      arch.northM,
      arch.depthM,
      deckSpan,
      arch.deckBottomM,
      arch.deckTopM,
      '#8f8a80',
    ),
  ];
}

/** Name of the fixture's collision source, as reported in `RaycastHit.source`. */
export const FIXTURE_SOURCE_NAME = 'fixture';

export function createFixtureCollisionSource(): BoxCollisionSource {
  return new BoxCollisionSource(FIXTURE_SOURCE_NAME, fixtureBoxes());
}
