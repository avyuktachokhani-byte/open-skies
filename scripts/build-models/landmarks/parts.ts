/**
 * Building blocks shared by landmark models: beams and lattice panels for steel structures,
 * stepped pyramids, the matching collision shapes, and the geometry of collision shapes for
 * the preview renderer. Everything is in the model frame (see types.ts); solids face outward.
 */
import { box, extrude, perpendicularFrame, tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { add, cross, lerp, normalize, scale, sub, type V3 } from '../lib/vec';
import {
  heightfieldSurface,
  type BoxShape,
  type CollisionShape,
  type PrismShape,
} from '../../../src/engine/world/landmarks/shapes';

/**
 * Cross-section axes of a member along `axis`: `u` horizontal across the member (unless the
 * member is vertical), `v = u x along`, so (u, along, v) is a right-handed frame.
 */
function memberFrame(axis: V3, up: V3): { along: V3; u: V3; v: V3 } {
  const along = normalize(axis);
  const c = cross(along, up);
  const u = Math.hypot(...c) < 1e-6 ? perpendicularFrame(along).u : normalize(c);
  return { along, u, v: cross(u, along) };
}

/**
 * A straight member of rectangular section from a to b: `width` along u (horizontal across the
 * member when it is not vertical), `depth` along v (in the vertical plane through the member).
 * @param caps close the ends (leave them open where the ends disappear into other members).
 */
export function beam(a: V3, b: V3, width: number, depth: number, caps = true, up: V3 = [0, 1, 0]): Soup {
  const { u, v } = memberFrame(sub(b, a), up);
  const hu = scale(u, width / 2);
  const hv = scale(v, depth / 2);
  // Counter-clockwise seen from the +along end (u x v = -along, so (u, v) is walked clockwise).
  const ring = (p: V3): V3[] => [add(p, add(hu, hv)), add(p, sub(hu, hv)), sub(p, add(hu, hv)), add(p, sub(hv, hu))];
  const r0 = ring(a);
  const r1 = ring(b);
  const s = new Soup();
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s.quad(r0[i], r0[j], r1[j], r1[i]);
  }
  if (caps) {
    s.quad(r0[3], r0[2], r0[1], r0[0]);
    s.quad(r1[0], r1[1], r1[2], r1[3]);
  }
  return s;
}

/**
 * The collision box of `beam(a, b, width, depth, _, up)`.
 * @param extend metres added beyond each end. Chains of sloping boxes need it: where two
 *        meet, their end faces are not vertical and leave a thin wedge open above the joint.
 */
export function beamShape(a: V3, b: V3, width: number, depth: number, up: V3 = [0, 1, 0], part?: string, extend = 0): BoxShape {
  const axis = sub(b, a);
  const { along, u, v } = memberFrame(axis, up);
  const shape: BoxShape = {
    kind: 'box',
    centre: lerp(a, b, 0.5),
    size: [width, Math.hypot(...axis) + 2 * extend, depth],
    axes: [u, along, v],
  };
  return part === undefined ? shape : { ...shape, part };
}

/** Axis-aligned collision box between two corners. */
export function boxShape(min: V3, max: V3, part?: string): BoxShape {
  const shape: BoxShape = {
    kind: 'box',
    centre: lerp(min, max, 0.5),
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  };
  return part === undefined ? shape : { ...shape, part };
}

/**
 * X-bracing on a planar quadrilateral given as [bottom-left, bottom-right, top-right, top-left],
 * split into `bays` bays from bottom to top and `across` columns: two crossing diagonals per
 * cell and a horizontal between bays. The quadrilateral's own edges are not included.
 */
export function latticePanel(corners: readonly [V3, V3, V3, V3], bays: number, memberSize: number, across = 1): Soup {
  const [bl, br, tr, tl] = corners;
  const s = new Soup();
  for (let i = 0; i < bays; i++) {
    const l0 = lerp(bl, tl, i / bays);
    const l1 = lerp(bl, tl, (i + 1) / bays);
    const r0 = lerp(br, tr, i / bays);
    const r1 = lerp(br, tr, (i + 1) / bays);
    for (let k = 0; k < across; k++) {
      const a0 = lerp(l0, r0, k / across);
      const b0 = lerp(l0, r0, (k + 1) / across);
      const a1 = lerp(l1, r1, k / across);
      const b1 = lerp(l1, r1, (k + 1) / across);
      s.append(beam(a0, b1, memberSize, memberSize, false));
      s.append(beam(b0, a1, memberSize, memberSize, false));
    }
    if (i < bays - 1) s.append(beam(l1, r1, memberSize, memberSize, false));
  }
  return s;
}

/**
 * The stepped core of a pyramid: `steps` courses from y0 to y0 + height, each course a box
 * whose top edge lies on the face line of a pyramid with base `sizeX` x `sizeZ` and apex at
 * y0 + apexHeight. The first course reaches `footing` metres below y0 (into the ground); the
 * hidden bottoms of the upper courses are left out.
 */
