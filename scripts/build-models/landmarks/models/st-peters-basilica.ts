/**
 * St Peter's Basilica and St Peter's Square, Vatican City. The basilica: Michelangelo's Greek
 * cross (three apsed arms, the corner chapels with their four minor domes) under the dome of
 * Michelangelo and Giacomo della Porta (drum with sixteen pairs of columns, ribbed raised shell,
 * lantern, ball and cross at 136.57 m above the floor), Maderno's nave and his facade (114.69 x
 * 45.55 m, eight giant columns, the pediment, the attic with the thirteen statues and the two
 * clocks). In front: the sagrato with its steps, the sloping trapezoidal piazza retta between
 * the two straight corridors, and Bernini's oval: two arms of four rows of Tuscan columns
 * (13 m, the 140 statues of saints on the balustrades), the Vatican obelisk and the two
 * fountains.
 *
 * Model frame: +Z along the axis of the basilica toward the square (east, bearing 88.4), +X to
 * the north, origin at the centre of the dome on the floor of the basilica. The square is
 * 13 m lower than the floor (terrain zones below).
 */
import { Model } from '../../lib/model';
import { box, extrude, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { column, dressFacade, Frame, gableRoof, offsetRing, regularPolygon, slabXY, splitUp, type XZ } from '../architecture';
import { beam, beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  travertine: { color: '#e2d7bf', metallic: 0, roughness: 0.88 },
  travertineDark: { color: '#c4b697', metallic: 0, roughness: 0.9 },
  statue: { color: '#eee7d6', metallic: 0, roughness: 0.85 },
  lead: { color: '#8a939b', metallic: 0.25, roughness: 0.55 },
  roof: { color: '#a09a90', metallic: 0, roughness: 0.9 },
  shadow: { color: '#3d3833', metallic: 0, roughness: 0.95 },
  paving: { color: '#a39a8f', metallic: 0, roughness: 0.95 },
  granite: { color: '#b0998a', metallic: 0, roughness: 0.7 },
  bronze: { color: '#4b4031', metallic: 0.5, roughness: 0.5 },
  gold: { color: '#c9a548', metallic: 0.8, roughness: 0.35 },
  dial: { color: '#ece6d6', metallic: 0, roughness: 0.6 },
  water: { color: '#5d879c', metallic: 0.1, roughness: 0.15 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/St._Peter%27s_Basilica';
const VATICAN_DOME = 'https://www.vatican.va/content/vatican/en/ra/cupolone-lanterna.html';
const VATICAN_COLONNADE = 'https://www.vatican.va/content/vatican/en/ra/colonnato-statue-santi.html';
const WIKI_SQUARE = 'https://en.wikipedia.org/wiki/St._Peter%27s_Square';
const OSM = 'https://www.openstreetmap.org/#map=18/41.9022/12.4555';

/** Floor of the basilica (and the sagrato) above mean sea level; the square around the obelisk. */
const FLOOR_MSL = 41;
const SQUARE_MSL = 28;
const SQ = SQUARE_MSL - FLOOR_MSL;

/** The outer walls of the body: cornice, attic top. */
const ENTABLATURE: readonly [number, number] = [29.5, 32];
const BODY_TOP = 45.5;
const ROOF_RIDGE = 54;
/** Arms of the Greek cross: half-width, the centre of each apse and its radius. */
const ARM_HALF = 21.5;
const APSE_AT = 61.2;
const APSE_R = 18.5;

/** Dome (vertical profile). */
const DRUM_BASE = 50.5;
const DRUM_R = 26.2;
const DRUM_TOP = 70.5;
const DRUM_ATTIC_R = 27.9;
const SPRING = 76.5;
const SHELL_R = 27.5;
const EYE = 112.5;
const EYE_R = 6;
/** The two-centred arc of the shell: centres at +-SHELL_C on the springing line, radius SHELL_R + SHELL_C. */
const SHELL_C = 13.4;
const CROSS_TOP = 136.57;

/** Facade. */
const FACADE_HALF = 114.69 / 2;
const FACADE_TOP = 45.55;
const FACADE_BACK = 119.5;
const FACADE_WALL = 134.5;
const COLUMN_Z = 135.9;
const COLUMN_R = 1.45;
const ORDER_TOP = 27.5;
const FACADE_COLUMNS = [5.3, 12.6, 17.0, 27.0];
const FACADE_PILASTERS = [32.5, 37.5, 47.0, 56.0];

/** Sagrato and piazza retta: the ground profile in front of the facade (model y against z). */
const SAGRATO_END = 150;
const STEPS_END = 172;
const STEPS_FOOT = -5;
const RETTA_END = 256;
function ground(z: number): number {
  if (z <= SAGRATO_END) return 0;
  if (z <= STEPS_END) return (STEPS_FOOT * (z - SAGRATO_END)) / (STEPS_END - SAGRATO_END);
  if (z <= RETTA_END) return STEPS_FOOT + ((SQ - STEPS_FOOT) * (z - STEPS_END)) / (RETTA_END - STEPS_END);
  return SQ;
}
/** The straight corridors: inner and outer faces at their facade and square ends (north; the south mirrors). */
const CORRIDOR = { z0: 123, z1: 240, inner0: 55.6, inner1: 50.0, outer0: 66.0, outer1: 60.5 };
const CORRIDOR_TOP = 17.6;

/** Bernini's oval: each arm a circular arc about a centre on the cross axis of the square. */
const OBELISK_Z = 322.7;
const ARC_X = 29;
const ROWS = [70.0, 74.3, 80.6, 84.9];
const ARM_IN = 68.6;
const ARM_OUT = 86.3;
const ARM_FROM = -60;
const ARM_TO = 60;
const PAVILION = 7;
const COLUMNS_PER_ROW = 35;
const COLONNADE_COLUMN = 13;
const COLONNADE_BASE = 0.55;
const COLONNADE_CORNICE = COLONNADE_BASE + COLONNADE_COLUMN + 2.45;
const BALUSTRADE = 1.6;
const SAINT = 3.1;

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

function arc(cx: number, cz: number, r: number, fromDeg: number, toDeg: number, n: number): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = ((fromDeg + ((toDeg - fromDeg) * i) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(t), cz + r * Math.sin(t)];
  });
}

/** Outline of the body (Michelangelo's cross and Maderno's nave) behind the facade, north half from the front to the west apse. */
function northHalf(): XZ[] {
  const pts: XZ[] = [
    [40, FACADE_BACK],
    [40, 77],
    [48, 77],
    [48, 54],
    [53, 53.5],
    [53, 44.5],
    [50.5, 42.7],
    [50.5, 33.8],
    [54.5, 32.5],
    [61.7, ARM_HALF],
  ];
  // The north apse: a semicircle about (APSE_AT, 0) facing +X.
  for (const p of arc(APSE_AT, 0, APSE_R, 90, -90, 10)) pts.push(p);
  pts.push(
    [61.7, -ARM_HALF],
    [59.1, -28.8],
    [54.3, -32.9],
    [54.5, -39.1],
    [56.8, -40.4],
    [56.8, -56.9],
    [43.5, -57.3],
    [43.4, -54.1],
    [35.9, -54.4],
    [33.7, -56.2],
    [32.9, -59.1],
    [ARM_HALF, -61.7],
  );
  // Half of the west apse, about (0, -APSE_AT) facing -Z.
  for (const p of arc(0, -APSE_AT, APSE_R, 0, -90, 5)) pts.push(p);
  return pts;
}

const NORTH = northHalf();
/** The whole body outline, counter-clockwise in (x, z). */
const BODY: XZ[] = (() => {
  const south = NORTH.slice(0, -1)
    .reverse()
    .map(([x, z]): XZ => [-x, z]);
  return [...NORTH, ...south].reverse();
})();

/** Michelangelo's walls: giant pilasters, the windows of three storeys, the entablature and the attic. */
function body(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const walls = splitUp(extrude(BODY, -1, BODY_TOP));
  put(p, 'travertine', walls.side);
  put(p, 'roof', walls.up);
  const front = (a: XZ, b: XZ) => !(a[1] > FACADE_BACK - 0.1 && b[1] > FACADE_BACK - 0.1);
  const dress = dressFacade(BODY, {
    top: BODY_TOP - 1.4,
    base: -1,
    bay: 9.2,
    buttressWidth: 2.4,
    buttressDepth: 0.7,
    windows: [
      [7, 15],
      [19, 25.5],
      [35, 40],
    ],
    windowFrac: 0.32,
    minEdge: 4,
    edges: front,
  });
  put(p, 'travertine', dress.stone);
  put(p, 'shadow', dress.glass);
  put(p, 'travertineDark', extrude(offsetRing(BODY, 1.0), ENTABLATURE[0], ENTABLATURE[1]));
  put(p, 'travertineDark', extrude(offsetRing(BODY, 0.7), BODY_TOP - 1, BODY_TOP));
  // Collision: the nave, the central square, the three arms with their apses.
  shapes.push(boxShape([-40, 0, 54], [40, BODY_TOP, FACADE_BACK]));
  shapes.push(boxShape([-56.8, 0, -57], [56.8, BODY_TOP, 54]));
  const apse = (f: Frame) => {
    shapes.push(f.box([-ARM_HALF, 0, -1], [ARM_HALF, BODY_TOP, APSE_AT - 56.8]));
    const outline = arc(0, APSE_AT - 56.8, APSE_R + 0.8, 180, 0, 8);
    shapes.push({ kind: 'prism', outline: outline.map(([x, z]) => f.xz(x, z)), bottom: 0, top: BODY_TOP });
  };
  apse(new Frame(56.8, 0, -90));
  apse(new Frame(-56.8, 0, 90));
  apse(new Frame(0, -56.8, 180));
  return p;
}

/** Lead roofs over the arms and the nave: pitched over the vaults, half-cones over the apses. */
function roofs(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const roof = (s: Soup) => put(p, 'lead', s);
  roof(gableRoof(-15.5, 15.5, -APSE_AT, FACADE_BACK, BODY_TOP, ROOF_RIDGE, 'z', 0.6));
  roof(gableRoof(-APSE_AT, APSE_AT, -15.5, 15.5, BODY_TOP, ROOF_RIDGE, 'x', 0.6));
  const half = (cx: number, cz: number, start: number, up: V3) =>
    roof(
      revolve(
        [
          [0, 16.1],
          [ROOF_RIDGE - BODY_TOP, 0],
        ],
        [cx, BODY_TOP, cz],
        [0, 1, 0],
        12,
        Math.PI,
        start,
        up,
      ),
    );
  half(APSE_AT, 0, 0, [0, 0, 1]);
  half(-APSE_AT, 0, Math.PI, [0, 0, 1]);
  half(0, -APSE_AT, 0, [1, 0, 0]);
  shapes.push(boxShape([-11, BODY_TOP, -APSE_AT], [11, (BODY_TOP + ROOF_RIDGE) / 2 + 1.5, FACADE_BACK]));
  shapes.push(boxShape([-APSE_AT, BODY_TOP, -11], [APSE_AT, (BODY_TOP + ROOF_RIDGE) / 2 + 1.5, 11]));
  return p;
}

/** Points of the outer shell profile (radius, y) from the springing to the eye. */
function shellProfile(n: number, grow = 0): [number, number][] {
  const R = SHELL_R + SHELL_C + grow;
  const out: [number, number][] = [];
  const t0 = 0;
  const t1 = Math.acos((EYE_R + SHELL_C) / R);
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push([R * Math.cos(t) - SHELL_C, SPRING + R * Math.sin(t)]);
  }
  return out;
}

