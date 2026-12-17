import { afterEach, describe, expect, it, vi } from 'vitest';
import { geodeticToEcef } from '@/lib/geo/ecef';
import { ellipsoidNormal } from '@/lib/geo/frames';
import { meridianRadius, primeVerticalRadius } from '@/lib/geo/wgs84';
import type { Vec3 } from '@/sim/types';
import { TerrainCollisionSource, type CollisionSource, type RaycastHit } from '@/engine/world/collision';
import { createFixtureCollisionSource, createFixtureTerrainSource, FIXTURE, fixturePoint } from '@/engine/world/fixture';
import { GroundProbe } from '@/engine/world/ground';
import { TerrainStore } from '@/engine/world/terrain/TerrainStore';

const LAT = 0.6;
const LON = 0.2;
const M_PER_LAT = meridianRadius(LAT);
const M_PER_LON = primeVerticalRadius(LAT) * Math.cos(LAT);

/** A tilted plane through (LAT, LON): height 100 m there, rising 0.1 per metre north and -0.05 per metre east. */
function slopeTerrain(known: () => boolean = () => true): CollisionSource {
  return {
    name: 'terrain',
    heightAt(lat, lon) {
      if (!known()) {
        return undefined;
      }
      return 100 + 0.1 * (lat - LAT) * M_PER_LAT - 0.05 * (lon - LON) * M_PER_LON;
    },
    raycast: () => null,
  };
}

