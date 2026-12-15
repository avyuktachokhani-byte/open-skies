/**
 * The Las Vegas Strip's landmark structures, which the OpenStreetMap extrusions cannot show:
 * the Eiffel Tower of Paris Las Vegas (half scale, 164.6 m), the Strat (the Stratosphere
 * Tower, 350.2 m: three concrete legs to 80 m, the 12-storey pod from 236 m, the 45 m needle
 * of the Big Shot ride), the Luxor pyramid (30 storeys, 109 m, black glass) with its Sphinx
 * (32 m high, 24 m wide, 80 m long) and the High Roller observation wheel (167.6 m tall,
 * 158.5 m across, 28 cabins of 6.7 m). The hotels and casinos between them are the
 * OpenStreetMap buildings.
 *
 * Model frame: heading 0 (+Z north, +X west), origin on the ground at the list coordinate on
 * the Strip; the Paris Eiffel Tower stands 255 m south-south-east of it and is set on the ground
 * measured around it. The Strat (3.9 km north-north-east of the origin), the Luxor (2.2 km
 * south) and the High Roller (0.5 km north-east) are parts, each set on the ground measured
 * under it; their baseY takes off the drop of the Earth's surface below the model's tangent
 * plane (d^2 / 2R: 1.22 m at the Strat).
 */
import { Model } from '../../lib/model';
import { box, cylinder, ellipsoid, extrude, loft, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beam, beamShape, boxShape, latticePanel, pyramidShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkPart, PublishedDimension } from '../types';

const PALETTE = {
  /** Paris: the bronze-brown paint of the original. */
  eiffel: { color: '#7c5f4b', metallic: 0.35, roughness: 0.6 },
  /** The Strat's white concrete and the pod. */
  concrete: { color: '#e4e2dc', metallic: 0, roughness: 0.75 },
  podGlass: { color: '#2c3a46', metallic: 0.6, roughness: 0.2 },
  steel: { color: '#b9bcc0', metallic: 0.6, roughness: 0.45 },
  red: { color: '#c8322b', metallic: 0.2, roughness: 0.5 },
  /** Luxor: black glass, the lit edges, the sandstone Sphinx. */
  luxorGlass: { color: '#16181d', metallic: 0.7, roughness: 0.18 },
  luxorEdge: { color: '#5c5f66', metallic: 0.5, roughness: 0.4 },
  sandstone: { color: '#c9a878', metallic: 0, roughness: 0.85 },
  /** High Roller: white steel, blue-tinted glass cabins. */
  white: { color: '#eef0f2', metallic: 0.3, roughness: 0.45 },
  cabin: { color: '#9cc7dc', metallic: 0.3, roughness: 0.15, opacity: 0.8 },
};
type Material = keyof typeof PALETTE;
type Parts = Partial<Record<Material, Soup>>;

const WIKI_PARIS = 'https://en.wikipedia.org/wiki/Paris_Las_Vegas';
const WIKI_STRAT = 'https://en.wikipedia.org/wiki/The_Strat';
const WIKI_LUXOR = 'https://en.wikipedia.org/wiki/Luxor_Las_Vegas';
const WIKI_ROLLER = 'https://en.wikipedia.org/wiki/High_Roller_(Ferris_wheel)';
const OSM = 'https://www.openstreetmap.org/#map=14/36.1215/-115.1660';

const EARTH_R = 6_371_000;
/** Height of the tangent plane above the Earth's surface at a model point (metres). */
function drop(c: readonly [number, number]): number {
  return (c[0] * c[0] + c[1] * c[1]) / (2 * EARTH_R);
}

/**
 * The structures are built around the Paris tower (its centre at (0, 0)) and the whole model is
 * then moved to PARIS: the Paris tower's centre in the model frame, whose origin is the list
 * coordinate on the Strip (the Paris centre from OpenStreetMap is 56.8 m east and 248.2 m south).
 */
const PARIS: [number, number] = [-56.77, -248.21];
/** A point of the Paris-centred layout in the model frame. */
function at(c: readonly [number, number]): [number, number] {
  return [c[0] + PARIS[0], c[1] + PARIS[1]];
}