/** The drum: its podium, sixteen buttresses with paired columns, windows, the attic. */
function drum(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  put(p, 'travertineDark', revolve([[BODY_TOP - 0.5, 29.4], [BODY_TOP + 2.5, 29.4], [BODY_TOP + 2.5, 28.8], [DRUM_BASE, 28.8], [DRUM_BASE, 0]].map(([y, r]) => [y, r] as [number, number]), [0, 0, 0], [0, 1, 0], 48));
  put(p, 'travertine', revolve([[DRUM_BASE - 0.2, DRUM_R], [DRUM_TOP, DRUM_R]], [0, 0, 0], [0, 1, 0], 48));
  for (let k = 0; k < 16; k++) {
    const bearing = (360 * (k + 0.5)) / 16;
    const f = new Frame(0, 0, bearing);
    // Buttress with its paired columns, facing out along local +Z.
    put(p, 'travertine', f.place(box([-1.9, DRUM_BASE, DRUM_R - 1], [1.9, DRUM_TOP, DRUM_R + 1.9])));
    for (const s of [-1.25, 1.25]) {
      put(p, 'travertine', f.place(column([s, DRUM_BASE + 2.2, DRUM_R + 2.6], 0.72, 15, 8, false)));
      put(p, 'travertineDark', f.place(box([s - 0.9, DRUM_BASE, DRUM_R + 1.7], [s + 0.9, DRUM_BASE + 2.2, DRUM_R + 3.4])));
    }
    put(p, 'travertineDark', f.place(box([-2.6, DRUM_TOP - 2.6, DRUM_R - 0.5], [2.6, DRUM_TOP, DRUM_R + 3.4])));
    // The window between this buttress and the next, with its pediment.
    const w = new Frame(0, 0, bearing + 360 / 32);
    put(p, 'shadow', w.place(box([-1.9, 54.5, DRUM_R - 0.3], [1.9, 64, DRUM_R + 0.06])));
    put(p, 'travertineDark', w.place(slabXY([[-2.6, 64.3], [2.6, 64.3], [0, 66.2]], DRUM_R - 0.2, DRUM_R + 0.5)));
  }
  put(p, 'travertineDark', revolve([[DRUM_TOP - 0.1, DRUM_R], [DRUM_TOP - 0.1, DRUM_R + 3.4], [DRUM_TOP, DRUM_R + 3.5], [DRUM_TOP + 0.3, DRUM_ATTIC_R]].map(([y, r]) => [y, r] as [number, number]), [0, 0, 0], [0, 1, 0], 48));
  put(p, 'travertine', revolve([[DRUM_TOP, DRUM_ATTIC_R], [SPRING - 0.8, DRUM_ATTIC_R], [SPRING - 0.8, DRUM_ATTIC_R + 0.4], [SPRING, DRUM_ATTIC_R + 0.4], [SPRING, SHELL_R]], [0, 0, 0], [0, 1, 0], 48));
  shapes.push({ kind: 'cylinder', base: [0, BODY_TOP, 0], radius: 29.6, height: DRUM_TOP - BODY_TOP });
  shapes.push({ kind: 'cylinder', base: [0, DRUM_TOP, 0], radius: DRUM_ATTIC_R, height: SPRING - DRUM_TOP });
  return p;
}

