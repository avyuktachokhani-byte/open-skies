/**
 * Sydney Opera House, Bennelong Point (1973). Jorn Utzon's sail-like roof shells (precast
 * concrete ribs clad in white and cream Swedish tiles, all cut from one sphere of 75 m radius)
 * over the Concert Hall (west) and the Joan Sutherland Theatre (east), and the two small shells
 * of the Bennelong restaurant, on a granite-clad podium with the monumental steps at its south
 * end. 183 m long, 120 m wide; the highest shell is 67 m above sea level.
 *
 * Model frame: +Z along the podium's long axis toward the harbour (north-north-east), +X to the
 * west (the Concert Hall side), origin at the list coordinate on the forecourt level between
 * the two halls. Each hall is a row of shells on its own axis (the halls splay a few degrees):
 * from the south, a shell facing south over the back of the stage, the highest shell over the
 * stage, and two lower shells over the auditorium and the northern foyers, whose open ends are
 * the bronze-tinted glass walls toward the harbour.
 *
 * Terrain: the elevation data holds the building as a 22 m mound; a flatten zone over the
 * footprint puts the ground at the forecourt level (5 m above sea level).
 */
import { Model } from '../../lib/model';
import { box, extrude, polygon } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  /** Glossy white and matte cream tiles of the shells (the chevron pattern reads as stripes). */
  shell: { color: '#f7f6f2', metallic: 0, roughness: 0.35, doubleSided: true },
  shellCream: { color: '#ede8dc', metallic: 0, roughness: 0.5, doubleSided: true },
  /**
   * Topaz (bronze-tinted) glass walls. In daylight they read as a mid bronze-grey with the sky in
   * them, not black: a dielectric of that tone (a metallic, near-mirror glass rendered almost
   * black in the app, which made the north and south ends of every shell look dark).
   */
  glass: { color: '#8c8272', metallic: 0, roughness: 0.22, doubleSided: true },
  /** Podium walls (reconstituted granite panels) and its paving. */
  podium: { color: '#b49a82', metallic: 0, roughness: 0.85 },
  paving: { color: '#a8927d', metallic: 0, roughness: 0.9 },
};

const WIKI = 'https://en.wikipedia.org/wiki/Sydney_Opera_House';
const STRUCTURAE = 'https://structurae.net/en/structures/sydney-opera-house';
const OSM = 'https://www.openstreetmap.org/way/95968723';

/** Podium top above the forecourt; the forecourt 5 m above sea level; highest shell 67 m above sea level. */
const PODIUM = 12;
const FORECOURT_MSL = 5;
const HIGHEST = 67 - FORECOURT_MSL;
/** The podium's long sides run at 13.6 degrees (OpenStreetMap way 95968723). */
const HEADING = 13.6;

/** The building outline, OpenStreetMap way 95968723 in the model frame. */
const OUTLINE: [number, number][] = [
  [53.8, -121.6], [53.9, -15.9], [60.4, -1.7], [60.4, 17.6], [65.5, 17.4], [65.9, 36.1], [61.9, 38.6], [50.5, 43.9],
  [37.4, 47.1], [31.5, 48.0], [20.8, 48.0], [12.4, 47.0], [5.1, 29.5], [8.3, 28.2], [3.5, 14.6], [-1.0, 14.7],
  [-11.4, 37.5], [-18.8, 38.3], [-25.4, 38.4], [-36.0, 36.9], [-44.4, 33.8], [-48.7, 30.8], [-48.7, 1.3],
  [-42.6, -13.4], [-42.5, -97.8], [-32.9, -98.1], [-32.4, -121.1],
];
/** South edge of the podium proper; the monumental steps run from there down to the forecourt. */
const STEPS_TOP = -98;
const STEPS_FOOT = -121.4;

interface ShellSpec {
  /** Axis origin (x, z) and unit direction the shell opens toward. */
  origin: [number, number];
  dir: [number, number];
  /** Distances along the axis of the back point and of the front base line. */
  back: number;
  front: number;
  /** Half-width of the front base line and the apex height (model y). */
  halfWidth: number;
  apex: number;
}

interface Shell {
  surface: { shell: Soup; cream: Soup };
  glass: Soup;
  rim: Soup;
}

const T_STEPS = 14;
/** How far the top of a shell's open end overhangs its base line, as a share of the shell's length. */
const LEAN = 0.22;
/** The glass walls hang this far inside the open end, under the shell's lip (metres along the axis). */
const GLASS_RECESS = 3.5;

/** Half-width of a shell's base at t (back point 0, front 1): its base edges bow outward. */
function halfWidthAt(s: ShellSpec, t: number): number {
  return s.halfWidth * (0.35 * t + 0.65 * Math.sin((t * Math.PI) / 2));
}
const U_STEPS = 24;