/** Centres relative to the Paris tower, from OpenStreetMap (the 165 m, 350 m and 111 m extrusions; the High Roller node). */
const STRAT: [number, number] = [-1499.1, 3877.6];
const LUXOR: [number, number] = [327.3, -1885.5];
const SPHINX: [number, number] = [187.9, -1884.7];
const ROLLER: [number, number] = [-360.6, 570.1];

/** Published figures. */
const PARIS_H = 164.6;
const STRAT_H = 350.2;
const POD_BASE = 236;
const LUXOR_H = 109;
/** The Luxor's base side from its OpenStreetMap outline (182.7 x 181.8 m). */
const LUXOR_BASE = 182.3;
const SPHINX_H = 32;
const SPHINX_W = 24;
const SPHINX_L = 80;
const ROLLER_H = 167.6;
const ROLLER_D = 158.5;
const CABIN_D = 6.7;

function add(parts: Parts, material: Material, soup: Soup): void {
  (parts[material] ??= new Soup()).append(soup);
}

/** Square ring of four corners at height y, half size h, rotated `rot` radians about (cx, cz). */
function squareRing(cx: number, cz: number, y: number, h: number, rot: number): V3[] {
  const out: V3[] = [];
  for (let k = 0; k < 4; k++) {
    const a = rot + Math.PI / 4 + (k * Math.PI) / 2;
    out.push([cx + Math.cos(a) * h * Math.SQRT2, y, cz + Math.sin(a) * h * Math.SQRT2]);
  }
  return out;
}

/** A lattice column through square rings (4 corners each): corner members and X-braced faces. */
function latticeColumn(rings: readonly V3[][], member: number, brace: number, bays: number): Soup {
  const s = new Soup();
  for (let i = 0; i + 1 < rings.length; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      s.append(beam(r0[k], r1[k], member, member, false));
      s.append(latticePanel([r0[k], r0[j], r1[j], r1[k]], bays, brace));
    }
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// Paris Las Vegas: the half-scale Eiffel Tower. Its legs stand on the model's axes (north, west,
// south, east: the OpenStreetMap outline), so the faces look north-east, north-west and so on.

function paris(parts: Parts, shapes: CollisionShape[]): void {
  const rot = Math.PI / 4;
  const legs: [number, number][] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    legs.push([Math.cos(a), Math.sin(a)]);
  }
  // Each leg: centre distance from the axis and half size at the given heights (half the original's).
  const legProfile: [number, number, number][] = [
    [-3, 37.5, 6.8],
    [0, 36.2, 6.6],
    [14, 29.5, 5.4],
    [26, 23.4, 4.4],
    [36, 19.2, 3.8],
    [48, 15.2, 3.2],
    [57.8, 12.5, 2.8],
  ];
  for (const [ux, uz] of legs) {
    const rings = legProfile.map(([y, d, h]) => squareRing(ux * d, uz * d, y, h, rot));
    add(parts, 'eiffel', latticeColumn(rings, 0.9, 0.35, 3));
    shapes.push(beamShape([ux * 36.2, 0, uz * 36.2], [ux * 13, 57.8, uz * 13], 11, 11, [0, 1, 0], undefined, 1));
  }
  // The arches under the first floor, between neighbouring legs, and the first-floor frieze.
  for (let k = 0; k < 4; k++) {
    const [ax, az] = legs[k];
    const [bx, bz] = legs[(k + 1) % 4];
    const pts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const d = 30.5;
      const x = ax * d * (1 - t) + bx * d * t;
      const z = az * d * (1 - t) + bz * d * t;
      pts.push([x, 15 + 9 * Math.sin(Math.PI * t), z]);
    }
    for (let i = 0; i < 10; i++) add(parts, 'eiffel', beam(pts[i], pts[i + 1], 0.9, 1.4, false));
  }
  const floor1 = squareRing(0, 0, 0, 23, rot).map(([x, , z]): [number, number] => [x, z]);
  const hole1 = squareRing(0, 0, 0, 12, rot).map(([x, , z]): [number, number] => [x, z]);
  add(parts, 'eiffel', extrude(floor1, 26.5, 30.8, [hole1]));
  // Second floor and the single shaft above it to the top.
  const floor2 = squareRing(0, 0, 0, 13.5, rot).map(([x, , z]): [number, number] => [x, z]);
  add(parts, 'eiffel', extrude(floor2, 56.8, 59.6));
  const shaft: [number, number][] = [
    [59.6, 9.6],
    [75, 7.3],
    [95, 5.2],
    [115, 3.7],
    [136.5, 2.6],
  ];
  add(parts, 'eiffel', latticeColumn(shaft.map(([y, h]) => squareRing(0, 0, y, h, rot)), 0.7, 0.3, 4));
  // The observation deck (140 m), its lantern and the spire.
  add(parts, 'eiffel', box([-4.2, 136.5, -4.2], [4.2, 138.2, 4.2]));
  add(parts, 'eiffel', box([-3.2, 138.2, -3.2], [3.2, 143.5, 3.2]));
  add(parts, 'eiffel', box([-3.8, 143.5, -3.8], [3.8, 144.4, 3.8]));
  add(parts, 'eiffel', tube([0, 144.4, 0], [0, 152, 0], 1.8, 1.0, { segments: 8, capStart: true }));
  add(parts, 'eiffel', tube([0, 152, 0], [0, PARIS_H, 0], 0.5, 0.15, { segments: 6, capEnd: true }));
  shapes.push(boxShape([-16, 26.5, -16], [16, 30.8, 16]), boxShape([-9.6, 56.8, -9.6], [9.6, 59.6, 9.6]));
  shapes.push({ kind: 'frustum', base: [0, 59.6, 0], height: 77, radiusBottom: 9, radiusTop: 2.6 });
  shapes.push(boxShape([-4.2, 136.5, -4.2], [4.2, 144.4, 4.2]), { kind: 'cylinder', base: [0, 144.4, 0], radius: 1.8, height: PARIS_H - 144.4 });
}