export function steppedPyramid(
  centre: readonly [number, number],
  sizeX: number,
  sizeZ: number,
  y0: number,
  height: number,
  steps: number,
  apexHeight: number,
  footing = 0.5,
): Soup {
  const [cx, cz] = centre;
  const s = new Soup();
  for (let i = 0; i < steps; i++) {
    const h1 = (height * (i + 1)) / steps;
    const k = Math.max(0, 1 - h1 / apexHeight);
    const hx = (sizeX / 2) * k;
    const hz = (sizeZ / 2) * k;
    const below = i === 0 ? y0 - footing : y0 + (height * i) / steps;
    const course = box([cx - hx, below, cz - hz], [cx + hx, y0 + h1, cz + hz]);
    if (i === 0) {
      s.append(course);
      continue;
    }
    const d = course.data;
    for (let t = 0; t < d.length; t += 9) {
      if (d[t + 1] === below && d[t + 4] === below && d[t + 7] === below) continue;
      s.tri([d[t], d[t + 1], d[t + 2]], [d[t + 3], d[t + 4], d[t + 5]], [d[t + 6], d[t + 7], d[t + 8]]);
    }
  }
  return s;
}

/**
 * Collision prism of a (truncated) pyramid on an axis-aligned rectangular base centred on
 * `centre`; `topScale` is the size of the top relative to the base (0: pointed).
 */
export function pyramidShape(
  centre: readonly [number, number],
  sizeX: number,
  sizeZ: number,
  y0: number,
  height: number,
  topScale: number,
  part?: string,
): PrismShape {
  const [cx, cz] = centre;
  const hx = sizeX / 2;
  const hz = sizeZ / 2;
  const shape: PrismShape = {
    kind: 'prism',
    outline: [
      [cx - hx, cz - hz],
      [cx + hx, cz - hz],
      [cx + hx, cz + hz],
      [cx - hx, cz + hz],
    ],
    bottom: y0,
    top: y0 + height,
    topScale,
    taperCentre: [cx, cz],
  };
  return part === undefined ? shape : { ...shape, part };
}

/** Geometry of a collision shape (for looking at collision in the preview renderer). */
export function shapeSoup(shape: CollisionShape, segments = 24): Soup {
  switch (shape.kind) {
    case 'box': {
      const [sx, sy, sz] = shape.size;
      const [ax, ay, az] = shape.axes ?? [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
      const c = shape.centre;
      return box([-sx / 2, -sy / 2, -sz / 2], [sx / 2, sy / 2, sz / 2]).map(([x, y, z]) => [
        c[0] + ax[0] * x + ay[0] * y + az[0] * z,
        c[1] + ax[1] * x + ay[1] * y + az[1] * z,
        c[2] + ax[2] * x + ay[2] * y + az[2] * z,
      ]);
    }
    case 'cylinder': {
      const b: V3 = [shape.base[0], shape.base[1], shape.base[2]];
      return tube(b, add(b, [0, shape.height, 0]), shape.radius, shape.radius, { segments });
    }
    case 'frustum': {
      const b: V3 = [shape.base[0], shape.base[1], shape.base[2]];
      return tube(b, add(b, [0, shape.height, 0]), shape.radiusBottom, shape.radiusTop, { segments });
    }
    case 'prism':
      return extrude(shape.outline, shape.bottom, shape.top, [], shape.topScale ?? 1, shape.taperCentre);
    case 'heightfield': {
      const s = new Soup();
      const { origin, cellSize, columns, rows, bottom } = shape;
      const p = (c: number, r: number, top: boolean): V3 => {
        const x = origin[0] + c * cellSize;
        const z = origin[1] + r * cellSize;
        return [x, top ? (heightfieldSurface(shape, x, z) ?? bottom) : bottom, z];
      };
      for (let r = 0; r + 1 < rows; r++) {
        for (let c = 0; c + 1 < columns; c++) {
          s.tri(p(c, r, true), p(c + 1, r + 1, true), p(c + 1, r, true));
          s.tri(p(c, r, true), p(c, r + 1, true), p(c + 1, r + 1, true));
          s.tri(p(c, r, false), p(c + 1, r, false), p(c + 1, r + 1, false));
          s.tri(p(c, r, false), p(c + 1, r + 1, false), p(c, r + 1, false));
        }
      }
      const ring: [number, number][] = [];
      for (let c = 0; c + 1 < columns; c++) ring.push([c, 0]);
      for (let r = 0; r + 1 < rows; r++) ring.push([columns - 1, r]);
      for (let c = columns - 1; c > 0; c--) ring.push([c, rows - 1]);
      for (let r = rows - 1; r > 0; r--) ring.push([0, r]);
      for (let i = 0; i < ring.length; i++) {
        const [c0, r0] = ring[i];
        const [c1, r1] = ring[(i + 1) % ring.length];
        s.quad(p(c0, r0, false), p(c1, r1, false), p(c1, r1, true), p(c0, r0, true));
      }
      return s.orientOutward();
    }
  }
}
