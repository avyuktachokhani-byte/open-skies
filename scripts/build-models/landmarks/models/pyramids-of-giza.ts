/**
 * The Giza pyramid complex: the pyramids of Khufu, Khafre (with the remains of its casing at
 * the top) and Menkaure (with its lower granite casing), the three queens' pyramids east of
 * Khufu, the three south of Menkaure, and the Great Sphinx, at their true relative positions,
 * base sizes, heights and orientation (the pyramids are aligned to true north within minutes
 * of arc, so heading 0 makes their sides axis-aligned).
 *
 * Model frame: +Z north, +X WEST, origin at the centre of Khufu's base. Every building is a
 * top-level node placed on its own ground (the plateau rises about 10 m from Khufu to Khafre
 * and the Sphinx stands in its quarry some 35 m lower), so every node has its base at y = 0.
 * Where the casing is gone the surface is the stepped core: courses whose outer edges lie on
 * the original face line, which is also the collision surface (an aircraft can land on a face).
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { boxShape, pyramidShape, steppedPyramid } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkPart, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  limestone: { color: '#c8ad84', metallic: 0, roughness: 0.92 },
  casing: { color: '#ddcba6', metallic: 0, roughness: 0.8 },
  granite: { color: '#8e5f4f', metallic: 0, roughness: 0.85 },
  sphinx: { color: '#c29d6e', metallic: 0, roughness: 0.95 },
};

const WIKI_KHUFU = 'https://en.wikipedia.org/wiki/Great_Pyramid_of_Giza';
const WIKI_KHAFRE = 'https://en.wikipedia.org/wiki/Pyramid_of_Khafre';
const WIKI_MENKAURE = 'https://en.wikipedia.org/wiki/Pyramid_of_Menkaure';
const WIKI_SPHINX = 'https://en.wikipedia.org/wiki/Great_Sphinx_of_Giza';
const OSM = 'https://www.openstreetmap.org/#map=16/29.9767/31.1326';

interface Pyramid {
  node: string;
  /** Base centre (x west, z north), from the OpenStreetMap footprints. */
  centre: [number, number];
  sizeX: number;
  sizeZ: number;
  /** Height today. */
  height: number;
  /** Height of the complete pyramid (where the face lines meet). */
  apex: number;
  courses: number;
}

const KHUFU: Pyramid = { node: 'khufu', centre: [0, 0], sizeX: 230.33, sizeZ: 230.33, height: 138.5, apex: 146.6, courses: 100 };
const KHAFRE: Pyramid = { node: 'khafre', centre: [335.8, -352.3], sizeX: 215.25, sizeZ: 215.25, height: 136.4, apex: 143.5, courses: 72 };
const MENKAURE: Pyramid = { node: 'menkaure', centre: [574.4, -738.1], sizeX: 102.2, sizeZ: 104.6, height: 61, apex: 65.5, courses: 40 };
/** Queens' pyramids: OpenStreetMap footprints and heights (they are ruins: the heights are today's). */
const QUEENS_G1: Pyramid[] = [
  { node: 'g1a', centre: [-192.8, -33.2], sizeX: 44, sizeZ: 44.3, height: 31, apex: 31, courses: 12 },
  { node: 'g1b', centre: [-192.6, -92.4], sizeX: 46.5, sizeZ: 48.5, height: 30, apex: 30, courses: 12 },
  { node: 'g1c', centre: [-192.6, -142.4], sizeX: 46.5, sizeZ: 47.5, height: 30, apex: 30, courses: 12 },
];
const QUEENS_G3: Pyramid[] = [
  { node: 'g3a', centre: [569.8, -839.4], sizeX: 35, sizeZ: 35, height: 22, apex: 22, courses: 10 },
  { node: 'g3b', centre: [617.4, -839.4], sizeX: 31.5, sizeZ: 31.5, height: 22, apex: 26, courses: 4 },
  { node: 'g3c', centre: [662.8, -839.4], sizeX: 29, sizeZ: 29, height: 22, apex: 26, courses: 4 },
];
/** Sphinx: centre line z, faces east (-X); body from the OpenStreetMap parts, 73 m long, 20 m high. */
const SPHINX_Z = -430.6;

/** The base course at the full base size: from 4 m below ground to the pavement 0.3 m above it. */
function footing(p: Pyramid): Soup {
  const [cx, cz] = p.centre;
  return box([cx - p.sizeX / 2, -4, cz - p.sizeZ / 2], [cx + p.sizeX / 2, 0.3, cz + p.sizeZ / 2]);
}

