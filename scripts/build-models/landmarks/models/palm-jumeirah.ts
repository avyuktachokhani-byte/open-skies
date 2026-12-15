/**
 * Palm Jumeirah, Dubai: Atlantis The Palm (2008), the resort at the apex of the crescent, at the
 * end of the trunk. The island itself (trunk, sixteen fronds, crescent) is land the elevation
 * data does not have (it was reclaimed after the survey): the landmark-data terrain zones of
 * src/data/landmarkTerrain.ts raise it to 3 m above the sea inside the OpenStreetMap outline, and
 * the OpenStreetMap buildings stand on it. This model adds the hotel.
 *
 *   Atlantis The Palm, 93 m: the Royal Towers in the middle, two towers either side of the great
 *   arch that goes right through the building, the Royal Bridge Suite across the top of the arch
 *   and the crown above it; the two accommodation wings (East and West) along the crescent, each
 *   ending in a Y of two arms; coral walls with cream floor bands and glass, the cream crowns.
 *   Plan from the OpenStreetMap outline (the slab 171 m x 27 m between the Y ends, 265 m over all;
 *   the west end is drawn as the mirror of the east end, which the outline gives more cleanly).
 *
 * Model frame: origin at the list coordinate on the trunk (the manifest keeps anchors within 60 m
 * of it), +Z along 129.4 degrees (the hotel's front faces that way, down the trunk), +X to the
 * left (39.4 degrees, along the crescent). The hotel stands 2.97 km out, at (136.6, -2973.4).
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { addTo, archOutline, domeProfile, mergeInto, paintedRevolve, plain, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  coral: { color: '#eba892', metallic: 0, roughness: 0.75 },
  cream: { color: '#f0e2c6', metallic: 0, roughness: 0.7 },
  glass: { color: '#5b87a6', metallic: 0.3, roughness: 0.25 },
  crown: { color: '#e8d7ad', metallic: 0.1, roughness: 0.55 },
  gold: { color: '#d4aa45', metallic: 0.85, roughness: 0.3 },
  dark: { color: '#2b2a2c', metallic: 0, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI = 'https://en.wikipedia.org/wiki/Atlantis_The_Palm';
const WIKI_PALM = 'https://en.wikipedia.org/wiki/Palm_Jumeirah';
const OSM = 'https://www.openstreetmap.org/#map=17/25.1304/55.1171';

/** Middle of the hotel slab, model frame (the hotel's own axes are the model axes). */
const O: XZ = [136.6, -2973.4];
const FRONT = 13.6;
const BACK = -13.7;
const WING_END = 85.5;
const WING_TOP = 64;
const TOWER_TOP = 76;
const ARCH_HALF = 9;
const ARCH_TOP = 44;

function put(m: Soups, key: Mat, s: Soup): void {
  addTo(m, key, s);
}

function at(x: number, z: number): [number, number] {
  return [O[0] + x, O[1] + z];
}

function bx(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Soup {
  return box([O[0] + Math.min(x0, x1), y0, O[1] + Math.min(z0, z1)], [O[0] + Math.max(x0, x1), y1, O[1] + Math.max(z0, z1)]);
}

function poly(outline: readonly XZ[], y0: number, y1: number, topScale = 1): Soup {
  return extrude(
    outline.map((p) => at(p[0], p[1])),
    y0,
    y1,
    [],
    topScale,
  );
}

function boxShape(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): CollisionShape {
  return { kind: 'box', centre: [O[0] + (x0 + x1) / 2, (y0 + y1) / 2, O[1] + (z0 + z1) / 2], size: [Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0)] };
}

/** Cream floor bands every two floors and glass between them on a face at z = zf (facing +-z). */
function bandedFace(m: Soups, x0: number, x1: number, zf: number, facing: number, y0: number, y1: number): void {
  for (let y = y0 + 4; y + 2.2 < y1; y += 6.2) {
    put(m, 'cream', bx(x0, y, zf, x1, y + 0.9, zf + facing * 0.5));
    put(m, 'glass', bx(x0 + 1, y + 2.3, zf, x1 - 1, y + 4.1, zf + facing * 0.15));
  }
}

/** Same along a face at x = xf (facing +-x). */
function bandedSide(m: Soups, z0: number, z1: number, xf: number, facing: number, y0: number, y1: number): void {
  for (let y = y0 + 4; y + 2.2 < y1; y += 6.2) {
    put(m, 'cream', bx(xf, y, z0, xf + facing * 0.5, y + 0.9, z1));
    put(m, 'glass', bx(xf, y + 2.3, z0 + 1, xf + facing * 0.15, y + 4.1, z1 - 1));
  }
}