/** The shell with its sixteen ribs and three rows of dormers, the lantern, the ball and the cross. */
function dome(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const prof = shellProfile(14);
  put(
    p,
    'lead',
    revolve(
      prof.map(([r, y]) => [y, r] as [number, number]),
      [0, 0, 0],
      [0, 1, 0],
      48,
    ),
  );
  // Ribs: raised travertine bands following the profile, over the buttresses.
  const ribProf = shellProfile(10, 0.35);
  for (let k = 0; k < 16; k++) {
    const t = ((360 * (k + 0.5)) / 16) * (Math.PI / 180);
    const dir: V3 = [-Math.sin(t), 0, Math.cos(t)];
    const at = ([r, y]: [number, number]): V3 => [dir[0] * r, y, dir[2] * r];
    for (let i = 0; i < ribProf.length - 1; i++) {
      const w = 1.7 - (1.1 * i) / ribProf.length;
      put(p, 'travertine', beam(at(ribProf[i]), at(ribProf[i + 1]), w, 0.9, true, [dir[0], 0, dir[2]]));
    }
  }
  // Dormers: three rows between the ribs.
  for (const [frac, size] of [
    [0.18, 1.6],
    [0.45, 1.3],
    [0.7, 1.0],
  ] as const) {
    const idx = frac * (prof.length - 1);
    const i = Math.floor(idx);
    const r = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * (idx - i);
    const y = prof[i][1] + (prof[i + 1][1] - prof[i][1]) * (idx - i);
    for (let k = 0; k < 16; k++) {
      const f = new Frame(0, 0, (360 * k) / 16);
      put(p, 'travertineDark', f.place(box([-size, y - size * 0.6, r - 1.2], [size, y + size * 1.1, r + 0.5])));
      put(p, 'shadow', f.place(new Soup().quad([-size * 0.55, y - size * 0.3, r + 0.52], [size * 0.55, y - size * 0.3, r + 0.52], [size * 0.55, y + size * 0.7, r + 0.52], [-size * 0.55, y + size * 0.7, r + 0.52]).orientToward([0, 0, 1])));
    }
  }
  // Lantern: balustraded base ring, sixteen columns in pairs about a drum, cornice, cupolino.
  put(p, 'travertineDark', revolve([[EYE - 0.6, 7.2], [EYE + 1.4, 7.2], [EYE + 1.4, 0]], [0, 0, 0], [0, 1, 0], 24));
  put(p, 'travertine', revolve([[EYE + 1.3, 4.6], [EYE + 11.5, 4.6]], [0, 0, 0], [0, 1, 0], 16));
  for (let k = 0; k < 8; k++) {
    const f = new Frame(0, 0, (360 * (k + 0.5)) / 8);
    put(p, 'travertine', f.place(box([-1.2, EYE + 1.4, 3.8], [1.2, EYE + 11.4, 5.6])));
    for (const s of [-0.65, 0.65]) put(p, 'travertine', f.place(column([s, EYE + 1.4, 5.85], 0.3, 10, 6, false)));
    const w = new Frame(0, 0, (360 * k) / 8);
    put(p, 'shadow', w.place(box([-0.9, EYE + 3.5, 4.55], [0.9, EYE + 9.5, 4.65])));
  }
  put(p, 'travertineDark', revolve([[EYE + 11.4, 6.6], [EYE + 13, 6.6], [EYE + 13, 0]], [0, 0, 0], [0, 1, 0], 16));
  const cupolino: [number, number][] = [
    [EYE + 12.9, 5.0],
    [EYE + 14.5, 4.6],
    [EYE + 16.2, 3.0],
    [EYE + 17.2, 1.2],
    [EYE + 18.2, 0.8],
    [EYE + 18.2, 0],
  ];
  put(p, 'lead', revolve(cupolino, [0, 0, 0], [0, 1, 0], 16));
  const ballY = CROSS_TOP - 3.33 - 1.25;
  put(p, 'gold', revolve(Array.from({ length: 9 }, (_, i): [number, number] => {
    const t = -Math.PI / 2 + (Math.PI * i) / 8;
    return [ballY + 1.25 * Math.sin(t), 1.25 * Math.cos(t)];
  }), [0, 0, 0], [0, 1, 0], 12));
  put(p, 'gold', tube([0, EYE + 18.1, 0], [0, ballY - 1.1, 0], 0.6, 0.35, { segments: 8 }));
  const cb = CROSS_TOP - 3.33;
  put(p, 'gold', box([-0.22, cb, -0.22], [0.22, CROSS_TOP, 0.22]));
  put(p, 'gold', box([-1.2, cb + 2.0, -0.22], [1.2, cb + 2.45, 0.22]));
  // Collision: the shell in two frustums, the lantern, the finial.
  const mid = prof[7];
  shapes.push({ kind: 'frustum', base: [0, SPRING, 0], height: mid[1] - SPRING, radiusBottom: SHELL_R + 0.4, radiusTop: mid[0] + 0.4 });
  shapes.push({ kind: 'frustum', base: [0, mid[1], 0], height: EYE - mid[1], radiusBottom: mid[0] + 0.4, radiusTop: EYE_R + 0.4 });
  shapes.push({ kind: 'cylinder', base: [0, EYE, 0], radius: 5.8, height: 13 });
  shapes.push({ kind: 'frustum', base: [0, EYE + 13, 0], height: 5.2, radiusBottom: 5.0, radiusTop: 1.0 });
  shapes.push({ kind: 'cylinder', base: [0, EYE + 18.2, 0], radius: 1.25, height: CROSS_TOP - EYE - 18.2 });
  return p;
}