// ---------------------------------------------------------------------------------------------
// The Strat: three legs into a round core, the pod, the needle.

function strat(parts: Parts, shapes: CollisionShape[]): void {
  const [cx, cz] = STRAT;
  const at = (r: number, y: number, a: number): V3 => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  add(parts, 'concrete', cylinder([cx, -6, cz], [cx, POD_BASE + 2, cz], 9, { segments: 32 }));
  shapes.push({ kind: 'cylinder', base: [cx, -6, cz], radius: 9, height: POD_BASE + 2 + 6, part: 'strat' });
  // Legs: concrete fins from the ground out to 26 m, merging into the core at 80 m.
  const reach: [number, number, number][] = [
    [-6, 27, 4.2],
    [0, 26, 4.0],
    [20, 21, 3.5],
    [40, 16.2, 3.1],
    [60, 12.4, 2.8],
    [80, 9.2, 2.6],
  ];
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 - (k * 2 * Math.PI) / 3;
    const rings = reach.map(([y, r, hw]): V3[] => {
      const across = a + Math.PI / 2;
      const p = (rr: number, s: number): V3 => [cx + Math.cos(a) * rr + Math.cos(across) * s, y, cz + Math.sin(a) * rr + Math.sin(across) * s];
      return [p(4, -hw), p(r, -hw), p(r, hw), p(4, hw)];
    });
    add(parts, 'concrete', loft(rings, { capStart: true, capEnd: true }));
    shapes.push(beamShape(at(15, -6, a), at(7, 80, a), 8.4, 18, [0, 1, 0], 'strat'));
  }
  // The pod: bands of white concrete and dark glass (bottom, top, radius bottom, radius top, material).
  const bands: [number, number, number, number, Material][] = [
    [POD_BASE, 246, 9.5, 20, 'concrete'],
    [246, 250.5, 20, 25, 'concrete'],
    [250.5, 251.5, 25.6, 25.6, 'concrete'],
    [251.5, 256.5, 25, 25.3, 'podGlass'],
    [256.5, 257.5, 25.9, 25.9, 'concrete'],
    [257.5, 262, 25.3, 25.0, 'podGlass'],
    [262, 263, 26.2, 26.2, 'concrete'],
    [263, 266, 23.5, 23.5, 'podGlass'],
    [266, 268, 24.2, 24.2, 'concrete'],
    [268, 272, 22.5, 21.5, 'concrete'],
    [272, 276, 21.2, 20.6, 'podGlass'],
    [276, 280, 20.4, 19.6, 'concrete'],
    [280, 292, 16.5, 12.5, 'concrete'],
    [292, 302, 9.5, 9.0, 'concrete'],
  ];
  for (const [y0, y1, r0, r1, m] of bands) {
    add(parts, m, tube([cx, y0, cz], [cx, y1, cz], r0, r1, { segments: 40, capStart: true, capEnd: true }));
  }
  shapes.push({ kind: 'frustum', base: [cx, POD_BASE, cz], height: 14.5, radiusBottom: 9.5, radiusTop: 25, part: 'strat' });
  shapes.push({ kind: 'cylinder', base: [cx, 250.5, cz], radius: 26, height: 17.5, part: 'strat' });
  shapes.push({ kind: 'frustum', base: [cx, 268, cz], height: 24, radiusBottom: 22.5, radiusTop: 12.5, part: 'strat' });
  shapes.push({ kind: 'cylinder', base: [cx, 292, cz], radius: 9.5, height: 10, part: 'strat' });
  // The needle: a lattice mast with the Big Shot's seat ring at its foot and a beacon on top.
  const mast: [number, number][] = [
    [302, 2.6],
    [326, 2.0],
    [348.5, 1.4],
  ];
  add(parts, 'steel', latticeColumn(mast.map(([y, h]) => squareRing(cx, cz, y, h, 0)), 0.5, 0.22, 6));
  add(parts, 'steel', box([cx - 1.6, 348.5, cz - 1.6], [cx + 1.6, 349.4, cz + 1.6]));
  add(parts, 'red', cylinder([cx, 349.4, cz], [cx, STRAT_H, cz], 0.5, { segments: 8 }));
  add(parts, 'red', tube([cx, 303, cz], [cx, 305.4, cz], 5.2, 5.2, { segments: 20, capStart: true, capEnd: true }));
  shapes.push(boxShape([cx - 2.6, 302, cz - 2.6], [cx + 2.6, STRAT_H, cz + 2.6], 'strat'));
  // The X-Scream and Insanity arms over the edge of the top deck.
  for (const [a, len] of [
    [0.4, 21],
    [2.6, 18],
  ] as const) {
    add(parts, 'red', beam(at(6, 300.5, a), at(9 + len, 297, a), 1.6, 1.2, true));
  }
}

