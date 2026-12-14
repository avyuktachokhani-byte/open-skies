import { describe, expect, it } from 'vitest';
import {
  ShapeSet,
  heightfieldSurface,
  isConvexPolygon,
  prepareShape,
  shapeChord,
  shapeProblems,
  shapeRayEntry,
  shapesHeightAt,
  shapesRaycast,
  shiftShape,
  type CollisionShape,
  type HeightfieldShape,
  type ShapeVec3,
} from '@/engine/world/landmarks/shapes';

/** Small deterministic PRNG (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dot = (a: ShapeVec3, b: ShapeVec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: ShapeVec3): ShapeVec3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const at = (o: ShapeVec3, d: ShapeVec3, t: number): ShapeVec3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

/**
 * Independent point-in-solid tests written from the shape definitions (not from the prepared
 * planes), used as the reference for the property tests.
 */
function inside(shape: CollisionShape, p: ShapeVec3): boolean {
  switch (shape.kind) {
    case 'box': {
      const axes = shape.axes ?? [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
      const r: ShapeVec3 = [p[0] - shape.centre[0], p[1] - shape.centre[1], p[2] - shape.centre[2]];
      return axes.every((axis, k) => Math.abs(dot(axis, r)) <= shape.size[k] / 2);
    }
    case 'cylinder':
      return (
        p[1] >= shape.base[1] &&
        p[1] <= shape.base[1] + shape.height &&
        Math.hypot(p[0] - shape.base[0], p[2] - shape.base[2]) <= shape.radius
      );
    case 'frustum': {
      const s = (p[1] - shape.base[1]) / shape.height;
      if (s < 0 || s > 1) {
        return false;
      }
      const r = shape.radiusBottom + (shape.radiusTop - shape.radiusBottom) * s;
      return Math.hypot(p[0] - shape.base[0], p[2] - shape.base[2]) <= r;
    }
    case 'prism': {
      if (p[1] < shape.bottom || p[1] > shape.top) {
        return false;
      }
      const scale = 1 + ((shape.topScale ?? 1) - 1) * ((p[1] - shape.bottom) / (shape.top - shape.bottom));
      const n = shape.outline.length;
      const centre = shape.taperCentre ?? [
        shape.outline.reduce((sum, q) => sum + q[0], 0) / n,
        shape.outline.reduce((sum, q) => sum + q[1], 0) / n,
      ];
      if (scale <= 1e-12) {
        return Math.hypot(p[0] - centre[0], p[2] - centre[1]) < 1e-9;
      }
      // Undo the taper, then an even-odd point-in-polygon test.
      const x = centre[0] + (p[0] - centre[0]) / scale;
      const z = centre[1] + (p[2] - centre[1]) / scale;
      let isInside = false;
      for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
        const [xi, zi] = shape.outline[i];
        const [xj, zj] = shape.outline[j];
        if (zi > z !== zj > z && x < xi + ((z - zi) / (zj - zi)) * (xj - xi)) {
          isInside = !isInside;
        }
      }
      return isInside;
    }
    case 'heightfield': {
      const top = heightfieldSurface(shape, p[0], p[2]);
      return top !== undefined && p[1] >= shape.bottom && p[1] <= top;
    }
  }
}

/**
 * Checks shapeRayEntry against `inside` on random rays: a reported entry has outside points
 * just before it (unless it is 0 and the origin is inside) and inside points just after it,
 * and no sampled point before it is inside; a miss has no inside sample at all.
 */