/** The four minor domes over the corner chapels. */
function minorDomes(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (const [cx, cz] of [
    [37, 37],
    [-37, 37],
    [37, -37],
    [-37, -37],
  ] as const) {
    put(p, 'travertine', extrude(regularPolygon(cx, cz, 9.2, 8, 22.5), BODY_TOP - 0.5, 51.5));
    for (let k = 0; k < 8; k++) {
      const f = new Frame(cx, cz, 45 * k);
      put(p, 'shadow', f.place(box([-1.2, 47.2, 8.4], [1.2, 50.3, 8.56])));
    }
    for (const [vx, vz] of regularPolygon(cx, cz, 9.3, 8, 22.5)) put(p, 'travertine', box([vx - 0.55, BODY_TOP, vz - 0.55], [vx + 0.55, 51.5, vz + 0.55]));
    put(p, 'travertineDark', extrude(regularPolygon(cx, cz, 9.8, 8, 22.5), 51.5, 52.3));
    const shell: [number, number][] = [];
    for (let i = 0; i <= 6; i++) {
      const t = (Math.PI / 2) * (i / 6);
      shell.push([52.2 + 7.2 * Math.sin(t), 8.8 * Math.cos(t) + (i === 6 ? 1.4 : 0)]);
    }
    put(p, 'lead', revolve(shell, [cx, 0, cz], [0, 1, 0], 16));
    put(p, 'travertine', revolve([[58.9, 1.6], [62.6, 1.6], [62.6, 2.0], [63.2, 2.0], [63.2, 0]], [cx, 0, cz], [0, 1, 0], 8));
    put(p, 'lead', revolve([[63.1, 1.5], [64.6, 0.3], [65.5, 0]], [cx, 0, cz], [0, 1, 0], 8));
    shapes.push({ kind: 'cylinder', base: [cx, BODY_TOP, cz], radius: 9.6, height: 52.3 - BODY_TOP });
    shapes.push({ kind: 'frustum', base: [cx, 52.3, cz], height: 6.8, radiusBottom: 8.8, radiusTop: 2.2 });
    shapes.push({ kind: 'cylinder', base: [cx, 59.1, cz], radius: 2.0, height: 65.5 - 59.1 });
  }
  return p;
}

/** Maderno's facade and the narthex block behind it. */
function facade(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const H = FACADE_HALF;
  put(p, 'travertine', box([-H, -1, FACADE_BACK], [H, 44, FACADE_WALL]));
  // The central frontispiece stands a little forward.
  put(p, 'travertine', box([-19.5, -1, FACADE_WALL], [19.5, ORDER_TOP, FACADE_WALL + 0.5]));
  for (const x of FACADE_COLUMNS) {
    for (const s of [-1, 1]) put(p, 'travertine', column([s * x, 0, COLUMN_Z], COLUMN_R, ORDER_TOP, 12));
  }
  for (const x of FACADE_PILASTERS) {
    for (const s of [-1, 1]) {
      const c = s * Math.min(x, H - 1.3);
      put(p, 'travertine', box([c - 1.3, -1, FACADE_WALL - 0.1], [c + 1.3, ORDER_TOP, FACADE_WALL + 0.7]));
      put(p, 'travertine', box([c - 1.3, 32, FACADE_WALL - 0.1], [c + 1.3, 44, FACADE_WALL + 0.4]));
    }
  }
  for (const x of FACADE_COLUMNS) {
    for (const s of [-1, 1]) put(p, 'travertine', box([s * x - 1.4, 32, FACADE_WALL - 0.1], [s * x + 1.4, 44, FACADE_WALL + 0.5]));
  }
  // Entablature: architrave, the frieze with the inscription, the cornice.
  put(p, 'travertine', box([-H, ORDER_TOP, FACADE_WALL - 0.2], [H, 29, COLUMN_Z + 1.4]));
  put(p, 'travertineDark', box([-H, 29, FACADE_WALL - 0.2], [H, 31, COLUMN_Z + 1.1]));
  put(p, 'travertine', box([-H, 31, FACADE_WALL - 0.2], [H, 32.4, COLUMN_Z + 1.7]));
  // Pediment over the central columns.
  put(p, 'travertine', slabXY([[-16.5, 32.4], [16.5, 32.4], [0, 38.6]], FACADE_WALL + 0.4, COLUMN_Z + 1.7));
  put(p, 'travertineDark', slabXY([[-13.5, 33.0], [13.5, 33.0], [0, 37.3]], COLUMN_Z + 1.7, COLUMN_Z + 1.78));
  // Attic windows between the pilasters.
  const bays = [0, 8.95, 14.8, 22, 29.8, 34.8, 42.2, 51.5];
  for (const x of bays) {
    for (const s of x === 0 ? [1] : [-1, 1]) {
      put(p, 'shadow', box([s * x - 1.3, 35, FACADE_WALL - 0.05], [s * x + 1.3, 40.5, FACADE_WALL + 0.06]));
    }
  }
  // Balustrade.
  put(p, 'travertine', box([-H, 44, FACADE_WALL - 1.6], [H, 44.4, FACADE_WALL + 0.5]));
  put(p, 'travertineDark', box([-H + 0.2, 44.4, FACADE_WALL - 1.2], [H - 0.2, 45.2, FACADE_WALL + 0.2]));
  put(p, 'travertine', box([-H, 45.2, FACADE_WALL - 1.5], [H, FACADE_TOP, FACADE_WALL + 0.45]));
  // Portals, the benediction loggia and its side windows, the arches at the two ends.
  const openings: [number, number, number, number][] = [
    [0, 3.0, 0, 13.5],
    [8.95, 1.9, 0, 10.5],
    [22, 2.4, 0, 11],
    [0, 2.6, 16.5, 24.5],
    [8.95, 1.6, 17, 23.5],
    [22, 2.0, 17, 23.5],
    [42.2, 3.2, 0, 17.5],
    [51.5, 2.2, 3, 13],
    [51.5, 1.6, 17, 23],
    [42.2, 2.0, 20, 25],
  ];
  for (const [x, hw, y0, y1] of openings) {
    for (const s of x === 0 ? [1] : [-1, 1]) {
      const zf = Math.abs(x) < 19.5 ? FACADE_WALL + 0.5 : FACADE_WALL;
      put(p, 'shadow', box([s * x - hw, y0, zf - 0.05], [s * x + hw, y1, zf + 0.06]));
      put(p, 'travertineDark', box([s * x - hw - 0.6, y1, zf - 0.05], [s * x + hw + 0.6, y1 + 0.9, zf + 0.35]));
    }
  }
  shapes.push(boxShape([-H, 0, FACADE_BACK], [H, FACADE_TOP, COLUMN_Z + 1.7]));
  return p;
}