// ---------------------------------------------------------------------------------------------
// Luxor: the black glass pyramid and the Sphinx before it, facing the Strip (east, -X).

function luxor(parts: Parts, shapes: CollisionShape[]): void {
  const [cx, cz] = LUXOR;
  const h = LUXOR_BASE / 2;
  const foot = h * (1 + 3 / LUXOR_H);
  const square: [number, number][] = [
    [cx - foot, cz - foot],
    [cx + foot, cz - foot],
    [cx + foot, cz + foot],
    [cx - foot, cz + foot],
  ];
  add(parts, 'luxorGlass', extrude(square, -3, LUXOR_H, [], 0, [cx, cz]));
  // The lit edges and the capstone.
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    add(parts, 'luxorEdge', beam([cx + sx * h, 0, cz + sz * h], [cx + sx * 1.2, LUXOR_H - 1.6, cz + sz * 1.2], 1.4, 1.4, false));
  }
  const capH = 6;
  const capHalf = h * (capH / LUXOR_H) + 0.15;
  add(
    parts,
    'luxorEdge',
    extrude(
      [
        [cx - capHalf, cz - capHalf],
        [cx + capHalf, cz - capHalf],
        [cx + capHalf, cz + capHalf],
        [cx - capHalf, cz + capHalf],
      ],
      LUXOR_H - capH,
      LUXOR_H,
      [],
      0,
      [cx, cz],
    ),
  );
  shapes.push(pyramidShape([cx, cz], 2 * foot, 2 * foot, -3, LUXOR_H + 3, 0, 'luxor'));
}