/** A crown: stepped cream drum, cupola and gilded finial. */
function crown(m: Soups, x: number, z: number, y: number, r: number, top: number): void {
  const [cx, cz] = at(x, z);
  put(m, 'crown', tube([cx, y, cz], [cx, y + 2.5, cz], r + 0.8, r + 0.8, { segments: 16 }));
  put(m, 'crown', tube([cx, y + 2.5, cz], [cx, y + 5.5, cz], r, r, { segments: 16 }));
  const domeTop = top - 2.5;
  mergeInto(m, paintedRevolve(cx, cz, domeProfile(y + 5.5, r, domeTop - (y + 5.5), 5), 16, plain('crown')));
  put(m, 'gold', tube([cx, domeTop - 0.3, cz], [cx, top, cz], 0.5, 0.1, { segments: 8 }));
  put(m, 'gold', ellipsoid([cx, domeTop + 0.6, cz], [0.6, 0.6, 0.6], 8, 5));
}

const EAST_JUNCTION: readonly XZ[] = [
  [81.9, -12.9],
  [111.4, -12.6],
  [112.0, 9.3],
  [86.3, 13.6],
];
const EAST_BACK_ARM: readonly XZ[] = [
  [81.9, -12.9],
  [115.1, -70.9],
  [132.8, -72.2],
  [134.6, -54.7],
  [111.4, -12.6],
];
const EAST_FRONT_ARM: readonly XZ[] = [
  [86.3, 13.6],
  [112.0, 9.3],
  [129.1, 38.7],
  [108.2, 52.2],
];

function mirrorX(outline: readonly XZ[]): XZ[] {
  return outline.map((p): XZ => [-p[0], p[1]]).reverse();
}

function centroid(outline: readonly XZ[]): XZ {
  return [outline.reduce((a, p) => a + p[0], 0) / outline.length, outline.reduce((a, p) => a + p[1], 0) / outline.length];
}

function wings(m: Soups, ends: Soups, shapes: CollisionShape[]): void {
  for (const sd of [1, -1]) {
    const x0 = sd * 28;
    const x1 = sd * WING_END;
    put(m, 'coral', bx(x0, -3, BACK, x1, WING_TOP, FRONT));
    put(m, 'cream', bx(x0, WING_TOP, BACK - 0.4, x1, WING_TOP + 1.6, FRONT + 0.4));
    bandedFace(m, Math.min(x0, x1), Math.max(x0, x1), FRONT, 1, 0, WING_TOP);
    bandedFace(m, Math.min(x0, x1), Math.max(x0, x1), BACK, -1, 0, WING_TOP);
    shapes.push(boxShape(x0, -3, BACK - 0.5, x1, WING_TOP + 1.6, FRONT + 0.5));
    const junction = sd > 0 ? EAST_JUNCTION : mirrorX(EAST_JUNCTION);
    const back = sd > 0 ? EAST_BACK_ARM : mirrorX(EAST_BACK_ARM);
    const front = sd > 0 ? EAST_FRONT_ARM : mirrorX(EAST_FRONT_ARM);
    put(ends, 'coral', poly(junction, -3, 70));
    put(ends, 'cream', poly(junction, 70, 72.5, 0.92));
    const [jx, jz] = centroid(junction);
    crown(ends, jx, jz, 72.5, 6, 84);
    shapes.push({ kind: 'prism', outline: junction.map((p) => at(p[0], p[1])), bottom: -3, top: 72.5 });
    shapes.push({ kind: 'cylinder', base: [...((): [number, number, number] => { const [x, z] = at(jx, jz); return [x, 72.5, z]; })()], radius: 6.8, height: 11.5 });
    for (const arm of [back, front]) {
      put(ends, 'coral', poly(arm, -3, 58));
      put(ends, 'cream', poly(arm, 58, 59.6));
      shapes.push({ kind: 'prism', outline: arm.map((p) => at(p[0], p[1])), bottom: -3, top: 59.6 });
    }
    // Cream floor bands and glass on all faces of the arms and the junction blocks.
    for (const [outline, height] of [
      [back, 58],
      [front, 58],
      [junction, 70],
    ] as const) {
      const [ax, az] = centroid(outline);
      const grown = (k: number): XZ[] => outline.map((p): XZ => [ax + (p[0] - ax) * k, az + (p[1] - az) * k]);
      for (let y = 4; y + 2.2 < height; y += 6.2) {
        put(ends, 'cream', poly(grown(1.025), y, y + 0.9));
        put(ends, 'glass', poly(grown(1.008), y + 2.3, y + 4.1));
      }
    }
  }
}