/** The thirteen statues on the attic (Christ, St John the Baptist, eleven apostles) and the two clocks. */
function facadeStatues(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (let k = 0; k < 13; k++) {
    const x = -28.8 + 4.8 * k;
    put(p, 'statue', figure([x, FACADE_TOP, FACADE_WALL - 0.4], 5.7, 0.62));
  }
  shapes.push(boxShape([-29.6, FACADE_TOP, FACADE_WALL - 1.4], [29.6, FACADE_TOP + 5.7, FACADE_WALL + 0.6]));
  for (const s of [-1, 1]) {
    const x = s * 49.5;
    put(p, 'travertine', box([x - 4.2, FACADE_TOP - 1, FACADE_WALL - 3], [x + 4.2, FACADE_TOP + 4.4, FACADE_WALL - 0.2]));
    put(p, 'travertineDark', box([x - 4.5, FACADE_TOP + 4.4, FACADE_WALL - 3.2], [x + 4.5, FACADE_TOP + 5.0, FACADE_WALL]));
    put(p, 'dial', tube([x, FACADE_TOP + 2.0, FACADE_WALL - 0.2], [x, FACADE_TOP + 2.0, FACADE_WALL], 2.0, 2.0, { segments: 16 }));
    put(p, 'bronze', box([x - 0.12, FACADE_TOP + 2.0, FACADE_WALL], [x + 0.12, FACADE_TOP + 3.6, FACADE_WALL + 0.06]));
    put(p, 'bronze', box([x, FACADE_TOP + 1.9, FACADE_WALL], [x + 1.1, FACADE_TOP + 2.1, FACADE_WALL + 0.06]));
    put(p, 'lead', revolve([[FACADE_TOP + 5.0, 2.6], [FACADE_TOP + 6.6, 2.0], [FACADE_TOP + 7.6, 0.4], [FACADE_TOP + 8.4, 0]], [x, 0, FACADE_WALL - 1.6], [0, 1, 0], 12));
    shapes.push(boxShape([x - 4.5, FACADE_TOP - 1, FACADE_WALL - 3.2], [x + 4.5, FACADE_TOP + 8.4, FACADE_WALL]));
  }
  return p;
}

/** A standing figure (statue) about `h` tall on `base`: a draped body and the head, in outline only. */
function figure(base: V3, h: number, r: number): Soup {
  const [x, y, z] = base;
  const s = new Soup();
  s.append(tube([x, y, z], [x, y + 0.78 * h, z], r, r * 0.62, { segments: 4, capStart: false, capEnd: false }));
  s.append(tube([x, y + 0.74 * h, z], [x, y + h, z], r * 0.42, r * 0.2, { segments: 4, capStart: false }));
  return s;
}

/** The sagrato, its steps, the sloping piazza retta, the statues of St Peter and St Paul. */
function sagrato(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const half = (z: number) => CORRIDOR.inner0 + ((CORRIDOR.inner1 - CORRIDOR.inner0) * (z - CORRIDOR.z0)) / (CORRIDOR.z1 - CORRIDOR.z0) + 0.4;
  const slab = (z0: number, z1: number, top0: number, top1: number) => {
    const s = extrude(
      [
        [half(z0), z0],
        [half(z1), z1],
        [-half(z1), z1],
        [-half(z0), z0],
      ],
      SQ - 1.5,
      1,
    ).map(([x, y, z]): V3 => [x, y > 0 ? top0 + ((top1 - top0) * (z - z0)) / (z1 - z0) : y, z]);
    const parts = splitUp(s);
    put(p, 'paving', parts.up);
    put(p, 'travertineDark', parts.side);
  };
  slab(COLUMN_Z, SAGRATO_END, 0, 0);
  // Three flights of seven steps with two landings.
  const run = (STEPS_END - SAGRATO_END - 2 * 2.4) / 21;
  let z = SAGRATO_END;
  let y = 0;
  for (let f = 0; f < 3; f++) {
    for (let k = 0; k < 7; k++) {
      y += STEPS_FOOT / 21;
      slab(z, z + run, y, y);
      z += run;
    }
    if (f < 2) {
      slab(z, z + 2.4, y, y);
      z += 2.4;
    }
  }
  slab(STEPS_END, RETTA_END, STEPS_FOOT, SQ);
  for (const s of [-1, 1]) {
    const x = s * 24;
    put(p, 'travertine', box([x - 1.6, STEPS_FOOT - 0.5, 174.4], [x + 1.6, STEPS_FOOT + 4.4, 177.6]));
    put(p, 'statue', figure([x, STEPS_FOOT + 4.4, 176], 5.55, 0.75));
  }
  shapes.push(boxShape([-half(COLUMN_Z), SQ - 1.5, COLUMN_Z], [half(COLUMN_Z), 0, SAGRATO_END]));
  // The steps and the slope as tilted boxes whose top faces follow the ground.
  const ramp = (z0: number, z1: number, y0: number, y1: number) => {
    const w = 2 * half(z0);
    const len = Math.hypot(z1 - z0, y1 - y0);
    const along: V3 = [0, (y1 - y0) / len, (z1 - z0) / len];
    const up: V3 = [0, along[2], -along[1]];
    const depth = 4;
    shapes.push({
      kind: 'box',
      centre: [0, (y0 + y1) / 2 - (depth / 2) * up[1], (z0 + z1) / 2 - (depth / 2) * up[2]],
      size: [w, depth, len],
      axes: [[1, 0, 0], up, along],
    });
  };
  ramp(SAGRATO_END, STEPS_END, 0, STEPS_FOOT);
  ramp(STEPS_END, RETTA_END, STEPS_FOOT, SQ);
  for (const s of [-1, 1]) shapes.push(boxShape([s * 24 - 1.6, STEPS_FOOT - 0.5, 174.4], [s * 24 + 1.6, STEPS_FOOT + 9.95, 177.6]));
  return p;
}