function checkRays(shape: CollisionShape, centre: ShapeVec3, spread: number, seed: number, rays = 400): void {
  const prepared = prepareShape(shape);
  const rnd = random(seed);
  let hits = 0;
  for (let i = 0; i < rays; i += 1) {
    const o: ShapeVec3 = [
      centre[0] + (rnd() - 0.5) * spread * 2,
      centre[1] + (rnd() - 0.5) * spread * 2,
      centre[2] + (rnd() - 0.5) * spread * 2,
    ];
    // Aim roughly at the shape so that about half the rays hit.
    const target: ShapeVec3 = [
      centre[0] + (rnd() - 0.5) * spread * 0.8,
      centre[1] + (rnd() - 0.5) * spread * 0.8,
      centre[2] + (rnd() - 0.5) * spread * 0.8,
    ];
    const d = unit([target[0] - o[0], target[1] - o[1], target[2] - o[2]]);
    const maxT = spread * 4;
    const t = shapeRayEntry(prepared, o, d, maxT);
    const steps = 2000;
    const tolerance = 1e-6 * spread;
    if (t === null) {
      for (let k = 0; k <= steps; k += 1) {
        const p = at(o, d, (maxT * k) / steps);
        expect(inside(shape, p), `miss reported but sample ${k} is inside (ray ${i})`).toBe(false);
      }
      continue;
    }
    hits += 1;
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(maxT);
    if (t > tolerance) {
      expect(inside(shape, at(o, d, t - spread * 1e-4)), `ray ${i} is inside before its entry`).toBe(false);
      for (let k = 0; k < 200; k += 1) {
        expect(inside(shape, at(o, d, (t * k) / 200 - tolerance))).toBe(false);
      }
    } else {
      expect(inside(shape, o) || inside(shape, at(o, d, spread * 1e-4))).toBe(true);
    }
    // Just after the entry the ray is inside (or grazes the surface).
    const after = [1e-5, 1e-4, 1e-3].some((f) => inside(shape, at(o, d, t + spread * f)));
    expect(after, `ray ${i} is not inside after its entry at ${t}`).toBe(true);
  }
  // The rays are aimed at the shape: a fair share must hit, or the test proves nothing.
  expect(hits).toBeGreaterThan(rays / 10);
}

/** Checks shapeChord against `inside` on random vertical lines. */
function checkChords(shape: CollisionShape, centre: ShapeVec3, spread: number, seed: number): void {
  const prepared = prepareShape(shape);
  const rnd = random(seed);
  for (let i = 0; i < 300; i += 1) {
    const x = centre[0] + (rnd() - 0.5) * spread * 2;
    const z = centre[2] + (rnd() - 0.5) * spread * 2;
    const chord = shapeChord(prepared, x, z);
    const samples = 400;
    const y0 = centre[1] - spread * 2;
    const y1 = centre[1] + spread * 2;
    for (let k = 0; k <= samples; k += 1) {
      const y = y0 + ((y1 - y0) * k) / samples;
      const expected = inside(shape, [x, y, z]);
      const inChord = chord !== null && y >= chord[0] - 1e-7 * spread && y <= chord[1] + 1e-7 * spread;
      if (expected !== inChord) {
        // Allow disagreement only within a hair of the chord's ends (sampling at the surface).
        const nearEnd = chord !== null && Math.min(Math.abs(y - chord[0]), Math.abs(y - chord[1])) < 1e-6 * spread;
        expect(nearEnd, `chord at (${x}, ${z}) disagrees at y=${y}: inside=${expected}, chord=${JSON.stringify(chord)}`).toBe(true);
      }
    }
  }
}

const ROTATED_AXES = (() => {
  // Yaw 30 degrees, then tilt 20 degrees about the box's own x axis.
  const yaw = (30 * Math.PI) / 180;
  const tilt = (20 * Math.PI) / 180;
  const x: ShapeVec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const z0: ShapeVec3 = [Math.sin(yaw), 0, Math.cos(yaw)];
  const y: ShapeVec3 = [z0[0] * -Math.sin(tilt), Math.cos(tilt), z0[2] * -Math.sin(tilt)];
  const z: ShapeVec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [x, y, z] as const;
})();

const FIELD: HeightfieldShape = {
  kind: 'heightfield',
  origin: [-20, -15],
  cellSize: 10,
  columns: 5,
  rows: 4,
  heights: [5, 9, 14, 8, 3, 7, 22, 30, 12, 4, 6, 18, 25, 10, 2, 3, 4, 8, 6, 1],
  bottom: 0,
};

