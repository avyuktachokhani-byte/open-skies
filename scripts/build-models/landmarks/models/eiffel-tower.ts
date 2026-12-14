/**
 * Eiffel Tower, Paris (1889). Wrought-iron lattice tower: four splayed legs on a 125 m square
 * base, linked by the four great decorative arches, joining into one tapering shaft above the
 * second floor; platforms at 57.6 m, 115.7 m and 276.1 m; the campanile and, since 2022, the
 * antenna to 330 m.
 *
 * Model frame: the base square is axis-aligned, so the legs sit on the diagonals; +Z faces the
 * Seine and the Trocadero (north-west), -Z the Champ de Mars. Origin at the centre of the base.
 */
import { pchip } from '../../lib/curve';
import { Model } from '../../lib/model';
import { box, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beam, beamShape, boxShape, latticePanel } from '../parts';
import type { CollisionShape, LandmarkDefinition, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  /** "Eiffel Tower brown": the bronze-brown paint of the 2010s and 2020s campaigns. */
  iron: { color: '#7a6450', metallic: 0.35, roughness: 0.65 },
  ironDark: { color: '#5a4a3c', metallic: 0.35, roughness: 0.7 },
  glass: { color: '#5d7286', metallic: 0.5, roughness: 0.2 },
  stone: { color: '#c9bfae', metallic: 0, roughness: 0.9 },
  antenna: { color: '#d8d8d4', metallic: 0.5, roughness: 0.4 },
};

const SETE = 'https://www.toureiffel.paris/en/the-monument/key-figures';
const WIKI = 'https://en.wikipedia.org/wiki/Eiffel_Tower';
const OSM = 'https://www.openstreetmap.org/#map=18/48.8583/2.2945';

const FLOOR1 = 57.6;
const FLOOR2 = 115.7;
const FLOOR3 = 276.1;
const TIP = 330;
/** Half the base square (125 m between the outer corners of the legs). */
const BASE_HALF = 62.45;
/** Half the opening between the legs at the ground (74.24 m). */
const OPENING_HALF = 37.12;

/** Half-width of the tower's outer square at height y (OpenStreetMap parts, published platform sizes). */
const outer = pchip([0, FLOOR1, FLOOR2, 160, 200, 240, FLOOR3, 300], [BASE_HALF, 35.3, 20.3, 13.6, 9.9, 7.4, 5.7, 4.6]);
/** Half-distance between the inner faces of opposite legs; the legs meet at the second floor. */
const inner = pchip([0, FLOOR1, FLOOR2], [OPENING_HALF, 18.5, 0]);

const QUADRANTS: readonly [number, number][] = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

function range(from: number, to: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** Corner of a leg at height y: `a` and `b` choose inner (0) or outer (1) along x and z. */
function legCorner(sx: number, sz: number, a: 0 | 1, b: 0 | 1, y: number): V3 {
  const o = outer(y);
  const i = inner(y);
  return [sx * (a ? o : i), y, sz * (b ? o : i)];
}

function legs(): { iron: Soup; dark: Soup } {
  const iron = new Soup();
  const dark = new Soup();
  const ys = range(0, FLOOR2, 18);
  for (const [sx, sz] of QUADRANTS) {
    // The four corner girders of the leg, their outer faces on the leg's outline.
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const girder = (y: number, size: number): V3 => {
        const p = legCorner(sx, sz, a, b, y);
        const d = size / 2;
        return [p[0] - sx * (a ? d : -d), y, p[2] - sz * (b ? d : -d)];
      };
      for (let k = 0; k + 1 < ys.length; k++) {
        const size = 2.6 - (1.4 * ys[k + 1]) / FLOOR2;
        iron.append(beam(girder(ys[k], size), girder(ys[k + 1], size), size, size, k === 0 || k === ys.length - 2));
      }
    }
    // Lattice on the four faces of the leg, bay by bay.
    for (let k = 0; k + 1 < ys.length; k++) {
      const y0 = ys[k];
      const y1 = ys[k + 1];
      const faces: [V3, V3, V3, V3][] = [
        [legCorner(sx, sz, 1, 0, y0), legCorner(sx, sz, 1, 1, y0), legCorner(sx, sz, 1, 1, y1), legCorner(sx, sz, 1, 0, y1)],
        [legCorner(sx, sz, 0, 1, y0), legCorner(sx, sz, 1, 1, y0), legCorner(sx, sz, 1, 1, y1), legCorner(sx, sz, 0, 1, y1)],
        [legCorner(sx, sz, 0, 0, y0), legCorner(sx, sz, 0, 1, y0), legCorner(sx, sz, 0, 1, y1), legCorner(sx, sz, 0, 0, y1)],
        [legCorner(sx, sz, 0, 0, y0), legCorner(sx, sz, 1, 0, y0), legCorner(sx, sz, 1, 0, y1), legCorner(sx, sz, 0, 0, y1)],
      ];
      const width = outer(y0) - inner(y0);
      for (const f of faces) dark.append(latticePanel(f, 1, 0.55, Math.max(1, Math.round(width / 7))));
    }
    // Masonry pier under the leg, reaching 5 m into the ground.
    const o = legCorner(sx, sz, 1, 1, 0);
    const i = legCorner(sx, sz, 0, 0, 0);
    iron.append(box([Math.min(o[0], i[0]), -5, Math.min(o[2], i[2])], [Math.max(o[0], i[0]), 0.6, Math.max(o[2], i[2])]));
  }
  return { iron, dark };
}

