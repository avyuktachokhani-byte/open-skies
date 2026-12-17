import { describe, expect, it, vi } from 'vitest';
import { buildTile, type TileCollisionData } from '@/engine/world/buildings/build';
import { BuildingsCollisionSource, TileCollision } from '@/engine/world/buildings/collisionIndex';
import { decodeBuildingTile } from '@/engine/world/buildings/mvt';
import { buildingTileKey, tileFrame } from '@/engine/world/buildings/tiles';
import { ecefToGeodetic } from '@/lib/geo/ecef';
import type { Vec3 } from '@/sim/types';
import {
  FIXTURE_TILE,
  TILE,
  building,
  decoded,
  directionBetween,
  down,
  ecef,
  fixtureBytes,
  frameOf,
  rect,
  unitToLatLon,
} from './helpers';

const GROUND = 12;

/** A tile with: a plain block, a raised part, a courtyard building and a tower on a podium. */
function source() {
  const result = buildTile({
    ...TILE,
    decoded: decoded([
      building([rect(2000, 2000, 2100, 2100)], 30), // roof 42
      building([rect(2300, 2000, 2400, 2100)], 20, 10), // 22 .. 32, open below
      building([rect(1500, 1500, 1700, 1700), rect(1550, 1550, 1650, 1650, true)], 20), // roof 32
      building([rect(2600, 2600, 2800, 2800)], 10), // podium, roof 22
      building([rect(2650, 2650, 2700, 2700)], 100), // tower, roof 112
    ]),
    ground: { kind: 'constant', heightM: GROUND },
    exclusions: [],
  });
  const tiles = new Map<number, TileCollision>([[buildingTileKey(TILE.z, TILE.x, TILE.y), new TileCollision(frameOf(), result.collision)]]);
  return new BuildingsCollisionSource(tiles);
}

function at(u: number, v: number) {
  return unitToLatLon(u, v);
}

function heightOf(point: Vec3): number {
  return ecefToGeodetic(point[0], point[1], point[2], { lat: 0, lon: 0, height: 0 }).height;
}

describe('BuildingsCollisionSource.heightAt', () => {
  const buildings = source();

  it('gives the roof inside a footprint and nothing outside', () => {
    const inside = at(2050, 2050);
    expect(buildings.heightAt(inside.latRad, inside.lonRad)).toBeCloseTo(GROUND + 30, 4);
    const outside = at(1900, 1900);
    expect(buildings.heightAt(outside.latRad, outside.lonRad)).toBeUndefined();
  });

  it('has no roof over a courtyard', () => {
    const courtyard = at(1600, 1600);
    expect(buildings.heightAt(courtyard.latRad, courtyard.lonRad)).toBeUndefined();
    const wing = at(1520, 1600);
    expect(buildings.heightAt(wing.latRad, wing.lonRad)).toBeCloseTo(GROUND + 20, 4);
  });

  it('only counts surfaces at or below maxHeightM (under a raised part, under a tower top)', () => {
    const underArch = at(2350, 2050);
    expect(buildings.heightAt(underArch.latRad, underArch.lonRad, GROUND + 5)).toBeUndefined();
    expect(buildings.heightAt(underArch.latRad, underArch.lonRad, 100)).toBeCloseTo(GROUND + 20, 4);
    const tower = at(2675, 2675);
    expect(buildings.heightAt(tower.latRad, tower.lonRad)).toBeCloseTo(GROUND + 100, 4);
    expect(buildings.heightAt(tower.latRad, tower.lonRad, 50)).toBeCloseTo(GROUND + 10, 4);
    expect(buildings.heightAt(tower.latRad, tower.lonRad, GROUND + 5)).toBeUndefined();
  });

  it('knows nothing where no tile is loaded, or for bad input', () => {
    const elsewhere = unitToLatLon(2048, 2048, { z: 14, x: TILE.x + 3, y: TILE.y });
    expect(buildings.heightAt(elsewhere.latRad, elsewhere.lonRad)).toBeUndefined();
    expect(buildings.heightAt(Number.NaN, 0)).toBeUndefined();
  });
});