/** The two straight corridors from the facade to the colonnade, stepping down with the piazza. */
function corridors(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const C = CORRIDOR;
  const segs = 6;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  for (const s of [-1, 1]) {
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const z0 = lerp(C.z0, C.z1, t0);
      const z1 = lerp(C.z0, C.z1, t1);
      const top = ground((z0 + z1) / 2) + CORRIDOR_TOP;
      const ring: XZ[] = [
        [s * lerp(C.inner0, C.inner1, t0), z0],
        [s * lerp(C.inner0, C.inner1, t1), z1],
        [s * lerp(C.outer0, C.outer1, t1), z1],
        [s * lerp(C.outer0, C.outer1, t0), z0],
      ];
      const block = splitUp(extrude(ring, SQ - 1, top - BALUSTRADE));
      put(p, 'travertine', block.side);
      put(p, 'roof', block.up);
      put(p, 'travertineDark', extrude(offsetRing(ring, 0.5), top - BALUSTRADE - 2.2, top - BALUSTRADE));
      // Inner face: pilasters and windows, and the balustrade with statues.
      const inner: XZ[] = [ring[0], ring[1]];
      const dir = s > 0 ? [...inner].reverse() : [...inner];
      const g = ground((z0 + z1) / 2);
      const dress = dressFacade(dir, {
        top: top - BALUSTRADE - 2.2,
        base: SQ - 1,
        bay: 4.9,
        buttressWidth: 1.2,
        buttressDepth: 0.45,
        windows: [[g + 4, g + 9.5]],
        windowFrac: 0.4,
        minEdge: 4,
        closed: false,
      });
      put(p, 'travertine', dress.stone);
      put(p, 'shadow', dress.glass);
      const outer: XZ[] = s > 0 ? [ring[3], ring[2]] : [ring[2], ring[3]];
      const back = dressFacade(outer, { top: top - BALUSTRADE - 2.2, base: SQ - 1, bay: 4.9, buttressWidth: 1.0, buttressDepth: 0.3, windows: [[g + 4, g + 8.5]], windowFrac: 0.35, minEdge: 4, closed: false });
      put(p, 'travertine', back.stone);
      put(p, 'shadow', back.glass);
      const bal = extrude(offsetRing(ring, 0.1), top - BALUSTRADE, top);
      put(p, 'travertineDark', bal);
      const n = 4;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const zz = lerp(z0, z1, u);
        const xx = s * (lerp(C.inner0, C.inner1, lerp(t0, t1, u)) + 0.8);
        put(p, 'statue', figure([xx, top, zz], SAINT, 0.42));
      }
      shapes.push(beamShape([s * lerp((C.inner0 + C.outer0) / 2, (C.inner1 + C.outer1) / 2, t0), (SQ - 1 + top) / 2, z0], [s * lerp((C.inner0 + C.outer0) / 2, (C.inner1 + C.outer1) / 2, t1), (SQ - 1 + top) / 2, z1], C.outer0 - C.inner0 + 0.6, top - SQ + 1));
    }
  }
  return p;
}

/** One arm of the colonnade (side +1 north, -1 south), on the square. */
function colonnadeArm(side: number, shapes: CollisionShape[]): { parts: Parts; columns: Soup } {
  const p: Parts = {};
  const cx = side * ARC_X;
  const n = 48;
  // Angles measured from the outward axis of the arm (+X for the north arm), toward +Z.
  const at = (r: number, deg: number): [number, number] => {
    const t = (deg * Math.PI) / 180;
    return [cx + side * r * Math.cos(t), OBELISK_Z + r * Math.sin(t)];
  };
  const sector = (r0: number, r1: number, a0: number, a1: number, segs: number): [number, number][] => {
    const outer = Array.from({ length: segs + 1 }, (_, i) => at(r1, a0 + ((a1 - a0) * i) / segs));
    const inner = Array.from({ length: segs + 1 }, (_, i) => at(r0, a1 - ((a1 - a0) * i) / segs));
    return [...outer, ...inner];
  };
  const from = ARM_FROM - PAVILION;
  const to = ARM_TO + PAVILION;
  // Stylobate in two steps.
  put(p, 'travertineDark', extrude(sector(ARM_IN - 1.0, ARM_OUT + 1.0, from - 0.5, to + 0.5, n), SQ - 1.5, SQ + 0.25));
  put(p, 'travertine', extrude(sector(ARM_IN - 0.4, ARM_OUT + 0.4, from, to, n), SQ + 0.25, SQ + COLONNADE_BASE));
  // Four rows of columns.
  const cols = new Soup();
  for (const r of ROWS) {
    for (let k = 0; k < COLUMNS_PER_ROW; k++) {
      const a = ARM_FROM + ((ARM_TO - ARM_FROM) * k) / (COLUMNS_PER_ROW - 1);
      const [x, z] = at(r, a);
      const y0 = SQ + COLONNADE_BASE;
      cols.append(tube([x, y0, z], [x, y0 + COLONNADE_COLUMN, z], 0.8, 0.68, { segments: 6, capStart: false, capEnd: false }));
    }
  }
  // Entablature over the columns, the roof, the balustrades (statues on the inner one).
  const yE = SQ + COLONNADE_BASE + COLONNADE_COLUMN;
  const ent = splitUp(extrude(sector(ARM_IN, ARM_OUT, ARM_FROM - 1, ARM_TO + 1, n), yE, SQ + COLONNADE_CORNICE));
  put(p, 'travertine', ent.side);
  put(p, 'roof', ent.up);
  put(p, 'travertineDark', extrude(sector(ARM_IN - 0.5, ARM_OUT + 0.5, ARM_FROM - 1, ARM_TO + 1, n), SQ + COLONNADE_CORNICE - 0.9, SQ + COLONNADE_CORNICE - 0.2));
  for (const [r0, r1] of [
    [ARM_IN, ARM_IN + 0.8],
    [ARM_OUT - 0.8, ARM_OUT],
  ]) {
    put(p, 'travertineDark', extrude(sector(r0, r1, from, to, n), SQ + COLONNADE_CORNICE, SQ + COLONNADE_CORNICE + BALUSTRADE));
  }
  const saints = 46;
  for (let k = 0; k < saints; k++) {
    const a = from + 1 + ((to - from - 2) * k) / (saints - 1);
    const [x, z] = at(ARM_IN + 0.4, a);
    put(p, 'statue', figure([x, SQ + COLONNADE_CORNICE + BALUSTRADE, z], SAINT, 0.42));
  }
  // End pavilions and the central one: solid with pilasters and a pediment toward the square.
  for (const [a0, a1] of [
    [from, ARM_FROM],
    [ARM_TO, to],
  ]) {
    const block = splitUp(extrude(sector(ARM_IN - 0.4, ARM_OUT + 0.4, a0, a1, 4), SQ, SQ + COLONNADE_CORNICE));
    put(p, 'travertine', block.side);
    put(p, 'roof', block.up);
    const mid = (a0 + a1) / 2;
    for (const [r, facing] of [
      [ARM_IN - 0.4, 1],
      [ARM_OUT + 0.4, -1],
    ]) {
      const [x, z] = at(r, mid);
      const t = (mid * Math.PI) / 180;
      // Local +Z of the frame toward the square (inner face) or away from it (outer face).
      const out: XZ = [-side * Math.cos(t) * facing, -Math.sin(t) * facing];
      const bearing = (Math.atan2(-out[0], out[1]) * 180) / Math.PI;
      const f = new Frame(x, z, bearing);
      const hw = Math.min(5.5, r * Math.sin(((a1 - a0) * Math.PI) / 360) - 0.3);
      put(p, 'shadow', f.place(box([-2.2, SQ, -0.05], [2.2, SQ + 9, 0.06])));
      put(p, 'travertineDark', f.place(slabXY([[-hw, SQ + COLONNADE_CORNICE], [hw, SQ + COLONNADE_CORNICE], [0, SQ + COLONNADE_CORNICE + 2.8]], -0.3, 0.6)));
      for (const px of [-hw + 0.9, hw - 0.9]) put(p, 'travertine', f.place(box([px - 0.7, SQ, -0.1], [px + 0.7, SQ + COLONNADE_CORNICE - 1, 0.5])));
    }
  }
  {
    const [x, z] = at(ARM_IN - 0.2, 0);
    const f = new Frame(x, z, side > 0 ? 90 : -90);
    put(p, 'travertineDark', f.place(slabXY([[-6, SQ + COLONNADE_CORNICE], [6, SQ + COLONNADE_CORNICE], [0, SQ + COLONNADE_CORNICE + 3.2]], -0.4, 0.4)));
  }
  // Collision: chords of the arc.
  const chords = 14;
  for (let i = 0; i < chords; i++) {
    const a0 = from + ((to - from) * i) / chords;
    const a1 = from + ((to - from) * (i + 1)) / chords;
    const pa = at((ARM_IN + ARM_OUT) / 2, a0);
    const pb = at((ARM_IN + ARM_OUT) / 2, a1);
    const yc = (SQ - 1.5 + SQ + COLONNADE_CORNICE + BALUSTRADE) / 2;
    shapes.push(beamShape([pa[0], yc, pa[1]], [pb[0], yc, pb[1]], ARM_OUT - ARM_IN + 1.2, COLONNADE_CORNICE + BALUSTRADE + 1.5, undefined, undefined, 0.6));
  }
  return { parts: p, columns: cols };
}