function royalTowers(m: Soups, bridge: Soups, top: Soups, shapes: CollisionShape[]): void {
  for (const sd of [1, -1]) {
    const x0 = sd * ARCH_HALF;
    const x1 = sd * 28;
    put(m, 'coral', bx(x0, -3, BACK - 1.5, x1, TOWER_TOP, FRONT + 1.5));
    put(m, 'cream', bx(x0, TOWER_TOP, BACK - 1.9, x1, TOWER_TOP + 1.8, FRONT + 1.9));
    bandedFace(m, Math.min(x0, x1) + 1, Math.max(x0, x1) - 1, FRONT + 1.5, 1, 0, TOWER_TOP);
    bandedFace(m, Math.min(x0, x1) + 1, Math.max(x0, x1) - 1, BACK - 1.5, -1, 0, TOWER_TOP);
    // Pilaster strips at the tower corners and the arch jambs.
    for (const x of [x0, x1]) put(m, 'cream', bx(x - 1.2, -3, FRONT + 1.5, x + 1.2, TOWER_TOP, FRONT + 2.3));
    bandedSide(m, BACK, FRONT, x0, -sd, ARCH_TOP, TOWER_TOP);
    crown(m, sd * 18.5, 0, TOWER_TOP + 1.8, 7.5, 88);
    for (const x of [x0 + sd * 2, x1 - sd * 2]) for (const z of [FRONT - 1, BACK + 1]) crown(m, x, z, TOWER_TOP + 1.8, 1.4, TOWER_TOP + 9);
    shapes.push(boxShape(x0, -3, BACK - 2, x1, TOWER_TOP + 1.8, FRONT + 2.3));
    shapes.push({ kind: 'cylinder', base: [...at(sd * 18.5, 0).slice(0, 1), TOWER_TOP + 1.8, at(sd * 18.5, 0)[1]] as [number, number, number], radius: 8.3, height: 88 - TOWER_TOP - 1.8 });
    // Arch soffit and the cream arch frame on both faces.
    put(m, 'cream', bx(sd * ARCH_HALF, -3, BACK - 1.5, sd * (ARCH_HALF + 0.6), ARCH_TOP - ARCH_HALF, FRONT + 1.5));
  }
  // The Royal Bridge Suite over the arch: the arch's round head cut from its underside.
  const head: XZ[] = archOutline(2 * ARCH_HALF, ARCH_HALF, 0, 10).map((p): XZ => [p[0], p[1]]);
  const span: XZ[] = [[-ARCH_HALF, 0], ...head.slice(2).reverse().map((p): XZ => [p[0], p[1]]), [ARCH_HALF, 0], [ARCH_HALF, ARCH_HALF + 22], [-ARCH_HALF, ARCH_HALF + 22]];
  const spring = ARCH_TOP - ARCH_HALF;
  const slab = extrude(span, BACK - 1.5, FRONT + 1.5)
    .map(([x, y, z]) => [O[0] + x, spring + z, O[1] + y])
    .flip();
  put(bridge, 'coral', slab);
  bandedFace(bridge, -ARCH_HALF, ARCH_HALF, FRONT + 1.5, 1, ARCH_TOP, ARCH_TOP + 22);
  bandedFace(bridge, -ARCH_HALF, ARCH_HALF, BACK - 1.5, -1, ARCH_TOP, ARCH_TOP + 22);
  put(bridge, 'cream', bx(-ARCH_HALF, ARCH_TOP + 22, BACK - 1.9, ARCH_HALF, ARCH_TOP + 23.5, FRONT + 1.9));
  shapes.push(boxShape(-ARCH_HALF, spring + 3, BACK - 1.5, ARCH_HALF, ARCH_TOP + 23.5, FRONT + 1.5));
  // Crown over the bridge: tiered drum, dome and spire to 93 m.
  const [cx, cz] = at(0, 0);
  put(top, 'crown', bx(-7.5, ARCH_TOP + 23.5, -7.5, 7.5, 74, 7.5));
  put(top, 'cream', bx(-8.2, 74, -8.2, 8.2, 75.5, 8.2));
  put(top, 'crown', tube([cx, 75.5, cz], [cx, 80, cz], 6.2, 6.2, { segments: 20 }));
  mergeInto(top, paintedRevolve(cx, cz, domeProfile(80, 6.2, 7.5, 6), 20, plain('crown')));
  put(top, 'gold', tube([cx, 87.2, cz], [cx, 93, cz], 0.7, 0.08, { segments: 8 }));
  put(top, 'gold', ellipsoid([cx, 88.3, cz], [0.9, 0.9, 0.9], 10, 6));
  shapes.push(boxShape(-7.5, ARCH_TOP + 23.5, -7.5, 7.5, 80, 7.5));
  shapes.push({ kind: 'frustum', base: [cx, 80, cz], height: 7.5, radiusBottom: 6.2, radiusTop: 1.5 });
  shapes.push({ kind: 'cylinder', base: [cx, 87.5, cz], radius: 0.9, height: 5.5 });
  // Entrance porch under the arch, on the trunk side.
  put(m, 'cream', bx(-14, 0, FRONT + 2.3, 14, 9, FRONT + 10));
  put(m, 'dark', bx(-6, 0, FRONT + 10, 6, 6.5, FRONT + 10.15));
  shapes.push(boxShape(-14, -3, FRONT + 2.3, 14, 9, FRONT + 10));
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('palm-jumeirah', PALETTE);
  const shapes: CollisionShape[] = [];
  const pivot: [number, number, number] = [O[0], 0, O[1]];
  const wingM: Soups = new Map();
  const endM: Soups = new Map();
  const towerM: Soups = new Map();
  const bridgeM: Soups = new Map();
  const topM: Soups = new Map();
  wings(wingM, endM, shapes);
  royalTowers(towerM, bridgeM, topM, shapes);
  model.node('atlantis', pivot);
  model.node('atlantis-wings', pivot, 'atlantis');
  model.add('atlantis-wings', wingM, 30);
  model.node('atlantis-wing-ends', pivot, 'atlantis');
  model.add('atlantis-wing-ends', endM, 30);
  model.node('royal-towers', pivot, 'atlantis');
  model.add('royal-towers', towerM, 30);
  model.node('royal-bridge', [O[0], ARCH_TOP, O[1]], 'atlantis');
  model.add('royal-bridge', bridgeM, 30);
  model.node('royal-crown', [O[0], 75, O[1]], 'atlantis');
  model.add('royal-crown', topM, 30);
  return { model, shapes };
}