/** A point of a shell: t from the back point (0) to the front (1), u across (-1..1), k scales the arch (rim). */
function shellPoint(s: ShellSpec, t: number, u: number, k = 1): V3 {
  const len = s.front - s.back;
  const along = s.back + len * t;
  const w = halfWidthAt(s, t) * k;
  const h = (s.apex - PODIUM) * Math.sin((t * Math.PI) / 2) * k;
  const y = h * Math.pow(Math.max(0, 1 - Math.abs(u)), 0.55);
  // The front leans out over its base line (the open end of the shell overhangs).
  const lean = LEAN * Math.abs(len) * (y / (s.apex - PODIUM)) * t * t;
  const a = along + lean;
  const [dx, dz] = s.dir;
  // Across: 90 degrees to the left of the direction (+X when the direction is +Z).
  const ax = dz;
  const az = -dx;
  return [s.origin[0] + dx * a + ax * u * w, PODIUM + y, s.origin[1] + dz * a + az * u * w];
}

function shell(s: ShellSpec): Shell {
  const rows: V3[][] = [];
  for (let i = 0; i <= T_STEPS; i++) {
    const t = i / T_STEPS;
    const row: V3[] = [];
    for (let j = 0; j <= U_STEPS; j++) row.push(shellPoint(s, t, -1 + (2 * j) / U_STEPS));
    rows.push(row);
  }
  const shellSoup = new Soup();
  const cream = new Soup();
  for (let i = 0; i < T_STEPS; i++) {
    for (let j = 0; j < U_STEPS; j++) {
      // Alternate tile bands across the shell, as the chevron pattern reads from a distance.
      (j % 2 === 0 ? shellSoup : cream).quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
    }
  }
  // The open end: a rim (the depth of the ribs) and, set back under the shell's lip, the glass wall.
  const outer: V3[] = [];
  const inner: V3[] = [];
  const pane: V3[] = [];
  const tg = 1 - GLASS_RECESS / Math.abs(s.front - s.back);
  for (let j = 0; j <= U_STEPS; j++) {
    const u = -1 + (2 * j) / U_STEPS;
    outer.push(shellPoint(s, 1, u));
    inner.push(shellPoint(s, 1, u, 0.94));
    pane.push(shellPoint(s, tg, u, 0.97));
  }
  const facing: V3 = [s.dir[0], 0, s.dir[1]];
  const rim = new Soup();
  for (let j = 0; j < U_STEPS; j++) rim.quad(outer[j], inner[j], inner[j + 1], outer[j + 1]);
  const glass = polygon(pane, facing);
  return { surface: { shell: shellSoup, cream }, glass, rim: rim.orientToward(facing) };
}

/** Collision: three oriented boxes per shell, each as wide and high as the shell at its front end. */
function shellShapes(s: ShellSpec, shapes: CollisionShape[]): void {
  const cuts = [0.2, 0.55, 0.8, 1];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = shellPoint(s, cuts[i], 0);
    const b = shellPoint(s, cuts[i + 1], 0);
    const w = 2 * halfWidthAt(s, cuts[i + 1]);
    const h = b[1] - PODIUM;
    shapes.push(beamShape([a[0], PODIUM + h / 2, a[2]], [b[0], PODIUM + h / 2, b[2]], w * 0.92, h, [0, 1, 0], undefined, 0));
  }
}

function axis(deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a), Math.cos(a)];
}

/** Concert Hall (west, splayed 3.8 degrees toward the west), Joan Sutherland Theatre (east), Bennelong. */
const CONCERT: ShellSpec[] = [
  { origin: [28, -10], dir: axis(3.8 + 180), back: 36, front: 64, halfWidth: 18, apex: 44 },
  { origin: [28, -10], dir: axis(3.8), back: -48, front: -6, halfWidth: 25, apex: HIGHEST },
  { origin: [28, -10], dir: axis(3.8), back: -26, front: 18, halfWidth: 23, apex: 49 },
  { origin: [28, -10], dir: axis(3.8), back: -2, front: 44, halfWidth: 21, apex: 35 },
];
const THEATRE: ShellSpec[] = [
  { origin: [-25, -7], dir: axis(-3.6 + 180), back: 34, front: 60, halfWidth: 16, apex: 40 },
  { origin: [-25, -7], dir: axis(-3.6), back: -44, front: -6, halfWidth: 22, apex: 56 },
  { origin: [-25, -7], dir: axis(-3.6), back: -24, front: 16, halfWidth: 20, apex: 44 },
  { origin: [-25, -7], dir: axis(-3.6), back: -2, front: 39, halfWidth: 18, apex: 31 },
];
const RESTAURANT: ShellSpec[] = [
  { origin: [37, -88], dir: axis(160), back: -10, front: 14, halfWidth: 10, apex: 31 },
  { origin: [37, -88], dir: axis(160), back: 2, front: 22, halfWidth: 8, apex: 23 },
];