/** The shaft from the second floor to the top platform: four corner girders and lattice faces. */
function shaft(): { iron: Soup; dark: Soup } {
  const iron = new Soup();
  const dark = new Soup();
  const ys = range(FLOOR2, FLOOR3, 20);
  const corner = (sx: number, sz: number, y: number): V3 => [sx * outer(y), y, sz * outer(y)];
  for (const [sx, sz] of QUADRANTS) {
    for (let k = 0; k + 1 < ys.length; k++) {
      const size = 1.6 - (0.8 * (ys[k] - FLOOR2)) / (FLOOR3 - FLOOR2);
      iron.append(beam(corner(sx, sz, ys[k]), corner(sx, sz, ys[k + 1]), size, size, k === 0 || k === ys.length - 2));
    }
  }
  for (let k = 0; k + 1 < ys.length; k++) {
    const y0 = ys[k];
    const y1 = ys[k + 1];
    for (let q = 0; q < 4; q++) {
      const [ax, az] = QUADRANTS[q];
      const [bx, bz] = QUADRANTS[(q + 1) % 4];
      const across = outer(y0) > 12 ? 2 : 1;
      dark.append(latticePanel([corner(ax, az, y0), corner(bx, bz, y0), corner(bx, bz, y1), corner(ax, az, y1)], 1, 0.45, across));
    }
  }
  return { iron, dark };
}

/** The four great arches under the first floor, one in each face between two legs. */
function arches(shapes: CollisionShape[]): Soup {
  const s = new Soup();
  const spring = 12;
  const apex = 49.5;
  const half = inner(spring) + 1.5;
  const ts = range(0, Math.PI, 24);
  for (let face = 0; face < 4; face++) {
    // Face 0: +Z, 1: -X, 2: -Z, 3: +X; u runs across the face.
    const place = (u: number, y: number): V3 => {
      const depth = outer(y) - 2.2;
      switch (face) {
        case 0:
          return [u, y, depth];
        case 1:
          return [-depth, y, u];
        case 2:
          return [-u, y, -depth];
        default:
          return [depth, y, -u];
      }
    };
    const pts = ts.map((t) => place(half * Math.cos(t), spring + (apex - spring) * Math.sin(t)));
    for (let i = 0; i + 1 < pts.length; i++) s.append(beam(pts[i], pts[i + 1], 1.4, 2.8, false));
    // The spandrels between the arch and the first-floor girder: radial struts.
    for (let i = 2; i < pts.length - 2; i += 2) {
      const p = pts[i];
      s.append(beam(p, place(half * Math.cos(ts[i]) * 1.1, FLOOR1 - 6), 0.5, 0.5, false));
    }
    for (let i = 0; i + 4 < pts.length; i += 4) shapes.push(beamShape(pts[i], pts[i + 4], 3, 3.4, undefined, undefined, 0.8));
  }
  return s;
}