function pyramidSoup(p: Pyramid): Soup {
  return steppedPyramid(p.centre, p.sizeX, p.sizeZ, 0, p.height, p.courses, p.apex, 0).append(footing(p));
}

function pyramidCollision(p: Pyramid, part?: string): CollisionShape {
  return pyramidShape(p.centre, p.sizeX, p.sizeZ, 0, p.height, 1 - p.height / p.apex, part);
}

/** Smooth casing between heights y0 and y1 on the face lines of `p`. */
function casing(p: Pyramid, y0: number, y1: number): Soup {
  const k0 = 1 - y0 / p.apex;
  const k1 = 1 - y1 / p.apex;
  const [cx, cz] = p.centre;
  const hx = (p.sizeX / 2) * k0;
  const hz = (p.sizeZ / 2) * k0;
  return extrude(
    [
      [cx - hx, cz - hz],
      [cx + hx, cz - hz],
      [cx + hx, cz + hz],
      [cx - hx, cz + hz],
    ],
    y0,
    y1,
    [],
    k1 / k0,
    p.centre,
  );
}

function sphinx(): { body: Soup; shapes: CollisionShape[] } {
  const s = new Soup();
  const z = SPHINX_Z;
  // Bedrock base of the body and the outstretched paws (to x = -364, the east end).
  s.append(box([-345, -4, z - 9.5], [-289, 2, z + 9.5]));
  for (const side of [-1, 1]) s.append(box([-364, -2, z + side * 7.5 - 2.6], [-340, 3, z + side * 7.5 + 2.6]));
  s.append(box([-352, -2, z - 4.5], [-340, 2, z + 4.5]));
  // Lion body: chest and shoulders, haunches.
  s.append(ellipsoid([-331, 6, z], [14, 8.5, 9], 16, 8));
  s.append(ellipsoid([-305, 5, z], [17, 6.5, 8.5], 16, 8));
  // Head: the nemes headdress (wide at the shoulders, narrowing up), the face toward the east.
  s.append(extrude([[-347, z - 5.2], [-334, z - 5.2], [-334, z + 5.2], [-347, z + 5.2]], 9, 18.6, [], 0.6, [-340, z]));
  s.append(box([-351, 11.5, z - 2.3], [-346, 18.4, z + 2.3]));
  s.append(box([-347.5, 18.4, z - 2.6], [-340, 20.2, z + 2.6]));
  const shapes: CollisionShape[] = [
    boxShape([-347, -4, z - 9.5], [-289, 14.5, z + 9.5], 'sphinx'),
    boxShape([-351, 9, z - 5.2], [-334, 20.2, z + 5.2], 'sphinx'),
    boxShape([-364, -2, z - 10.1], [-340, 3, z + 10.1], 'sphinx'),
  ];
  return { body: s, shapes };
}

function exclusionSquare(p: Pyramid, margin = 4): { kind: 'polygon'; points: [number, number][] } {
  const [cx, cz] = p.centre;
  const hx = p.sizeX / 2 + margin;
  const hz = p.sizeZ / 2 + margin;
  return {
    kind: 'polygon',
    points: [
      [cx - hx, cz - hz],
      [cx + hx, cz - hz],
      [cx + hx, cz + hz],
      [cx - hx, cz + hz],
    ],
  };
}