function sphinx(parts: Parts, shapes: CollisionShape[]): void {
  // Local frame: s along the body toward the face (-X, east), y up, w across.
  const [cx, cz] = SPHINX;
  const p = (s: number, y: number, w: number): V3 => [cx - s, y, cz + w];
  const half = SPHINX_L / 2;
  const sand = new Soup();
  // Plinth.
  sand.append(box([cx - half, -2, cz - SPHINX_W / 2], [cx + half, 2.5, cz + SPHINX_W / 2]));
  // The lying body: from the haunches to the chest.
  sand.append(ellipsoid([cx + 8, 8.5, cz], [24, 7.5, 9], 16, 8));
  // Front legs and paws, forward along the plinth.
  for (const w of [-6.2, 6.2]) {
    sand.append(boxFrom(p(0, 2.5, w - 2.4), p(half - 0.5, 6.2, w + 2.4)));
  }
  // Chest and neck, then the head with the nemes headdress flaring to the shoulders.
  const ring = (s: number, y: number, hw: number, hd: number): V3[] => [p(s - hd, y, -hw), p(s + hd, y, -hw), p(s + hd, y, hw), p(s - hd, y, hw)];
  sand.append(
    loft(
      [
        ring(14, 4, 8.5, 7),
        ring(15, 14, 9.5, 6.5),
        ring(16, 19, 11, 5.5),
        ring(17, 22, 6.5, 5),
        ring(17.5, 29, 6.2, 4.8),
        ring(17, SPHINX_H, 5.6, 4.2),
      ],
      { capStart: true, capEnd: true },
    ),
  );
  // The face, a little forward of the headdress.
  sand.append(boxFrom(p(21.6, 21.5, -3.2), p(22.6, 28, 3.2)));
  add(parts, 'sandstone', sand);
  shapes.push(boxShape([cx - half, -2, cz - SPHINX_W / 2], [cx + half, 15, cz + SPHINX_W / 2], 'luxor'));
  shapes.push(boxShape([cx - 23, 15, cz - 10], [cx - 10, SPHINX_H, cz + 10], 'luxor'));
}

function boxFrom(a: V3, b: V3): Soup {
  return box([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]);
}

// ---------------------------------------------------------------------------------------------
// High Roller: the wheel in a north-south plane (its axle east-west), on a pair of raking legs.

const HUB_Y = ROLLER_H - ROLLER_D / 2;
const RIM_R = ROLLER_D / 2 - CABIN_D - 0.9;

function roller(wheel: Parts, frame: Parts, shapes: CollisionShape[]): void {
  const [cx, cz] = ROLLER;
  const n = 28;
  const onWheel = (r: number, a: number, x = 0): V3 => [cx + x, HUB_Y + Math.cos(a) * r, cz + Math.sin(a) * r];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    // The rim: a pair of tubes tied by cross members.
    for (const x of [-1.6, 1.6]) add(wheel, 'white', beam(onWheel(RIM_R, a0, x), onWheel(RIM_R, a1, x), 1.0, 1.4, false));
    add(wheel, 'white', beam(onWheel(RIM_R, a0, -1.6), onWheel(RIM_R, a0, 1.6), 0.6, 0.6, false));
    // Spoke cables from the hub's two ends.
    for (const x of [-7, 7]) add(wheel, 'steel', beam(onWheel(2.5, a0 + (x > 0 ? 0.06 : -0.06), x), onWheel(RIM_R, a0, x / 4.4), 0.25, 0.25, false));
    // The cabin: a glass sphere on a bracket outside the rim.
    const c = onWheel(RIM_R + 0.9 + CABIN_D / 2, a0);
    add(wheel, 'cabin', ellipsoid(c, [CABIN_D / 2, CABIN_D / 2, CABIN_D / 2], 12, 6));
    add(wheel, 'white', beam(onWheel(RIM_R, a0), onWheel(RIM_R + 1.2, a0), 0.6, 2.2, true));
  }
  add(wheel, 'white', cylinder([cx - 8, HUB_Y, cz], [cx + 8, HUB_Y, cz], 2.6, { segments: 16, capStart: true, capEnd: true }));
  // The support: two legs from the axle's east end, splayed along the wheel's plane.
  const axle: V3 = [cx - 9, HUB_Y, cz];
  for (const s of [-1, 1]) {
    add(frame, 'white', tube([cx - 30, -4, cz + s * 44], axle, 2.4, 1.6, { segments: 12, capStart: true, capEnd: true }));
    shapes.push(beamShape([cx - 30, -4, cz + s * 44], axle, 4.8, 4.8, [0, 1, 0], 'roller'));
  }
  add(frame, 'white', cylinder([cx - 11, HUB_Y, cz], [cx - 8, HUB_Y, cz], 3.6, { segments: 16, capStart: true, capEnd: true }));
  // Collision: the rim in fourteen boxes, the hub.
  for (let i = 0; i < 14; i++) {
    const a0 = (i / 14) * Math.PI * 2;
    const a1 = ((i + 1) / 14) * Math.PI * 2;
    shapes.push(beamShape(onWheel(RIM_R + 3, a0), onWheel(RIM_R + 3, a1), 7, 9, [1, 0, 0], 'roller', 1));
  }
  shapes.push(boxShape([cx - 11, HUB_Y - 3.6, cz - 3.6], [cx + 8, HUB_Y + 3.6, cz + 3.6], 'roller'));
}