function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'Atlantis The Palm, height 93.0 m', valueM: 93, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'atlantis' }, source: WIKI },
  {
    what: 'length over the Y ends 265 m (OpenStreetMap outline; the west end is drawn as the mirror of the east end, 4.2 m longer)',
    valueM: 265,
    toleranceM: 5.5, measure: { kind: 'extent', axis: 'x', node: 'atlantis' },
    source: OSM,
  },
  { what: 'wings and Royal Towers between the Y ends 171 m (OpenStreetMap outline)', valueM: 171, toleranceM: 1.5, measure: { kind: 'extent', axis: 'x', node: 'atlantis-wings' }, source: OSM },
  { what: 'depth of the accommodation slab 27.3 m (OpenStreetMap outline; the floor bands stand 0.5 m proud)', valueM: 27.3, toleranceM: 1.2, measure: { kind: 'extent', axis: 'z', node: 'atlantis-wings' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'palm-jumeirah',
  anchor: { latDeg: 25.1124, lonDeg: 55.139 },
  anchorNote:
    'The list coordinate, on the trunk at the base of the fronds (the manifest keeps anchors within 60 m of the list point). The island is ' +
    'the landmark-data terrain zones (src/data/landmarkTerrain.ts); the model is Atlantis The Palm, 2.97 km out at the apex of the crescent ' +
    '(OpenStreetMap building, 25.13040, 55.11710).',
  headingDeg: 129.4,
  headingNote: 'The OpenStreetMap outline of the hotel slab runs at 39.4 degrees; its front faces 129.4 degrees, down the trunk: +Z.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: (
        [
          [-85.5, 15],
          [-86.3, 15],
          [-108.2, 53.5],
          [-130.5, 39.5],
          [-113.5, 10],
          [-113, -13],
          [-136, -55],
          [-134, -73.5],
          [-114.5, -72.5],
          [-82, -15],
          [82, -15],
          [114.5, -72.5],
          [134, -73.5],
          [136, -55],
          [113, -13],
          [113.5, 10],
          [130.5, 39.5],
          [108.2, 53.5],
          [86.3, 15],
          [14, 15],
          [14, 25],
          [-14, 25],
          [-14, 15],
        ] as XZ[]
      ).map((p) => at(p[0], p[1])),
    },
  ],
  placement: {
    samples: [
      [-60, -6],
      [-30, 6],
      [0, 0],
      [30, -6],
      [60, 6],
    ].map((p) => at(p[0], p[1])),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Atlantis The Palm (Wikipedia): 93.0 m, East and West wings, 1 544 rooms, opened 2008', url: WIKI },
    { label: 'Palm Jumeirah (Wikipedia): trunk, sixteen fronds, crescent, reclaimed 2001-2006', url: WIKI_PALM },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): Atlantis outline (slab 171 x 27 m, Y ends, 265 m over all)', url: OSM },
  ],
  dimensions,
};

export default definition;