const SHAPES: [string, CollisionShape, ShapeVec3, number][] = [
  ['axis-aligned box', { kind: 'box', centre: [3, 10, -2], size: [8, 4, 12] }, [3, 10, -2], 10],
  ['rotated, tilted box', { kind: 'box', centre: [0, 50, 0], size: [3, 40, 6], axes: ROTATED_AXES }, [0, 50, 0], 30],
  ['cylinder', { kind: 'cylinder', base: [5, 0, 5], radius: 4, height: 30 }, [5, 15, 5], 20],
  ['cone', { kind: 'frustum', base: [0, 10, 0], height: 40, radiusBottom: 12, radiusTop: 0 }, [0, 30, 0], 25],
  ['widening frustum', { kind: 'frustum', base: [0, 0, 0], height: 10, radiusBottom: 2, radiusTop: 6 }, [0, 5, 0], 8],
  [
    'square pyramid',
    {
      kind: 'prism',
      outline: [
        [-50, -50],
        [50, -50],
        [50, 50],
        [-50, 50],
      ],
      bottom: 0,
      top: 64,
      topScale: 0,
    },
    [0, 32, 0],
    60,
  ],
  [
    'leaning leg segment (taper centre outside)',
    {
      kind: 'prism',
      outline: [
        [40, 40],
        [62, 40],
        [62, 62],
        [40, 62],
      ],
      bottom: 0,
      top: 50,
      topScale: 0.6,
      taperCentre: [0, 0],
    },
    [40, 25, 40],
    40,
  ],
  [
    'hexagonal prism (clockwise outline)',
    {
      kind: 'prism',
      outline: [0, 1, 2, 3, 4, 5].map((i) => [10 * Math.cos((-i * Math.PI) / 3), 10 * Math.sin((-i * Math.PI) / 3)] as const),
      bottom: -5,
      top: 15,
    },
    [0, 5, 0],
    15,
  ],
  ['heightfield', FIELD, [0, 15, 0], 25],
];