/** Move a Paris-centred soup into the model frame. */
function shiftParts(parts: Parts): Parts {
  for (const soup of Object.values(parts)) soup.map((p) => [p[0] + PARIS[0], p[1], p[2] + PARIS[1]]);
  return parts;
}

/** Move a Paris-centred collision shape into the model frame. */
function shiftShape(shape: CollisionShape): CollisionShape {
  const [dx, dz] = PARIS;
  switch (shape.kind) {
    case 'box':
      return { ...shape, centre: [shape.centre[0] + dx, shape.centre[1], shape.centre[2] + dz] };
    case 'cylinder':
    case 'frustum':
      return { ...shape, base: [shape.base[0] + dx, shape.base[1], shape.base[2] + dz] };
    case 'prism':
      return {
        ...shape,
        outline: shape.outline.map(([x, z]): [number, number] => [x + dx, z + dz]),
        ...(shape.taperCentre ? { taperCentre: [shape.taperCentre[0] + dx, shape.taperCentre[1] + dz] as [number, number] } : {}),
      };
    case 'heightfield':
      return { ...shape, origin: [shape.origin[0] + dx, shape.origin[1] + dz] };
  }
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('las-vegas-strip', PALETTE);
  const shapes: CollisionShape[] = [];
  const parisParts: Parts = {};
  paris(parisParts, shapes);
  model.add(model.node('paris', [PARIS[0], 0, PARIS[1]]), shiftParts(parisParts), 30);
  const stratParts: Parts = {};
  strat(stratParts, shapes);
  model.add(model.node('strat', [at(STRAT)[0], 0, at(STRAT)[1]]), shiftParts(stratParts), 30);
  const luxorParts: Parts = {};
  luxor(luxorParts, shapes);
  const luxorNode = model.node('luxor', [at(LUXOR)[0], 0, at(LUXOR)[1]]);
  model.add(luxorNode, shiftParts(luxorParts), 30);
  const sphinxParts: Parts = {};
  sphinx(sphinxParts, shapes);
  model.add(model.node('sphinx', [at(SPHINX)[0], 0, at(SPHINX)[1]], luxorNode), shiftParts(sphinxParts), 35);
  const wheel: Parts = {};
  const frame: Parts = {};
  roller(wheel, frame, shapes);
  const rollerNode = model.node('roller', [at(ROLLER)[0], 0, at(ROLLER)[1]]);
  model.add(rollerNode, shiftParts(frame), 30);
  model.add(model.node('rollerWheel', [at(ROLLER)[0], HUB_Y, at(ROLLER)[1]], rollerNode), shiftParts(wheel), 30);
  return { model, shapes: shapes.map(shiftShape) };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

function ring(c: readonly [number, number], r: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
  }
  return out;
}