describe('BuildingsCollisionSource.raycast', () => {
  const buildings = source();

  it('hits a roof from the sky', () => {
    const p = at(2050, 2050);
    const hit = buildings.raycast(ecef(p.latRad, p.lonRad, 500), down(p.latRad, p.lonRad), 1000);
    expect(hit).not.toBeNull();
    expect(hit?.source).toBe('buildings');
    expect(hit?.distance).toBeCloseTo(500 - (GROUND + 30), 1);
    expect(heightOf(hit?.position ?? [0, 0, 0])).toBeCloseTo(GROUND + 30, 1);
  });

  it('falls through a courtyard and misses empty ground', () => {
    const courtyard = at(1600, 1600);
    expect(buildings.raycast(ecef(courtyard.latRad, courtyard.lonRad, 500), down(courtyard.latRad, courtyard.lonRad), 1000)).toBeNull();
    const street = at(2200, 2050);
    expect(buildings.raycast(ecef(street.latRad, street.lonRad, 500), down(street.latRad, street.lonRad), 1000)).toBeNull();
  });

  it('hits a wall side-on', () => {
    const from = { ...at(1800, 2050), heightM: 20 };
    const wall = { ...at(2000, 2050), heightM: 20 };
    const { dir, distance } = directionBetween(from, wall);
    const hit = buildings.raycast(ecef(from.latRad, from.lonRad, from.heightM), dir, 1000);
    expect(hit?.distance).toBeCloseTo(distance, 1);
    // A shorter ray stops before the wall.
    expect(buildings.raycast(ecef(from.latRad, from.lonRad, from.heightM), dir, distance - 1)).toBeNull();
  });

  it('passes under a raised part and hits its wall or underside at its own height', () => {
    const below = { ...at(2350, 2200), heightM: GROUND + 5 };
    const beyond = { ...at(2350, 1900), heightM: GROUND + 5 };
    const low = directionBetween(below, beyond);
    expect(buildings.raycast(ecef(below.latRad, below.lonRad, below.heightM), low.dir, 200)).toBeNull();

    const level = { ...at(2350, 2200), heightM: GROUND + 15 };
    const wall = { ...at(2350, 2100), heightM: GROUND + 15 };
    const side = directionBetween(level, wall);
    expect(buildings.raycast(ecef(level.latRad, level.lonRad, level.heightM), side.dir, 200)?.distance).toBeCloseTo(side.distance, 1);

    const under = at(2350, 2050);
    const up = down(under.latRad, under.lonRad).map((c) => -c) as Vec3;
    const hit = buildings.raycast(ecef(under.latRad, under.lonRad, GROUND + 5), up, 100);
    expect(hit?.distance).toBeCloseTo(5, 1);
  });

  it('hits at distance 0 when the ray starts inside a building', () => {
    const p = at(2050, 2050);
    expect(buildings.raycast(ecef(p.latRad, p.lonRad, GROUND + 10), down(p.latRad, p.lonRad), 100)?.distance).toBe(0);
  });

  it('misses when pointed away from every building', () => {
    const p = at(2050, 2050);
    const up = down(p.latRad, p.lonRad).map((c) => -c) as Vec3;
    expect(buildings.raycast(ecef(p.latRad, p.lonRad, 200), up, 10_000)).toBeNull();
  });
});

describe('BuildingsCollisionSource.ensureLoaded', () => {
  it('asks the layer to load the area', async () => {
    const load = vi.fn(() => Promise.resolve(true));
    const buildings = new BuildingsCollisionSource(new Map(), load);
    await expect(buildings.ensureLoaded(0.7, -1.2, 500)).resolves.toBe(true);
    expect(load).toHaveBeenCalledWith(0.7, -1.2, 500);
  });
});