/** Ground samples on a square ring `r` metres from a centre (clear of the elevation data's mound over a pyramid). */
function ring(centre: readonly [number, number], r: number): [number, number][] {
  const [cx, cz] = centre;
  return [
    [cx + r, cz],
    [cx - r, cz],
    [cx, cz + r],
    [cx, cz - r],
    [cx + r, cz + r],
    [cx - r, cz + r],
    [cx + r, cz - r],
    [cx - r, cz - r],
  ];
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('pyramids-of-giza', PALETTE);
  const shapes: CollisionShape[] = [];

  const khufu = model.node('khufu', [0, 0, 0]);
  model.add(khufu, { limestone: pyramidSoup(KHUFU) }, 30);
  shapes.push(pyramidCollision(KHUFU));

  // Khafre: stepped core up to where the casing survives, smooth casing above.
  const khafre = model.node('khafre', [KHAFRE.centre[0], 0, KHAFRE.centre[1]]);
  const casingFrom = 100;
  const khafreCore = steppedPyramid(KHAFRE.centre, KHAFRE.sizeX, KHAFRE.sizeZ, 0, casingFrom, 53, KHAFRE.apex, 0);
  model.add(khafre, { limestone: khafreCore.append(footing(KHAFRE)) }, 30);
  model.add(khafre, { casing: casing(KHAFRE, casingFrom - 0.2, KHAFRE.height) }, 30);
  shapes.push(pyramidCollision(KHAFRE, 'khafre'));

  // Menkaure: granite casing on the lowest courses, stepped core above.
  const menkaure = model.node('menkaure', [MENKAURE.centre[0], 0, MENKAURE.centre[1]]);
  const graniteTo = 10.5;
  model.add(menkaure, { granite: casing(MENKAURE, 0, graniteTo).append(footing(MENKAURE)) }, 30);
  const k = 1 - graniteTo / MENKAURE.apex;
  const core = steppedPyramid(
    MENKAURE.centre,
    MENKAURE.sizeX * k,
    MENKAURE.sizeZ * k,
    graniteTo,
    MENKAURE.height - graniteTo,
    34,
    MENKAURE.apex - graniteTo,
    0.2,
  );
  model.add(menkaure, { limestone: core }, 30);
  shapes.push(pyramidCollision(MENKAURE, 'menkaure'));

  for (const [name, list] of [
    ['queens-g1', QUEENS_G1],
    ['queens-g3', QUEENS_G3],
  ] as const) {
    const c = list[1].centre;
    const node = model.node(name, [c[0], 0, c[1]]);
    const soup = new Soup();
    for (const q of list) {
      soup.append(pyramidSoup(q));
      shapes.push(pyramidCollision(q, name));
    }
    model.add(node, { limestone: soup }, 30);
  }

  const sp = sphinx();
  model.add(model.node('sphinx', [-320, 0, SPHINX_Z]), { sphinx: sp.body }, 35);
  shapes.push(...sp.shapes);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const parts: LandmarkPart[] = [
  { node: 'khafre', samples: ring(KHAFRE.centre, 160), rule: 'median', baseY: 0 },
  { node: 'menkaure', samples: ring(MENKAURE.centre, 90), rule: 'median', baseY: 0 },
  { node: 'queens-g1', samples: ring(QUEENS_G1[1].centre, 45).concat(ring(QUEENS_G1[1].centre, 90)), rule: 'median', baseY: 0 },
  { node: 'queens-g3', samples: ring(QUEENS_G3[1].centre, 50), rule: 'median', baseY: 0 },
  { node: 'sphinx', samples: ring([-326, SPHINX_Z], 25).concat(ring([-326, SPHINX_Z], 12)), rule: 'median', baseY: 0 },
];

/**
 * The 30 m elevation data holds Khufu and Khafre as sand-cone mounds displaced about 50 m to the
 * south-east of the real pyramids (up to 47 m above the plateau at Khufu, 52 m at Khafre), which
 * poke through the lower faces of our models; Menkaure and the queens' pyramids show as smaller
 * bumps. Each pyramid stands on a levelled rock platform, so its footprint plus a margin is
 * flattened to the level of the plateau around it: the median of the data on the same ring the
 * placement samples (metres above sea level, measured with the game's terrain pipeline, z14:
 * Khufu 59.9, Khafre 70.4, Menkaure 70.1, the queens east of Khufu 59.0, south of Menkaure
 * 67.6), blending into the data over 25-40 m. The Sphinx stands in its quarry, which the data
 * shows correctly: no zone.
 */
function platform(centre: readonly [number, number], halfX: number, halfZ: number, heightMslM: number, blendM: number): LandmarkTerrainZone {
  const [cx, cz] = centre;
  return {
    shape: {
      kind: 'polygon',
      points: [
        [cx - halfX, cz - halfZ],
        [cx + halfX, cz - halfZ],
        [cx + halfX, cz + halfZ],
        [cx - halfX, cz + halfZ],
      ],
    },
    mode: 'flatten',
    heightMslM,
    blendM,
  };
}

const terrain: LandmarkTerrainZone[] = [
  // The mound reaches 30 m beyond Khufu's east face.
  platform(KHUFU.centre, KHUFU.sizeX / 2 + 30, KHUFU.sizeZ / 2 + 30, 59.9, 40),
  platform(KHAFRE.centre, KHAFRE.sizeX / 2 + 25, KHAFRE.sizeZ / 2 + 25, 70.4, 40),
  platform(MENKAURE.centre, MENKAURE.sizeX / 2 + 15, MENKAURE.sizeZ / 2 + 15, 70.1, 30),
  // The three queens east of Khufu (x 192.6 west = 192.6 m east of Khufu), one platform.
  platform([QUEENS_G1[1].centre[0], (QUEENS_G1[0].centre[1] + QUEENS_G1[2].centre[1]) / 2], 24 + 10, (QUEENS_G1[0].centre[1] - QUEENS_G1[2].centre[1]) / 2 + 24 + 10, 59.0, 25),
  // The three south of Menkaure.
  platform([(QUEENS_G3[0].centre[0] + QUEENS_G3[2].centre[0]) / 2, QUEENS_G3[1].centre[1]], (QUEENS_G3[2].centre[0] - QUEENS_G3[0].centre[0]) / 2 + 18 + 10, 18 + 10, 67.6, 25),
];

const dimensions: PublishedDimension[] = [
  { what: 'Khufu height today', valueM: 138.5, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'khufu' }, source: WIKI_KHUFU },
  { what: 'Khufu base side', valueM: 230.33, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'khufu' }, source: WIKI_KHUFU },
  { what: 'Khafre height today', valueM: 136.4, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'khafre' }, source: WIKI_KHAFRE },
  { what: 'Khafre base side', valueM: 215.25, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'khafre' }, source: WIKI_KHAFRE },
  { what: 'Menkaure height today', valueM: 61, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'menkaure' }, source: WIKI_MENKAURE },
  { what: 'Menkaure base (north-south side)', valueM: 104.6, toleranceM: 0.6, measure: { kind: 'extent', axis: 'z', node: 'menkaure' }, source: WIKI_MENKAURE },
  { what: 'Sphinx length', valueM: 73, toleranceM: 3, measure: { kind: 'extent', axis: 'x', node: 'sphinx' }, source: WIKI_SPHINX },
  { what: 'Sphinx height', valueM: 20.2, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'sphinx' }, source: WIKI_SPHINX },
  { what: 'Khufu to Khafre, centre to centre (north-south)', valueM: 352.3, toleranceM: 3, measure: { kind: 'distance', nodes: ['khufu', 'khafre'], axis: 'z' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'pyramids-of-giza',
  anchor: { latDeg: 29.9791675, lonDeg: 31.1342135 },
  anchorNote:
    'Centre of the base of the Great Pyramid (Khufu) from its OpenStreetMap footprint, 1.3 m east and 3.6 m south of ' +
    'the list coordinate.',
  headingDeg: 0,
  headingNote: 'The pyramids are aligned to true north within a few minutes of arc; the OpenStreetMap footprints agree.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    exclusionSquare(KHUFU),
    exclusionSquare(KHAFRE),
    exclusionSquare(MENKAURE),
    ...QUEENS_G1.map((q) => exclusionSquare(q, 2)),
    ...QUEENS_G3.map((q) => exclusionSquare(q, 2)),
    {
      kind: 'polygon',
      points: [
        [-366, SPHINX_Z - 11],
        [-287, SPHINX_Z - 11],
        [-287, SPHINX_Z + 11],
        [-366, SPHINX_Z + 11],
      ],
    },
  ],
  terrain,
  placement: {
    // A ring 170 m from Khufu's centre: the elevation data has a displaced mound over the
    // pyramid (up to 35 m above the plateau 120 m east of the centre), so it is sampled clear of it.
    samples: ring(KHUFU.centre, 170),
    rule: 'median',
    baseY: 0,
    parts,
  },
  sources: [
    { label: 'Great Pyramid of Giza (Wikipedia): base 230.33 m, height 138.5 m today, 146.6 m originally', url: WIKI_KHUFU },
    { label: 'Pyramid of Khafre (Wikipedia): base 215.25 m, height 136.4 m today, 143.5 m originally', url: WIKI_KHAFRE },
    { label: 'Pyramid of Menkaure (Wikipedia): base 102.2 x 104.6 m, height 61 m today, 65.5 m originally', url: WIKI_MENKAURE },
    { label: 'Great Sphinx of Giza (Wikipedia): 73 m long, 19 m wide, 20 m high', url: WIKI_SPHINX },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): footprints, positions, queens\' pyramid heights', url: OSM },
  ],
  dimensions,
};

export default definition;