/** The Vatican obelisk on its pedestal and lions, and the two fountains. */
function obelisk(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const z = OBELISK_Z;
  const y = SQ;
  put(p, 'travertineDark', box([-5.4, y, z - 5.4], [5.4, y + 0.5, z + 5.4]));
  put(p, 'travertine', box([-4.6, y + 0.5, z - 4.6], [4.6, y + 1.3, z + 4.6]));
  put(p, 'granite', box([-3.1, y + 1.3, z - 3.1], [3.1, y + 6.6, z + 3.1]));
  put(p, 'travertine', box([-3.5, y + 6.6, z - 3.5], [3.5, y + 7.6, z + 3.5]));
  put(p, 'bronze', box([-2.6, y + 7.6, z - 2.6], [2.6, y + 9.0, z + 2.6]));
  const shaft = 25.5;
  const b0 = y + 9.0;
  put(p, 'granite', extrude(regularPolygon(0, z, 1.3 * Math.SQRT2, 4, 45), b0, b0 + shaft, [], 0.68));
  const top = b0 + shaft;
  put(p, 'granite', extrude(regularPolygon(0, z, 0.88 * Math.SQRT2, 4, 45), top, top + 1.1, [], 0));
  put(p, 'bronze', tube([0, top + 1.0, z], [0, top + 3.0, z], 0.35, 0.25, { segments: 6 }));
  put(p, 'bronze', box([-0.6, top + 2.6, z - 0.6], [0.6, top + 3.6, z + 0.6]));
  put(p, 'bronze', box([-0.09, top + 3.6, z - 0.09], [0.09, y + 41, z + 0.09]));
  put(p, 'bronze', box([-0.6, y + 39.6, z - 0.09], [0.6, y + 39.85, z + 0.09]));
  shapes.push(boxShape([-5.4, y, z - 5.4], [5.4, y + 9, z + 5.4]));
  shapes.push({ kind: 'frustum', base: [0, b0, z], height: shaft + 1.1, radiusBottom: 1.85, radiusTop: 0.6 });
  shapes.push({ kind: 'cylinder', base: [0, top + 1.1, z], radius: 0.6, height: y + 41 - top - 1.1 });
  // Fountains (Maderno's to the north, Bernini's copy to the south) on the cross axis.
  for (const s of [-1, 1]) {
    const fx = s * 58.5;
    put(p, 'travertine', extrude(regularPolygon(fx, z, 9.4, 24), y, y + 0.9, [regularPolygon(fx, z, 8.8, 24)]));
    put(p, 'water', extrude(regularPolygon(fx, z, 8.8, 24), y, y + 0.55));
    put(p, 'travertine', revolve([[y, 1.2], [y + 3.4, 0.8], [y + 3.6, 3.4], [y + 4.6, 3.8], [y + 4.6, 0]], [fx, 0, z], [0, 1, 0], 16));
    put(p, 'water', revolve([[y + 4.6, 3.8], [y + 5.4, 3.0], [y + 6.6, 1.4], [y + 7.8, 0.2], [y + 7.8, 0]], [fx, 0, z], [0, 1, 0], 16));
    shapes.push({ kind: 'cylinder', base: [fx, y, z], radius: 9.4, height: 0.9 });
    shapes.push({ kind: 'cylinder', base: [fx, y, z], radius: 3.8, height: 7.8 });
  }
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('st-peters-basilica', PALETTE);
  const shapes: CollisionShape[] = [];
  const basilica = model.node('basilica', [0, 20, 0]);
  model.add(model.node('body', [0, 20, 0], basilica), mats(body(shapes)), 35);
  model.add(model.node('roofs', [0, 50, 0], basilica), mats(roofs(shapes)), 35);
  model.add(model.node('drum', [0, 60, 0], basilica), mats(drum(shapes)), 35);
  model.add(model.node('dome', [0, 100, 0], basilica), mats(dome(shapes)), 35);
  model.add(model.node('minor-domes', [0, 55, 0], basilica), mats(minorDomes(shapes)), 35);
  model.add(model.node('facade', [0, 20, 128], basilica), mats(facade(shapes)), 35);
  model.add(model.node('facade-statues', [0, 48, 132], basilica), mats(facadeStatues(shapes)), 35);
  model.add(model.node('sagrato', [0, -5, 190]), mats(sagrato(shapes)), 35);
  model.add(model.node('corridors', [0, 0, 180]), mats(corridors(shapes)), 35);
  const square = model.node('square', [0, SQ, OBELISK_Z]);
  for (const [side, name] of [
    [1, 'north'],
    [-1, 'south'],
  ] as const) {
    const arm = colonnadeArm(side, shapes);
    const node = model.node(`${name}-colonnade`, [side * (ARC_X + 75), SQ, OBELISK_Z], square);
    model.add(node, mats(arm.parts), 35);
    model.add(model.node(`${name}-columns`, [side * (ARC_X + 77), SQ + 6, OBELISK_Z], node), { travertine: arm.columns }, 50);
  }
  model.add(model.node('obelisk', [0, SQ, OBELISK_Z], square), mats(obelisk(shapes)), 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Outline of the oval with the colonnade arms, from the arcs about the two centres. */
function ovalOutline(r: number, a: number): [number, number][] {
  const north = arc(ARC_X, OBELISK_Z, r, -a, a, 16);
  const south = arc(-ARC_X, OBELISK_Z, r, 180 - a, 180 + a, 16);
  return [...north, ...south];
}

/** Ring sector of a colonnade arm (exclusion). */
function armOutline(side: number): [number, number][] {
  const cx = side * ARC_X;
  const a = ARM_TO + PAVILION + 2;
  const out = Array.from({ length: 13 }, (_, i): [number, number] => {
    const t = ((-a + (2 * a * i) / 12) * Math.PI) / 180;
    return [cx + side * (ARM_OUT + 3) * Math.cos(t), OBELISK_Z + (ARM_OUT + 3) * Math.sin(t)];
  });
  const inn = Array.from({ length: 13 }, (_, i): [number, number] => {
    const t = ((a - (2 * a * i) / 12) * Math.PI) / 180;
    return [cx + side * (ARM_IN - 3) * Math.cos(t), OBELISK_Z + (ARM_IN - 3) * Math.sin(t)];
  });
  return [...out, ...inn];
}

function corridorOutline(side: number, grow: number): [number, number][] {
  const C = CORRIDOR;
  return [
    [side * (C.inner0 - grow), C.z0 - grow],
    [side * (C.inner1 - grow), C.z1 + grow],
    [side * (C.outer1 + grow), C.z1 + grow],
    [side * (C.outer0 + grow), C.z0 - grow],
  ];
}

const BASILICA_ZONE: [number, number][] = (() => {
  const ring = offsetRing(BODY, 4);
  // Add the facade and the sagrato in front of it: replace the front edge with a rectangle.
  const back = ring.filter(([, z]) => z < FACADE_BACK - 2);
  return [...back, [FACADE_HALF + 4, FACADE_BACK - 2], [FACADE_HALF + 4, SAGRATO_END], [-FACADE_HALF - 4, SAGRATO_END], [-FACADE_HALF - 4, FACADE_BACK - 2]];
})();

const terrain: LandmarkTerrainZone[] = [
  // The elevation data is a surface model: it holds the basilica as a 60 m mound and the
  // Apostolic Palace's bulk over the north side of the piazza. The floor of the basilica and
  // its sagrato are level, at the height of the data's slope at the foot of the steps (36 m,
  // south side of the piazza retta, clear of buildings) plus the five metres of the steps.
  { shape: { kind: 'polygon', points: BASILICA_ZONE }, mode: 'flatten', heightMslM: FLOOR_MSL, blendM: 15 },
  // Under the sloping piazza retta (modelled, with its steps) and its corridors: below the paving.
  {
    shape: {
      kind: 'polygon',
      points: [
        [CORRIDOR.outer0 + 1, SAGRATO_END],
        [CORRIDOR.outer1 + 1, RETTA_END],
        [-CORRIDOR.outer1 - 1, RETTA_END],
        [-CORRIDOR.outer0 - 1, SAGRATO_END],
      ],
    },
    mode: 'flatten',
    heightMslM: SQUARE_MSL - 0.5,
    blendM: 0,
  },
  // The oval: level at the height of the data at the obelisk (28 m). The data around it is
  // noisy by several metres (the colonnade, crowds and stands blurred into the 30 m surface).
  { shape: { kind: 'polygon', points: ovalOutline(ARM_OUT + 3, 68) }, mode: 'flatten', heightMslM: SQUARE_MSL, blendM: 35 },
];

const dimensions: PublishedDimension[] = [
  { what: 'height from the floor of the basilica to the top of the cross on the dome (136.57 m)', valueM: 136.57, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'dome' }, source: WIKI },
  { what: "width of Maderno's facade (114.69 m)", valueM: 114.69, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'facade' }, source: WIKI },
  { what: 'height of the facade (45.55 m), without the statues and clocks', valueM: 45.55, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'facade' }, source: WIKI },
  { what: 'external diameter of the dome at the drum (58.90 m)', valueM: 58.9, toleranceM: 1, measure: { kind: 'extent', axis: 'x', node: 'drum' }, source: VATICAN_DOME },
  { what: 'length of the basilica (220 m), west apse to the facade columns', valueM: 220, toleranceM: 3, measure: { kind: 'extent', axis: 'z', node: 'basilica' }, source: WIKI },
  { what: 'height of the columns of the colonnade (13 m)', valueM: 13, toleranceM: 0.3, measure: { kind: 'extent', axis: 'y', node: 'north-columns' }, source: VATICAN_COLONNADE },
  { what: 'height of the obelisk with its pedestal and cross (41 m)', valueM: 41, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'obelisk' }, source: WIKI_SQUARE },
];