/** A horizontal slab ("deck") covering everything, with its top at `top`. */
function deck(name: string, top: number, hitDistance: number | null = null): CollisionSource {
  return {
    name,
    heightAt: (_lat, _lon, maxHeightM = Number.POSITIVE_INFINITY) => (top <= maxHeightM ? top : undefined),
    raycast: (origin, direction, maxDistM): RaycastHit | null =>
      hitDistance !== null && hitDistance <= maxDistM
        ? {
            distance: hitDistance,
            position: [
              origin[0] + direction[0] * hitDistance,
              origin[1] + direction[1] * hitDistance,
              origin[2] + direction[2] * hitDistance,
            ],
            source: name,
          }
        : null,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GroundProbe with fake sources', () => {
  it('returns the terrain when there is nothing else', () => {
    const probe = new GroundProbe(slopeTerrain());
    expect(probe.sampleHeight(LAT, LON)).toBeCloseTo(100, 9);
    expect(probe.sourceNames).toEqual(['terrain']);
  });

  it('returns the highest surface, and the one below a deck when maxHeightM says so', () => {
    const probe = new GroundProbe(slopeTerrain());
    probe.addSource(deck('roof', 130));
    probe.addSource(deck('bridge', 160));
    expect(probe.sampleHeight(LAT, LON)).toBe(160);
    // An aircraft at 140 m is under the bridge and above the roof.
    expect(probe.sampleHeight(LAT, LON, 140)).toBe(130);
    // At 120 m it is under both: the ground.
    expect(probe.sampleHeight(LAT, LON, 120)).toBeCloseTo(100, 9);
    // Terrain is the floor of the world: it is returned even when it is above maxHeightM.
    expect(probe.sampleHeight(LAT, LON, 50)).toBeCloseTo(100, 9);
    // With no height allowed it is the terrain alone, and the other sources are not asked.
    const asked = vi.fn(() => 500);
    probe.addSource({ name: 'tower', heightAt: asked, raycast: () => null });
    expect(probe.sampleHeight(LAT, LON, Number.NEGATIVE_INFINITY)).toBeCloseTo(100, 9);
    expect(asked).not.toHaveBeenCalled();
    expect(probe.sampleHeight(LAT, LON)).toBe(500);
  });

  it('solidsNear: false only when every source rules the sphere out; a source without a broadphase is a maybe', () => {
    const probe = new GroundProbe(slopeTerrain());
    expect(probe.solidsNear([0, 0, 0], 10)).toBe(false);
    const near = vi.fn((_centre: Vec3, radiusM: number) => radiusM > 50);
    probe.addSource({ ...deck('roof', 130), mayHitSphere: near });
    expect(probe.solidsNear([0, 0, 0], 10)).toBe(false);
    expect(probe.solidsNear([0, 0, 0], 60)).toBe(true);
    probe.addSource(deck('bridge', 160));
    expect(probe.solidsNear([0, 0, 0], 10)).toBe(true);
  });

  it('is unknown wherever the terrain is unknown, even under a building', () => {
    let known = false;
    const probe = new GroundProbe(slopeTerrain(() => known));
    probe.addSource(deck('roof', 130));
    expect(probe.sampleHeight(LAT, LON)).toBeUndefined();
    expect(probe.groundPlane(LAT, LON, 5)).toBeNull();
    known = true;
    expect(probe.sampleHeight(LAT, LON)).toBe(130);
  });

  it('fits the ground plane physics needs: height and slopes to the north and east', () => {
    const probe = new GroundProbe(slopeTerrain());
    const plane = probe.groundPlane(LAT, LON, 8);
    expect(plane).not.toBeNull();
    expect(plane!.lat).toBe(LAT);
    expect(plane!.lon).toBe(LON);
    expect(plane!.height).toBeCloseTo(100, 9);
    expect(plane!.slopeNorth).toBeCloseTo(0.1, 6);
    expect(plane!.slopeEast).toBeCloseTo(-0.05, 6);
  });

  it('does not turn a roof edge into a slope', () => {
    const flat: CollisionSource = { name: 'terrain', heightAt: () => 0, raycast: () => null };
    // A 40 m tall block covering everything north of LAT.
    const block: CollisionSource = {
      name: 'block',
      heightAt: (lat, _lon, maxHeightM = Number.POSITIVE_INFINITY) => (lat > LAT && 40 <= maxHeightM ? 40 : undefined),
      raycast: () => null,
    };
    const probe = new GroundProbe(flat);
    probe.addSource(block);
    const beside = probe.groundPlane(LAT - 1 / M_PER_LAT, LON, 5);
    expect(beside).toMatchObject({ height: 0, slopeNorth: 0, slopeEast: 0 });
    const onRoof = probe.groundPlane(LAT + 1 / M_PER_LAT, LON, 5);
    expect(onRoof).toMatchObject({ height: 40, slopeNorth: 0, slopeEast: 0 });
    // Taxiing under an overhang: with maxHeightM the roof above is ignored altogether.
    expect(probe.groundPlane(LAT + 1 / M_PER_LAT, LON, 5, 10)).toMatchObject({ height: 0, slopeNorth: 0 });
  });

  it('raycast returns the nearest hit of all sources and normalises the direction', () => {
    const origin = geodeticToEcef(LAT, LON, 500, [0, 0, 0]);
    const up = ellipsoidNormal(LAT, LON, [0, 0, 0]);
    const down: Vec3 = [-up[0] * 7, -up[1] * 7, -up[2] * 7];
    const terrain: CollisionSource = { ...deck('terrain', 100, 400), name: 'terrain' };
    const probe = new GroundProbe(terrain);
    expect(probe.raycast(origin, down, 1000)).toMatchObject({ distance: 400, source: 'terrain' });
    probe.addSource(deck('far', 0, 450));
    const removeNear = probe.addSource(deck('near', 0, 250));
    const hit = probe.raycast(origin, down, 1000);
    expect(hit).toMatchObject({ distance: 250, source: 'near' });
    expect(Math.hypot(hit!.position[0] - origin[0], hit!.position[1] - origin[1], hit!.position[2] - origin[2])).toBeCloseTo(250, 6);
    expect(probe.raycast(origin, down, 200)).toBeNull();
    expect(probe.raycast(origin, [0, 0, 0], 1000)).toBeNull();
    removeNear();
    expect(probe.raycast(origin, down, 1000)).toMatchObject({ distance: 400, source: 'terrain' });
    expect(probe.sourceNames).toEqual(['terrain', 'far']);
  });

  it('removes a source that throws, logs it once, and keeps answering', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const probe = new GroundProbe(slopeTerrain());
    probe.addSource({
      name: 'broken',
      heightAt: () => {
        throw new Error('boom');
      },
      raycast: () => {
        throw new Error('boom');
      },
    });
    probe.addSource(deck('roof', 130));
    expect(probe.sampleHeight(LAT, LON)).toBe(130);
    expect(probe.sampleHeight(LAT, LON)).toBe(130);
    expect(probe.sourceNames).toEqual(['terrain', 'roof']);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('ensureLoaded waits for every source and reports failure without throwing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const asked: string[] = [];
    const loader = (name: string, result: boolean | Error): CollisionSource => ({
      ...deck(name, 0),
      ensureLoaded: async () => {
        asked.push(name);
        if (result instanceof Error) {
          throw result;
        }
        return result;
      },
    });
    const probe = new GroundProbe(loader('terrain', true));
    probe.addSource(deck('static', 0));
    const removeBuildings = probe.addSource(loader('buildings', true));
    expect(await probe.ensureLoaded(LAT, LON, 3000)).toBe(true);
    expect(asked).toEqual(['terrain', 'buildings']);
    probe.addSource(loader('landmarks', false));
    expect(await probe.ensureLoaded(LAT, LON, 3000)).toBe(false);
    removeBuildings();
    probe.addSource(loader('flaky', new Error('offline')));
    expect(await probe.ensureLoaded(LAT, LON, 3000)).toBe(false);
  });
});