const PARTS: LandmarkPart[] = [
  { node: 'strat', samples: ring(at(STRAT), 34), rule: 'median', baseY: drop(at(STRAT)) },
  // Around the pyramid and the Sphinx in front of it.
  { node: 'luxor', samples: [...ring(at(LUXOR), 100), ...ring(at(SPHINX), 20)], rule: 'median', baseY: drop(at(LUXOR)) },
  { node: 'roller', samples: ring(at(ROLLER), 50), rule: 'median', baseY: drop(at(ROLLER)) },
];

const dimensions: PublishedDimension[] = [
  { what: 'Paris Las Vegas Eiffel Tower: height (540 ft)', valueM: PARIS_H, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'paris' }, source: WIKI_PARIS },
  { what: 'The Strat: height to the top of the antenna (1,149 ft)', valueM: STRAT_H, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'strat' }, source: WIKI_STRAT },
  { what: 'Luxor pyramid: height (357 ft)', valueM: LUXOR_H, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'luxor' }, source: WIKI_LUXOR },
  { what: 'Luxor Sphinx: height (106 ft)', valueM: SPHINX_H, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'sphinx' }, source: WIKI_LUXOR },
  { what: 'Luxor Sphinx: length (262 ft)', valueM: SPHINX_L, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'sphinx' }, source: WIKI_LUXOR },
  { what: 'High Roller: height (550 ft)', valueM: ROLLER_H, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'roller' }, source: WIKI_ROLLER },
  { what: 'High Roller: wheel diameter (520 ft)', valueM: ROLLER_D, toleranceM: 0.8, measure: { kind: 'extent', axis: 'z', node: 'rollerWheel' }, source: WIKI_ROLLER },
];

const definition: LandmarkDefinition = {
  id: 'las-vegas-strip',
  anchor: { latDeg: 36.1147, lonDeg: -115.1728 },
  anchorNote:
    'The list coordinate on the Strip. The Paris Las Vegas Eiffel Tower stands 255 m south-south-east of it (its centre ' +
    'from its OpenStreetMap outline, a 165 m building with four legs, at 36.1124631, -115.1721694); the other structures ' +
    'are parts of the model up to 3.9 km away.',
  headingDeg: 0,
  headingNote: 'No single axis: +Z is north. Each structure is oriented from its own OpenStreetMap outline (the Luxor square to within 0.3 degrees).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'circle', centre: PARIS, radiusM: 44 },
    { kind: 'circle', centre: at(STRAT), radiusM: 30 },
    {
      kind: 'polygon',
      points: [
        at([LUXOR[0] - 95, LUXOR[1] - 95]),
        at([LUXOR[0] + 95, LUXOR[1] - 95]),
        at([LUXOR[0] + 95, LUXOR[1] + 95]),
        at([LUXOR[0] - 95, LUXOR[1] + 95]),
      ],
    },
    {
      kind: 'polygon',
      points: [
        at([SPHINX[0] - 43, SPHINX[1] - 17]),
        at([SPHINX[0] + 43, SPHINX[1] - 17]),
        at([SPHINX[0] + 43, SPHINX[1] + 17]),
        at([SPHINX[0] - 43, SPHINX[1] + 17]),
      ],
    },
  ],
  placement: {
    samples: ring(PARIS, 45),
    rule: 'median',
    baseY: 0,
    parts: PARTS,
  },
  sources: [
    { label: 'Paris Las Vegas (Wikipedia): Eiffel Tower replica, half scale, 540 ft (164.6 m), deck at 460 ft', url: WIKI_PARIS },
    { label: 'The Strat (Wikipedia): 1,149 ft (350.2 m), three legs to 264 ft, 12-storey pod from about 775 ft, 149 ft needle', url: WIKI_STRAT },
    { label: 'Luxor Las Vegas (Wikipedia): 30-storey pyramid 357 ft (109 m), black glass; Sphinx 106 x 80 x 262 ft', url: WIKI_LUXOR },
    { label: 'High Roller (Wikipedia): 550 ft (167.6 m) tall, 520 ft (158.5 m) diameter, 28 cabins of 22 ft (6.7 m)', url: WIKI_ROLLER },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): positions and outlines (tower, pyramid, Sphinx, legs)', url: OSM },
  ],
  dimensions,
};

export default definition;