describe('landmark collision shapes', () => {
  for (const [name, shape, centre, spread] of SHAPES) {
    it(`${name}: rays enter where the solid begins`, () => {
      checkRays(shape, centre, spread, name.length * 7919);
    });
    it(`${name}: vertical chords match the solid`, () => {
      checkChords(shape, centre, spread, name.length * 104729);
    });
  }

  it('fly under a bridge deck: no hit; at deck height: hit; heightAt ignores the deck above the aircraft', () => {
    // Deck 30 m wide (x), 600 m long (z), underside 60 m, top 70 m, on two towers.
    const bridge: CollisionShape[] = [
      { kind: 'box', centre: [0, 65, 0], size: [30, 10, 600] },
      { kind: 'box', centre: [0, 100, -200], size: [12, 200, 12] },
      { kind: 'box', centre: [0, 100, 200], size: [12, 200, 12] },
    ];
    const set = new ShapeSet(bridge);
    // Level flight across the bridge (along x) at 30 m, between the towers: clear.
    expect(set.raycast([-500, 30, 0], [1, 0, 0], 1000)).toBeNull();
    // The same at 65 m hits the deck's side 15 m from its centre line.
    const deckHit = set.raycast([-500, 65, 0], [1, 0, 0], 1000);
    expect(deckHit?.index).toBe(0);
    expect(deckHit?.distance).toBeCloseTo(485, 6);
    // Along the deck (z) at 30 m: straight into the south tower's face.
    const towerHit = set.raycast([0, 30, -1000], [0, 0, 1], 2000);
    expect(towerHit?.index).toBe(1);
    expect(towerHit?.distance).toBeCloseTo(1000 - 200 - 6, 6);
    // Under the deck the surface below the aircraft is the ground (no landmark surface)...
    expect(set.heightAt(0, 0, 40)).toBeUndefined();
    // ...and above it the deck top.
    expect(set.heightAt(0, 0, 500)).toBeCloseTo(70, 9);
    expect(set.heightAt(0, -200, 500)).toBeCloseTo(200, 9);
    // A downward ray from above lands on the deck.
    expect(set.raycast([5, 300, 50], [0, -1, 0], 1000)?.distance).toBeCloseTo(230, 9);
    // The same list through the plain functions.
    const prepared = set.shapes;
    expect(shapesHeightAt(prepared, 0, 0, 40)).toBeUndefined();
    expect(shapesRaycast(prepared, [-500, 30, 0], [1, 0, 0], 1000)).toBeNull();
  });

  it('hit a tower: a ray into a cylinder mast stops at its surface', () => {
    const set = new ShapeSet([{ kind: 'cylinder', base: [0, 0, 0], radius: 5, height: 300 }]);
    expect(set.raycast([-100, 150, 0], [1, 0, 0], 500)?.distance).toBeCloseTo(95, 9);
    expect(set.raycast([-100, 301, 0], [1, 0, 0], 500)).toBeNull();
    expect(set.raycast([-100, 150, 6], [1, 0, 0], 500)).toBeNull();
    // Starting inside: distance 0.
    expect(set.raycast([1, 10, 1], [0, 0, 1], 500)?.distance).toBe(0);
  });

  it('land on a pyramid face: the surface height follows the face slope', () => {
    // Khufu: 230.33 m base, 146.6 m original apex height.
    const half = 230.33 / 2;
    const pyramid: CollisionShape = {
      kind: 'prism',
      outline: [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ],
      bottom: 0,
      top: 146.6,
      topScale: 0,
    };
    const set = new ShapeSet([pyramid]);
    const slope = 146.6 / half;
    expect(set.heightAt(0, 0)).toBeCloseTo(146.6, 6);
    expect(set.heightAt(50, 0)).toBeCloseTo((half - 50) * slope, 6);
    expect(set.heightAt(-80, 30)).toBeCloseTo((half - 80) * slope, 6);
    expect(set.heightAt(half + 1, 0)).toBeUndefined();
    // Face angle 51.8 degrees, as built.
    expect((Math.atan(slope) * 180) / Math.PI).toBeCloseTo(51.84, 1);
    // A descending ray (3 degree glide path from the east) touches down on the east face.
    const glide = (3 * Math.PI) / 180;
    const d: ShapeVec3 = [-Math.cos(glide), -Math.sin(glide), 0];
    const o: ShapeVec3 = [1000, 100, 20];
    const hit = set.raycast(o, d, 2000);
    expect(hit).not.toBeNull();
    const p = at(o, d, hit?.distance ?? 0);
    expect(p[1]).toBeCloseTo((half - p[0]) * slope, 4);
    // A gear at that point, given the aircraft's height as the limit, stands on the face.
    expect(set.heightAt(p[0], p[2], p[1] + 2)).toBeCloseTo(p[1], 4);
  });

  it('truncated pyramid and widening frustum chords', () => {
    const truncated = prepareShape({
      kind: 'prism',
      outline: [
        [-10, -10],
        [10, -10],
        [10, 10],
        [-10, 10],
      ],
      bottom: 0,
      top: 10,
      topScale: 0.5,
    });
    expect(shapeChord(truncated, 0, 0)).toEqual([0, 10]);
    expect(shapeChord(truncated, 7.5, 0)?.[1]).toBeCloseTo(5, 9);
    const bowl = prepareShape({ kind: 'frustum', base: [0, 0, 0], height: 10, radiusBottom: 2, radiusTop: 6 });
    expect(shapeChord(bowl, 1, 0)).toEqual([0, 10]);
    expect(shapeChord(bowl, 4, 0)?.[0]).toBeCloseTo(5, 9);
    expect(shapeChord(bowl, 7, 0)).toBeNull();
  });

  it('heightfield surface interpolates on its two triangles per cell', () => {
    expect(heightfieldSurface(FIELD, -20, -15)).toBe(5);
    expect(heightfieldSurface(FIELD, 20, 15)).toBe(1);
    // Cell (0, 0): corners 5 (0,0), 9 (1,0), 7 (0,1), 22 (1,1); u >= v uses 5, 9, 22.
    expect(heightfieldSurface(FIELD, -20 + 7.5, -15 + 2.5)).toBeCloseTo(5 + 0.75 * 4 + 0.25 * 13, 9);
    expect(heightfieldSurface(FIELD, -20 + 2.5, -15 + 7.5)).toBeCloseTo(5 + 0.75 * 2 + 0.25 * 15, 9);
    expect(heightfieldSurface(FIELD, 21, 0)).toBeUndefined();
  });

  it('moves parts up and down', () => {
    const shapes: CollisionShape[] = [
      { kind: 'box', centre: [0, 5, 0], size: [2, 10, 2] },
      { kind: 'cylinder', base: [0, 0, 0], radius: 1, height: 10 },
      { kind: 'frustum', base: [0, 0, 0], height: 10, radiusBottom: 2, radiusTop: 0 },
      { kind: 'prism', outline: [[0, 0], [1, 0], [0, 1]], bottom: 0, top: 10 },
      FIELD,
    ];
    for (const shape of shapes) {
      const moved = new ShapeSet([shiftShape(shape, 7)]);
      const original = new ShapeSet([shape]);
      const x = shape.kind === 'prism' ? 0.2 : 0;
      const z = shape.kind === 'prism' ? 0.2 : 0;
      expect(moved.heightAt(x, z)).toBeCloseTo((original.heightAt(x, z) ?? NaN) + 7, 9);
    }
    expect(shiftShape(shapes[0], 0)).toBe(shapes[0]);
  });

  it('rejects malformed shapes with a reason', () => {
    expect(shapeProblems({ kind: 'box', centre: [0, 0, 0], size: [1, 0, 1] })).toHaveLength(1);
    expect(
      shapeProblems({
        kind: 'box',
        centre: [0, 0, 0],
        size: [1, 1, 1],
        axes: [
          [1, 0, 0],
          [0, 0, 1],
          [0, 1, 0],
        ],
      })[0],
    ).toMatch(/right-handed/);
    expect(
      shapeProblems({
        kind: 'prism',
        outline: [
          [0, 0],
          [10, 0],
          [5, 2],
          [10, 10],
          [0, 10],
        ],
        bottom: 0,
        top: 1,
      })[0],
    ).toMatch(/convex/);
    expect(shapeProblems({ kind: 'prism', outline: [[0, 0], [1, 0], [0, 1]], bottom: 2, top: 1 })[0]).toMatch(/top/);
    expect(shapeProblems({ ...FIELD, heights: [1, 2, 3] })[0]).toMatch(/heightfield/);
    expect(shapeProblems({ kind: 'frustum', base: [0, 0, 0], height: 1, radiusBottom: 0, radiusTop: 0 })).toHaveLength(1);
    expect(() => prepareShape({ kind: 'cylinder', base: [0, 0, 0], radius: -1, height: 2 })).toThrow(/Invalid collision shape/);
    expect(isConvexPolygon([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(true);
    expect(isConvexPolygon([[0, 0], [1, 0], [2, 0]])).toBe(false);
  });

  it('indexes many shapes: grid answers equal a brute-force search', () => {
    const rnd = random(42);
    const shapes: CollisionShape[] = [];
    for (let i = 0; i < 150; i += 1) {
      shapes.push({
        kind: 'box',
        centre: [(rnd() - 0.5) * 2000, rnd() * 100, (rnd() - 0.5) * 300],
        size: [5 + rnd() * 30, 5 + rnd() * 50, 5 + rnd() * 30],
      });
    }
    const set = new ShapeSet(shapes);
    for (let i = 0; i < 2000; i += 1) {
      const x = (rnd() - 0.5) * 2100;
      const z = (rnd() - 0.5) * 400;
      const maxY = rnd() < 0.5 ? Infinity : rnd() * 150;
      expect(set.heightAt(x, z, maxY)).toBe(shapesHeightAt(set.shapes, x, z, maxY));
    }
    expect(set.radius).toBeGreaterThan(900);
  });
});