function platforms(shapes: CollisionShape[]): { iron: Soup; stone: Soup; glass: Soup } {
  const iron = new Soup();
  const stone = new Soup();
  const glass = new Soup();
  // First floor: a square ring with the decorative frieze around it.
  const o1 = 35.35;
  const i1 = 17.5;
  const ring = (o: number, i: number, y0: number, y1: number, soup: Soup) => {
    soup.append(box([-o, y0, i], [o, y1, o]));
    soup.append(box([-o, y0, -o], [o, y1, -i]));
    soup.append(box([i, y0, -i], [o, y1, i]));
    soup.append(box([-o, y0, -i], [-i, y1, i]));
  };
  ring(o1, o1 - 3, FLOOR1 - 6, FLOOR1 + 1.2, iron);
  ring(o1 - 3, i1, FLOOR1 - 1, FLOOR1, iron);
  // Glazed pavilions on the first floor.
  for (const [sx, sz] of QUADRANTS) glass.append(box([sx * 20 - 6, FLOOR1, sz * 27 - 3], [sx * 20 + 6, FLOOR1 + 4.5, sz * 27 + 3]));
  for (const [y0, y1, o, i] of [
    [FLOOR1 - 6, FLOOR1 + 1.2, o1, o1 - 3],
    [FLOOR1 - 1, FLOOR1, o1 - 3, i1],
  ] as const) {
    shapes.push(boxShape([-o, y0, i], [o, y1, o]), boxShape([-o, y0, -o], [o, y1, -i]));
    shapes.push(boxShape([i, y0, -i], [o, y1, i]), boxShape([-o, y0, -i], [-i, y1, i]));
  }
  // Second floor: a full square deck with its frieze and the upper level.
  const o2 = 21.2;
  iron.append(box([-o2, FLOOR2 - 4, -o2], [o2, FLOOR2 + 1.2, o2]));
  glass.append(box([-12, FLOOR2 + 1.2, -12], [12, FLOOR2 + 5.5, 12]));
  iron.append(box([-13, FLOOR2 + 5.5, -13], [13, FLOOR2 + 6.5, 13]));
  shapes.push(boxShape([-o2, FLOOR2 - 4, -o2], [o2, FLOOR2 + 6.5, o2]));
  // Third floor: the platform, the glazed cabin, Eiffel's apartment and the campanile.
  iron.append(box([-8.4, FLOOR3 - 2, -8.4], [8.4, FLOOR3, 8.4]));
  glass.append(box([-6.8, FLOOR3, -6.8], [6.8, FLOOR3 + 5, 6.8]));
  iron.append(box([-7.4, FLOOR3 + 5, -7.4], [7.4, FLOOR3 + 6, 7.4]));
  stone.append(box([-5, FLOOR3 + 6, -5], [5, FLOOR3 + 11, 5]));
  iron.append(box([-5.6, FLOOR3 + 11, -5.6], [5.6, FLOOR3 + 12, 5.6]));
  iron.append(tube([0, FLOOR3 + 12, 0], [0, 295, 0], 4.2, 3.2, { segments: 8 }));
  iron.append(tube([0, 295, 0], [0, 300, 0], 3.2, 1.4, { segments: 8 }));
  shapes.push(boxShape([-8.4, FLOOR3 - 2, -8.4], [8.4, FLOOR3 + 12, 8.4]));
  shapes.push({ kind: 'frustum', base: [0, FLOOR3 + 12, 0], height: 300 - FLOOR3 - 12, radiusBottom: 4.4, radiusTop: 1.6 });
  return { iron, stone, glass };
}

function antenna(shapes: CollisionShape[]): Soup {
  const s = new Soup();
  s.append(tube([0, 300, 0], [0, 312, 0], 1.0, 0.8, { segments: 10 }));
  s.append(tube([0, 312, 0], [0, 324, 0], 0.6, 0.45, { segments: 10 }));
  s.append(tube([0, 324, 0], [0, TIP, 0], 0.3, 0.15, { segments: 8 }));
  for (const y of [304, 309, 316]) s.append(tube([0, y, 0], [0, y + 1.5, 0], 1.6, 1.6, { segments: 10 }));
  shapes.push({ kind: 'cylinder', base: [0, 300, 0], radius: 1.7, height: TIP - 300 });
  return s;
}

