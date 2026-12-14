import { describe, expect, it } from 'vitest';
import { ecefToGeodetic, geodeticToEcef } from '@/lib/geo/ecef';
import { ecefToEnuMatrix } from '@/lib/geo/frames';
import type { Vec3 } from '@/sim/types';
import { TerrainCollisionSource } from '@/engine/world/collision';
import {
  FIXTURE,
  createFixtureCollisionSource,
  createFixtureTerrainSource,
  fixturePoint,
  fixtureTerrainHeight,
} from '@/engine/world/fixture';
import { TerrainStore } from '@/engine/world/terrain/TerrainStore';

const DEG = Math.PI / 180;

/** ECEF point `heightM` above the fixture point (eastM, northM). */
function at(eastM: number, northM: number, heightM: number): Vec3 {
  const { latRad, lonRad } = fixturePoint(eastM, northM);
  return geodeticToEcef(latRad, lonRad, heightM, [0, 0, 0]);
}

/** Unit ECEF direction at the fixture origin for a heading (degrees from north) and pitch (degrees up). */
function direction(headingDeg: number, pitchDeg: number): Vec3 {
  const { latRad, lonRad } = fixturePoint(0, 0);
  const enu = ecefToEnuMatrix(latRad, lonRad, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const east = Math.sin(headingDeg * DEG) * Math.cos(pitchDeg * DEG);
  const north = Math.cos(headingDeg * DEG) * Math.cos(pitchDeg * DEG);
  const up = Math.sin(pitchDeg * DEG);
  return [
    enu[0] * east + enu[3] * north + enu[6] * up,
    enu[1] * east + enu[4] * north + enu[7] * up,
    enu[2] * east + enu[5] * north + enu[8] * up,
  ];
}

const DOWN = direction(0, -90);
const EAST = direction(90, 0);
const WEST = direction(270, 0);

async function fixtureTerrain(): Promise<{ store: TerrainStore; terrain: TerrainCollisionSource }> {
  const store = new TerrainStore({ source: createFixtureTerrainSource() });
  const origin = fixturePoint(0, 0);
  expect(await store.ensureLoaded(origin.latRad, origin.lonRad, 6000)).toBe(true);
  return { store, terrain: new TerrainCollisionSource(() => store) };
}

describe('fixture layout', () => {
  it('is flat at 0 m with a 300 m hill 1 500 m to the north-east', () => {
    const { hill } = FIXTURE;
    expect(Math.hypot(hill.eastM, hill.northM)).toBeCloseTo(1500, 1);
    const top = fixturePoint(hill.eastM, hill.northM);
    expect(fixtureTerrainHeight(top.latRad, top.lonRad)).toBeCloseTo(300, 6);
    const halfway = fixturePoint(hill.eastM + hill.radiusM / 2, hill.northM);
    expect(fixtureTerrainHeight(halfway.latRad, halfway.lonRad)).toBeCloseTo(150, 2);
    for (const [east, north] of [
      [0, 0],
      [-1500, 0],
      [500, 0],
      [hill.eastM + hill.radiusM + 1, hill.northM],
      [5000, -5000],
    ]) {
      const point = fixturePoint(east, north);
      expect(fixtureTerrainHeight(point.latRad, point.lonRad)).toBe(0);
    }
  });

  it('places points in metres east and north of 10 N 30 W', () => {
    const origin = fixturePoint(0, 0);
    expect(origin.latRad / DEG).toBeCloseTo(10, 12);
    expect(origin.lonRad / DEG).toBeCloseTo(-30, 12);
    const a = geodeticToEcef(origin.latRad, origin.lonRad, 0, [0, 0, 0]);
    const p = fixturePoint(800, -600);
    const b = geodeticToEcef(p.latRad, p.lonRad, 0, [0, 0, 0]);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeCloseTo(1000, 0);
  });
});

describe('TerrainCollisionSource', () => {
  it('reports the terrain height whatever maxHeightM says', async () => {
    const { terrain } = await fixtureTerrain();
    const top = fixturePoint(FIXTURE.hill.eastM, FIXTURE.hill.northM);
    expect(terrain.heightAt(top.latRad, top.lonRad)).toBeCloseTo(300, 0);
    expect(terrain.heightAt(fixturePoint(0, 0).latRad, fixturePoint(0, 0).lonRad)).toBeCloseTo(0, 6);
  });

  it('casts straight down onto flat ground and onto the hill', async () => {
    const { terrain } = await fixtureTerrain();
    const flat = terrain.raycast(at(100, 50, 1000), DOWN, 5000);
    expect(flat?.distance).toBeCloseTo(1000, 1);
    expect(flat?.source).toBe('terrain');

    const { hill } = FIXTURE;
    const onHill = terrain.raycast(at(hill.eastM, hill.northM, 1000), DOWN, 5000);
    expect(onHill?.distance).toBeCloseTo(700, 0);
    const side = terrain.raycast(at(hill.eastM + 300, hill.northM, 1000), DOWN, 5000);
    expect(side?.distance).toBeCloseTo(850, 0);
  });

  it('finds the hillside with a level ray and reports where', async () => {
    const { terrain } = await fixtureTerrain();
    const { hill } = FIXTURE;
    // Flying east at 150 m towards the hill centre from 2 km west of it.
    const hit = terrain.raycast(at(hill.eastM - 2000, hill.northM, 150), EAST, 10_000);
    // The 150 m contour is half-way up the bump: 300 m from the centre.
    expect(hit?.distance).toBeCloseTo(2000 - 300, -1);
    const where = ecefToGeodetic(hit!.position[0], hit!.position[1], hit!.position[2], { lat: 0, lon: 0, height: 0 });
    expect(Math.abs(where.height - fixtureTerrainHeight(where.lat, where.lon))).toBeLessThan(0.5);
  });

  it('respects maxDist, misses above the hill, and never tunnels through the 38 degree slope', async () => {
    const { terrain } = await fixtureTerrain();
    const { hill } = FIXTURE;
    expect(terrain.raycast(at(hill.eastM - 2000, hill.northM, 150), EAST, 1000)).toBeNull();
    expect(terrain.raycast(at(hill.eastM - 2000, hill.northM, 320), EAST, 4000)).toBeNull();
    // Grazing passes 1 m below the summit from several directions must all hit.
    for (const heading of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const offset = 1500;
      const from = at(
        hill.eastM - Math.sin(heading * DEG) * offset,
        hill.northM - Math.cos(heading * DEG) * offset,
        299,
      );
      const hit = terrain.raycast(from, direction(heading, 0), 4000);
      expect(hit, `heading ${heading}`).not.toBeNull();
      expect(hit!.distance).toBeGreaterThan(offset - 60);
      expect(hit!.distance).toBeLessThan(offset);
    }
  });

  it('a ray starting underground hits at distance 0', async () => {
    const { terrain } = await fixtureTerrain();
    const hit = terrain.raycast(at(FIXTURE.hill.eastM, FIXTURE.hill.northM, 100), EAST, 100);
    expect(hit?.distance).toBe(0);
  });

  it('skips empty sky: a ray from 12 km up reaches the ground in a handful of samples', async () => {
    const { terrain } = await fixtureTerrain();
    expect(terrain.raycast(at(0, 0, 12_000), DOWN, 20_000)?.distance).toBeCloseTo(12_000, 1);
    expect(terrain.raycast(at(0, 0, 12_000), direction(90, 5), 50_000)).toBeNull();
  });

  it('treats terrain that is not loaded as unknown, not as empty and not as solid', () => {
    const store = new TerrainStore({ source: createFixtureTerrainSource() });
    const terrain = new TerrainCollisionSource(() => store);
    const origin = fixturePoint(0, 0);
    expect(terrain.heightAt(origin.latRad, origin.lonRad)).toBeUndefined();
    expect(terrain.raycast(at(0, 0, 500), DOWN, 2000)).toBeNull();
  });
});

describe('fixture boxes (BoxCollisionSource)', () => {
  const boxes = createFixtureCollisionSource();
  const { building, arch } = FIXTURE;
  const inside = fixturePoint(building.eastM, building.northM);
  const underDeck = fixturePoint(arch.eastM, arch.northM);

  it('reports the building roof inside its 60 m x 40 m footprint only', () => {
    expect(boxes.heightAt(inside.latRad, inside.lonRad)).toBe(40);
    const corner = fixturePoint(building.eastM + 29, building.northM + 19);
    expect(boxes.heightAt(corner.latRad, corner.lonRad)).toBe(40);
    const outsideEast = fixturePoint(building.eastM + 31, building.northM);
    const outsideNorth = fixturePoint(building.eastM, building.northM + 21);
    expect(boxes.heightAt(outsideEast.latRad, outsideEast.lonRad)).toBeUndefined();
    expect(boxes.heightAt(outsideNorth.latRad, outsideNorth.lonRad)).toBeUndefined();
  });

  it('ignores surfaces above maxHeightM: under the deck there is nothing, on it the deck top', () => {
    expect(boxes.heightAt(underDeck.latRad, underDeck.lonRad)).toBe(70);
    expect(boxes.heightAt(underDeck.latRad, underDeck.lonRad, 71)).toBe(70);
    expect(boxes.heightAt(underDeck.latRad, underDeck.lonRad, 59)).toBeUndefined();
    expect(boxes.heightAt(inside.latRad, inside.lonRad, 39.9)).toBeUndefined();
    // At a pillar the deck above and the pillar below are both solid.
    const pillar = fixturePoint(arch.eastM, arch.northM + 65);
    expect(boxes.heightAt(pillar.latRad, pillar.lonRad)).toBe(70);
    expect(boxes.heightAt(pillar.latRad, pillar.lonRad, 65)).toBe(60);
  });

  it('lets a ray pass under the deck between the pillars', () => {
    const from = at(arch.eastM - 500, 0, 30);
    expect(boxes.raycast(from, EAST, 1000)).toBeNull();
    expect(boxes.raycast(at(arch.eastM - 500, 55, 55), EAST, 1000)).toBeNull();
  });

  it('stops a ray at a pillar, at the deck and at the building', () => {
    const pillar = boxes.raycast(at(arch.eastM - 500, 65, 30), EAST, 1000);
    expect(pillar?.distance).toBeCloseTo(500 - arch.depthM / 2, 1);
    expect(pillar?.source).toBe('fixture');
    const deck = boxes.raycast(at(arch.eastM - 500, 0, 65), EAST, 1000);
    expect(deck?.distance).toBeCloseTo(490, 1);
    // From the origin eastwards at 20 m: the building's west wall is at 800 - 30 = 770 m.
    expect(boxes.raycast(at(0, 0, 20), EAST, 2000)?.distance).toBeCloseTo(770, 1);
    expect(boxes.raycast(at(0, 0, 20), EAST, 700)).toBeNull();
    expect(boxes.raycast(at(0, 0, 41), EAST, 2000)).toBeNull();
    // From the other side the east wall is hit first.
    expect(boxes.raycast(at(1000, 0, 20), WEST, 2000)?.distance).toBeCloseTo(170, 1);
  });

  it('hits the top from above, the underside from below, and distance 0 from inside', () => {
    expect(boxes.raycast(at(building.eastM, 0, 100), DOWN, 500)?.distance).toBeCloseTo(60, 3);
    expect(boxes.raycast(at(arch.eastM, 0, 100), DOWN, 500)?.distance).toBeCloseTo(30, 3);
    expect(boxes.raycast(at(arch.eastM, 0, 20), direction(0, 90), 500)?.distance).toBeCloseTo(40, 3);
    expect(boxes.raycast(at(arch.eastM, 0, 20), DOWN, 500)).toBeNull();
    expect(boxes.raycast(at(building.eastM, 0, 10), EAST, 500)?.distance).toBe(0);
  });
});