function podium(shapes: CollisionShape[]): { podium: Soup; paving: Soup } {
  const body = OUTLINE.filter(([, z]) => z > STEPS_FOOT + 1).map(([x, z]): [number, number] => [x, Math.max(z, STEPS_TOP)]);
  const walls = extrude(body, -6, PODIUM - 0.4);
  const paving = extrude(body, PODIUM - 0.4, PODIUM);
  // The monumental steps (97 m wide) from the forecourt up to the podium.
  const n = 12;
  for (let i = 0; i < n; i++) {
    const z0 = STEPS_FOOT + ((STEPS_TOP - STEPS_FOOT) * i) / n;
    paving.append(box([-32.4, -2, z0], [53.8, (PODIUM * (i + 1)) / n, STEPS_TOP + 0.5]));
  }
  shapes.push(boxShape([-42.6, -6, STEPS_TOP], [53.9, PODIUM, -13.4]));
  shapes.push(boxShape([-48.7, -6, -13.4], [-1, PODIUM, 38.4]));
  shapes.push(boxShape([3.5, -6, -15.9], [65.9, PODIUM, 47]));
  shapes.push(boxShape([-1, -6, -15.9], [3.5, PODIUM, 14.6]));
  for (let i = 0; i < 4; i++) {
    const z0 = STEPS_FOOT + ((STEPS_TOP - STEPS_FOOT) * i) / 4;
    shapes.push(boxShape([-32.4, -2, z0], [53.8, (PODIUM * (i + 1)) / 4, STEPS_TOP]));
  }
  return { podium: walls, paving };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('sydney-opera-house', PALETTE);
  const shapes: CollisionShape[] = [];
  const p = podium(shapes);
  model.add(model.node('podium', [0, 0, 0]), { podium: p.podium, paving: p.paving }, 30);
  for (const [name, specs] of [
    ['concert-hall', CONCERT],
    ['theatre', THEATRE],
    ['restaurant', RESTAURANT],
  ] as const) {
    const sh = new Soup();
    const cream = new Soup();
    const glass = new Soup();
    for (const spec of specs) {
      const s = shell(spec);
      sh.append(s.surface.shell).append(s.rim);
      cream.append(s.surface.cream);
      glass.append(s.glass);
      shellShapes(spec, shapes);
    }
    const o = specs[0].origin;
    model.add(model.node(name, [o[0], PODIUM, o[1]]), { shell: sh, shellCream: cream, glass }, 50);
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** The outline grown by 4 m (where OpenStreetMap's building and its parts are removed and the mound flattened). */
const FOOTPRINT: [number, number][] = OUTLINE.map(([x, z]) => {
  const cx = 8;
  const cz = -36;
  const d = Math.hypot(x - cx, z - cz) || 1;
  return [x + ((x - cx) / d) * 4, z + ((z - cz) / d) * 4];
});

const dimensions: PublishedDimension[] = [
  { what: 'highest roof shell, 67 m above sea level (forecourt at 5 m)', valueM: HIGHEST, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'length of the building (183 m)', valueM: 183, toleranceM: 14, measure: { kind: 'extent', axis: 'z' }, source: STRUCTURAE },
  { what: 'width at the widest point (120 m)', valueM: 120, toleranceM: 8, measure: { kind: 'extent', axis: 'x' }, source: STRUCTURAE },
  { what: 'the highest roof point (67 m above sea level) is on the Concert Hall', valueM: HIGHEST, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'concert-hall' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'sydney-opera-house',
  anchor: { latDeg: -33.8568, lonDeg: 151.2153 },
  anchorNote: 'The list coordinate, on the podium between the two halls (OpenStreetMap way 95968723 around it).',
  headingDeg: HEADING,
  headingNote:
    'The podium\'s long sides run at 13.6 degrees in OpenStreetMap; the Concert Hall\'s axis splays 3.8 degrees west of it ' +
    'and the theatre\'s 3.6 degrees east (theatre POIs and the ends of the two hall platforms).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: FOOTPRINT }],
  terrain: [{ shape: { kind: 'polygon', points: FOOTPRINT }, mode: 'flatten', heightMslM: FORECOURT_MSL, blendM: 30 }],
  placement: {
    samples: [
      [0, -60],
      [20, -100],
      [-20, -100],
      [30, 0],
      [-30, 0],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Sydney Opera House (Wikipedia): highest shell 67 m above sea level, 1.8 ha, shells from one sphere', url: WIKI },
    { label: 'Structurae: Sydney Opera House, 183 m long and 120 m wide', url: STRUCTURAE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): building outline, hall and theatre positions', url: OSM },
  ],
  dimensions,
};

export default definition;