describe('GroundProbe over the fixture world', () => {
  async function fixtureProbe(): Promise<GroundProbe> {
    const store = new TerrainStore({ source: createFixtureTerrainSource() });
    const probe = new GroundProbe(new TerrainCollisionSource(() => store));
    probe.addSource(createFixtureCollisionSource());
    const origin = fixturePoint(0, 0);
    expect(await probe.ensureLoaded(origin.latRad, origin.lonRad, 6000)).toBe(true);
    return probe;
  }

  it('answers heights for the runway, hill, building roof and arch', async () => {
    const probe = await fixtureProbe();
    const height = (east: number, north: number, max?: number) => {
      const point = fixturePoint(east, north);
      return probe.sampleHeight(point.latRad, point.lonRad, max);
    };
    expect(height(0, 0)).toBeCloseTo(0, 6);
    expect(height(-1000, 10)).toBeCloseTo(0, 6);
    expect(height(FIXTURE.hill.eastM, FIXTURE.hill.northM)).toBeCloseTo(300, 0);
    expect(height(800, 0)).toBe(40);
    expect(height(-2000, 0)).toBe(70);
    expect(height(-2000, 0, 35)).toBeCloseTo(0, 6);
    expect(height(-2000, 65, 35)).toBeCloseTo(0, 6);
    expect(height(-2000, 65, 62)).toBe(60);
  });

  it('gives the hillside as a sloped plane', async () => {
    const probe = await fixtureProbe();
    const { hill } = FIXTURE;
    // Half-way down the east side the bump falls at 300 * pi / (2 * 600) = 0.785 per metre.
    const point = fixturePoint(hill.eastM + hill.radiusM / 2, hill.northM);
    const plane = probe.groundPlane(point.latRad, point.lonRad, 10);
    expect(plane!.height).toBeCloseTo(150, 0);
    expect(plane!.slopeEast).toBeCloseTo(-0.785, 1);
    expect(plane!.slopeNorth).toBeCloseTo(0, 1);
  });

  it('solidsNear finds the fixture building and nothing in open country', async () => {
    const probe = await fixtureProbe();
    const at = (east: number, north: number, heightM: number) => {
      const point = fixturePoint(east, north);
      return geodeticToEcef(point.latRad, point.lonRad, heightM, [0, 0, 0]);
    };
    // The fixture building, 40 m tall, stands at 800 m east; open country 3 km south of the arch.
    expect(probe.solidsNear(at(800, 0, 50), 30)).toBe(true);
    expect(probe.solidsNear(at(800, 0, 400), 30)).toBe(false);
    expect(probe.solidsNear(at(-2000, -3000, 100), 30)).toBe(false);
  });

  it('raycasts name what was hit', async () => {
    const probe = await fixtureProbe();
    const from = (east: number, north: number, heightM: number) => {
      const point = fixturePoint(east, north);
      return geodeticToEcef(point.latRad, point.lonRad, heightM, [0, 0, 0]);
    };
    const origin = fixturePoint(0, 0);
    const up = ellipsoidNormal(origin.latRad, origin.lonRad, [0, 0, 0]);
    const down: Vec3 = [-up[0], -up[1], -up[2]];
    expect(probe.raycast(from(800, 0, 200), down, 1000)).toMatchObject({ source: 'fixture' });
    expect(probe.raycast(from(800, 0, 200), down, 1000)!.distance).toBeCloseTo(160, 2);
    expect(probe.raycast(from(300, 0, 200), down, 1000)).toMatchObject({ source: 'terrain' });
    expect(probe.raycast(from(300, 0, 200), down, 1000)!.distance).toBeCloseTo(200, 1);
  });
});