/** Seeded random numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same prisms with every prism in one grid cell: queries without the grid walk. */
function withoutGrid(data: TileCollisionData): TileCollisionData {
  const items = Uint32Array.from({ length: data.prismCount }, (_, i) => i);
  return {
    ...data,
    grid: { minX: data.grid.minX, minY: data.grid.minY, cellSize: 1e7, cols: 1, rows: 1, cellStart: Uint32Array.from([0, data.prismCount]), items },
  };
}

describe('TileCollision grid on the real fixture tile', () => {
  const result = buildTile({
    ...FIXTURE_TILE,
    decoded: decodeBuildingTile(fixtureBytes()),
    ground: { kind: 'constant', heightM: 10 },
    exclusions: [],
  });
  const frame = tileFrame(FIXTURE_TILE.z, FIXTURE_TILE.x, FIXTURE_TILE.y);
  const indexed = new TileCollision(frame, result.collision);
  const plain = new TileCollision(frame, withoutGrid(result.collision));
  const { minX, minY, cols, rows, cellSize } = result.collision.grid;

  it('finds the same first hit as testing every prism, for random rays', () => {
    const next = random(7);
    let hits = 0;
    for (let i = 0; i < 2000; i += 1) {
      const ox = minX + next() * cols * cellSize;
      const oy = minY + next() * rows * cellSize;
      const oz = next() * 120;
      const theta = next() * 2 * Math.PI;
      const pitch = (next() - 0.7) * Math.PI;
      const dx = Math.cos(theta) * Math.cos(pitch);
      const dy = Math.sin(theta) * Math.cos(pitch);
      const dz = Math.sin(pitch);
      const a = indexed.raycastLocal(ox, oy, oz, dx, dy, dz, 3000);
      const b = plain.raycastLocal(ox, oy, oz, dx, dy, dz, 3000);
      if (b === null) {
        expect(a).toBeNull();
      } else {
        hits += 1;
        expect(a).toBeCloseTo(b, 6);
      }
    }
    expect(hits).toBeGreaterThan(100);
  });

  it('finds the same roof as testing every prism, for random points', () => {
    const next = random(11);
    let roofs = 0;
    for (let i = 0; i < 5000; i += 1) {
      const x = minX + next() * cols * cellSize;
      const y = minY + next() * rows * cellSize;
      const a = indexed.heightAtLocal(x, y, Infinity);
      expect(a).toBe(plain.heightAtLocal(x, y, Infinity));
      if (a !== undefined) {
        roofs += 1;
      }
    }
    expect(roofs).toBeGreaterThan(50);
  });

  it('broadphase: never rules out a sphere that a segment inside it can hit, and does rule out empty ones', () => {
    const next = random(13);
    let empty = 0;
    let occupied = 0;
    for (let i = 0; i < 3000; i += 1) {
      const cx = minX - 50 + next() * (cols * cellSize + 100);
      const cy = minY - 50 + next() * (rows * cellSize + 100);
      const cz = next() * 140;
      const r = 1 + next() * 40;
      const maybe = indexed.mayHitSphereLocal(cx, cy, cz, r);
      if (maybe) occupied += 1;
      else empty += 1;
      // Chords of the sphere: from one random point inside it to another.
      for (let k = 0; k < 6; k += 1) {
        const point = () => {
          const t = 2 * Math.PI * next();
          const z = 2 * next() - 1;
          const d = r * Math.cbrt(next());
          const h = Math.sqrt(1 - z * z);
          return [cx + d * h * Math.cos(t), cy + d * h * Math.sin(t), cz + d * z];
        };
        const [ax, ay, az] = point();
        const [bx, by, bz] = point();
        const length = Math.hypot(bx - ax, by - ay, bz - az);
        if (length < 1e-6) continue;
        const hit = plain.raycastLocal(ax, ay, az, (bx - ax) / length, (by - ay) / length, (bz - az) / length, length);
        if (hit !== null) expect(maybe).toBe(true);
      }
    }
    expect(empty).toBeGreaterThan(100);
    expect(occupied).toBeGreaterThan(100);
  });
});