/** A leg as tapered prisms: between y0 and y1 its square section [inner, outer]^2 scales about a fixed point. */
function legShapes(shapes: CollisionShape[]): void {
  const cuts = [0, 20, 42, FLOOR1 - 6];
  for (const [sx, sz] of QUADRANTS) {
    for (let k = 0; k + 1 < cuts.length; k++) {
      const y0 = cuts[k];
      const y1 = cuts[k + 1];
      const i0 = inner(y0);
      const o0 = outer(y0);
      const s = (outer(y1) - inner(y1)) / (o0 - i0);
      const c = (inner(y1) - i0 * s) / (1 - s);
      const shape: PrismShape = {
        kind: 'prism',
        outline: [
          [sx * i0, sz * i0],
          [sx * o0, sz * i0],
          [sx * o0, sz * o0],
          [sx * i0, sz * o0],
        ],
        bottom: y0 - 5 * (k === 0 ? 1 : 0),
        top: y1,
        topScale: s,
        taperCentre: [sx * c, sz * c],
      };
      shapes.push(shape);
    }
  }
  // From the first floor up the legs and then the shaft are one tapering solid.
  const solid = [FLOOR1 - 6, 90, FLOOR2, 160, 200, 240, FLOOR3];
  for (let k = 0; k + 1 < solid.length; k++) {
    const o0 = outer(solid[k]);
    shapes.push({
      kind: 'prism',
      outline: [
        [-o0, -o0],
        [o0, -o0],
        [o0, o0],
        [-o0, o0],
      ],
      bottom: solid[k],
      top: solid[k + 1],
      topScale: outer(solid[k + 1]) / o0,
      taperCentre: [0, 0],
    });
  }
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('eiffel-tower', PALETTE);
  const shapes: CollisionShape[] = [];
  const l = legs();
  const legsNode = model.node('legs', [0, 0, 0]);
  model.add(legsNode, { iron: l.iron }, 100);
  model.add(legsNode, { ironDark: l.dark }, 100);
  model.add(model.node('arches', [0, 30, 0]), { iron: arches(shapes) }, 100);
  const sh = shaft();
  const shaftNode = model.node('shaft', [0, FLOOR2, 0]);
  model.add(shaftNode, { iron: sh.iron }, 100);
  model.add(shaftNode, { ironDark: sh.dark }, 100);
  const p = platforms(shapes);
  model.add(model.node('platforms', [0, FLOOR1, 0]), { iron: p.iron, stone: p.stone, glass: p.glass }, 30);
  model.add(model.node('antenna', [0, 300, 0]), { antenna: antenna(shapes) }, 50);
  legShapes(shapes);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the antenna', valueM: 330, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: SETE },
  { what: 'base square, outer corners of the legs (x)', valueM: 125, toleranceM: 2, measure: { kind: 'extent', axis: 'x', node: 'legs' }, source: WIKI },
  { what: 'base square, outer corners of the legs (z)', valueM: 125, toleranceM: 2, measure: { kind: 'extent', axis: 'z', node: 'legs' }, source: WIKI },
  { what: 'first floor platform side', valueM: 70.69, toleranceM: 1, measure: { kind: 'extent', axis: 'x', node: 'platforms' }, source: SETE },
  { what: 'top of the campanile (original height)', valueM: 300, toleranceM: 0.5, measure: { kind: 'min', axis: 'y', node: 'antenna' }, source: SETE },
];

const definition: LandmarkDefinition = {
  id: 'eiffel-tower',
  anchor: { latDeg: 48.8582606, lonDeg: 2.2944984 },
  anchorNote:
    'Centre of the base square, from the OpenStreetMap building parts of the tower (15.5 m south of the list ' +
    'coordinate, which lies on the north-west side between the legs).',
  headingDeg: 314.2,
  headingNote:
    'The legs stand at true bearings 359.2, 89.2, 179.2 and 269.2 degrees from the centre (OpenStreetMap first-floor ' +
    'square corners), so the face toward the Seine points to 314.2 degrees; +Z is that face normal.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-66, -66],
        [66, -66],
        [66, 66],
        [-66, 66],
      ],
    },
  ],
  placement: {
    // Under the four legs: 'min' so that no leg floats on the gentle slope toward the Seine.
    samples: [
      [48, 48],
      [-48, 48],
      [-48, -48],
      [48, -48],
    ],
    rule: 'min',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Societe d\'Exploitation de la Tour Eiffel: key figures (heights, platforms, base)', url: SETE },
    { label: 'Eiffel Tower (Wikipedia): base 125 m square, 330 m since 2022', url: WIKI },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): building parts, position and orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