const definition: LandmarkDefinition = {
  id: 'st-peters-basilica',
  anchor: { latDeg: 41.902173, lonDeg: 12.4533862 },
  anchorNote:
    'Centre of the dome (OpenStreetMap outline of the dome and drum), 42.7 m west of the list coordinate; the square and the obelisk are 322.7 m east of it along the axis.',
  headingDeg: 88.4,
  headingNote: 'Bearing from the centre of the dome to the Vatican obelisk (OpenStreetMap), the axis of the basilica and the square.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: BASILICA_ZONE },
    { kind: 'polygon', points: corridorOutline(1, 2) },
    { kind: 'polygon', points: corridorOutline(-1, 2) },
    { kind: 'polygon', points: armOutline(1) },
    { kind: 'polygon', points: armOutline(-1) },
    { kind: 'circle', centre: [0, OBELISK_Z], radiusM: 8 },
  ],
  terrain,
  placement: {
    // On the levelled floor of the basilica (first terrain zone).
    samples: [
      [0, -70],
      [70, 0],
      [-70, 0],
      [0, 100],
      [30, 140],
      [-30, 140],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'St. Peter\'s Basilica (Wikipedia): facade 114.69 x 45.55 m, 136.57 m from the floor to the cross, length 220 m, sixteen pairs of drum columns', url: WIKI },
    { label: 'Vatican: Dome and lantern (external diameter 58.90 m, ball 2.50 m, cross 3.33 m)', url: VATICAN_DOME },
    { label: 'Vatican: Colonnade and statues of the saints (284 columns in four rows, 13 m, 16.77 m deep, 140 statues of 3.10 m)', url: VATICAN_COLONNADE },
    { label: "St. Peter's Square (Wikipedia): the oval, the obelisk (25.5 m shaft, 41 m with the cross), the fountains", url: WIKI_SQUARE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outlines of the basilica, dome, minor domes, facade columns, corridors and colonnade', url: OSM },
  ],
  dimensions,
};

export default definition;
