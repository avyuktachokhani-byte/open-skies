/**
 * Burj Khalifa, Dubai (2010): the world's tallest building, 828 m to the top of its spire.
 * A buttressed core with three wings in a Y ("tripartite") plan; each wing steps back in turn
 * as the tower rises, so the setbacks spiral up the tower (wing A, then B, then C, ...) until
 * only the core remains, which narrows through the glass-clad crown into the steel pinnacle.
 * Silver-blue reflective glass with vertical stainless-steel fins; a low podium at the foot.
 *
 * Model frame: origin at the centre of the core (the spire) on the ground, +Z along wing A
 * (true bearing 305.7 degrees, north-west); wing B is 120 degrees clockwise of it (east-north-
 * east), wing C 240 degrees (south). Wing tips and setback heights are the OpenStreetMap
 * building parts of the tower (one part per setback); the plan of a wing (half-width 11.5 m,
 * pointed nose about 10.5 m long) is measured on the same parts.
 */
import { Model } from '../../lib/model';
import { extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import type { CollisionShape, LandmarkDefinition, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  /** Reflective silver-blue glazing. */
  glass: { color: '#adbfce', metallic: 0.1, roughness: 0.3 },
  /** Stainless-steel fins and spandrels. */
  fin: { color: '#e2e6e9', metallic: 0.2, roughness: 0.35 },
  /** Setback terraces and roofs. */
  roof: { color: '#c3c6c8', metallic: 0.1, roughness: 0.7 },
  podium: { color: '#7f909e', metallic: 0.1, roughness: 0.35 },
  steel: { color: '#cfd3d6', metallic: 0.55, roughness: 0.3 },
};

const WIKI = 'https://en.wikipedia.org/wiki/Burj_Khalifa';
const CTBUH = 'https://www.skyscrapercenter.com/building/burj-khalifa/3';
const OSM = 'https://www.openstreetmap.org/#map=18/25.19722/55.27416';

/** Architectural height (top of the spire). */
const TIP = 828;
/** Top of the glass cladding around the pinnacle ("roof" in the Wikipedia infobox). */
const CLADDING_TOP = 739.4;
/** Highest occupied floor. */
const TOP_FLOOR = 585.4;

/** Local bearing of the three wings, degrees clockwise from +Z seen from above. */
const WING_BEARINGS = [0, 120, 240] as const;

/**
 * Wing tips per wing: [height of the top of the step, distance of the tip from the core centre].
 * From the OpenStreetMap parts (35 m: all three tips; then one wing at a time); above the last
 * wing setback the stub of the wing around the core (17 m) until the crown.
 */
const WING_STEPS: readonly (readonly (readonly [number, number])[])[] = [
  [
    [35, 62.9],
    [70, 52.4],
    [160, 43.2],
    [270, 34.7],
    [405, 25.4],
    [TOP_FLOOR, 17],
  ],
  [
    [35, 63.6],
    [105, 53.0],
    [200, 43.8],
    [315, 35.6],
    [460, 26.1],
    [TOP_FLOOR, 17],
  ],
  [
    [35, 62.2],
    [130, 51.9],
    [235, 42.7],
    [360, 34.5],
    [520, 25.3],
    [TOP_FLOOR, 17],
  ],
];

/**
 * The crown above the top floor: the core's three stubs step back in turn (OpenStreetMap parts
 * at 605, 625 and 645 m), then all together at 660, 680, 700 and 710 m.
 * [top, tip A, tip B, tip C, half-width].
 */
const CROWN: readonly (readonly [number, number, number, number, number])[] = [
  [605, 16, 16, 16, 10.5],
  [625, 16, 13, 16, 9.5],
  [645, 16, 13, 13, 9.5],
  [660, 13, 13, 13, 9.0],
  [680, 11, 11, 11, 7.5],
  [700, 9, 9, 9, 6.0],
  [710, 7, 7, 7, 4.8],
];

const HALF_WIDTH = 11.5;
const NOSE = 10.5;

function dir(bearingDeg: number): [number, number] {
  const b = (bearingDeg * Math.PI) / 180;
  return [-Math.sin(b), Math.cos(b)];
}

/** Model (x, z) of the point `a` along wing `bearing` and `c` to its left. */
function wingPoint(bearingDeg: number, a: number, c: number): [number, number] {
  const [dx, dz] = dir(bearingDeg);
  // Left of the wing axis: the axis turned 90 degrees counter-clockwise seen from above.
  const [lx, lz] = dir(bearingDeg - 90);
  return [dx * a + lx * c, dz * a + lz * c];
}

interface PlanSpec {
  tips: readonly [number, number, number];
  halfWidth: number;
  /** Distance of the re-entrant corners between wings from the centre (filled corners > 1.155 halfWidth). */
  corner: number;
}

/** Shoulder: where the straight side of a wing starts, coming from the corner. */
function shoulder(p: PlanSpec): number {
  const ca = p.corner * 0.5;
  const cc = p.corner * Math.sin(Math.PI / 3);
  return ca + Math.max(0.5, cc - p.halfWidth);
}

function noseLength(p: PlanSpec, tip: number): number {
  return Math.max(1.5, Math.min(NOSE, tip - shoulder(p) - 0.5));
}

/** The nose profile: half-width at fraction s of the nose length back from the tip (0 = tip). */
function noseWidth(halfWidth: number, s: number): number {
  return halfWidth * (1 - Math.pow(1 - s, 1.8));
}

const NOSE_STEPS = 6;

/** Outline of one Y plan, clockwise seen from above (wing A, B, C), without repeated points. */
function plan(p: PlanSpec): [number, number][] {
  const out: [number, number][] = [];
  WING_BEARINGS.forEach((bearing, i) => {
    const tip = p.tips[i];
    const w = p.halfWidth;
    const aS = shoulder(p);
    const n = noseLength(p, tip);
    // Corner between the previous wing and this one (60 degrees counter-clockwise of the axis).
    out.push(wingPoint(bearing, p.corner * 0.5, p.corner * Math.sin(Math.PI / 3)));
    out.push(wingPoint(bearing, aS, w));
    out.push(wingPoint(bearing, tip - n, w));
    for (let k = NOSE_STEPS - 1; k >= 1; k--) {
      const s = k / NOSE_STEPS;
      out.push(wingPoint(bearing, tip - n * s, noseWidth(w, s)));
    }
    out.push(wingPoint(bearing, tip, 0));
    for (let k = 1; k <= NOSE_STEPS - 1; k++) {
      const s = k / NOSE_STEPS;
      out.push(wingPoint(bearing, tip - n * s, -noseWidth(w, s)));
    }
    out.push(wingPoint(bearing, tip - n, -w));
    out.push(wingPoint(bearing, aS, -w));
  });
  return out;
}

/** Splits a soup into faces looking up (terraces) and the rest. */
function splitUp(s: Soup): { up: Soup; side: Soup } {
  const up = new Soup();
  const side = new Soup();
  const d = s.data;
  for (let t = 0; t < d.length; t += 9) {
    const a: V3 = [d[t], d[t + 1], d[t + 2]];
    const b: V3 = [d[t + 3], d[t + 4], d[t + 5]];
    const c: V3 = [d[t + 6], d[t + 7], d[t + 8]];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    (len > 0 && ny / len > 0.9 ? up : side).tri(a, b, c);
  }
  return { up, side };
}

/**
 * A vertical fin standing on the outline at (x, z), sticking out `depth` along the outward
 * normal (nx, nz), `width` thick, from y0 to y1 (open at the bottom).
 */
function fin(x: number, z: number, nx: number, nz: number, y0: number, y1: number, width: number, depth: number): Soup {
  const tx = -nz;
  const tz = nx;
  const hw = width / 2;
  const corners: [number, number][] = [
    [x - tx * hw - nx * 0.05, z - tz * hw - nz * 0.05],
    [x + tx * hw - nx * 0.05, z + tz * hw - nz * 0.05],
    [x + tx * hw + nx * depth, z + tz * hw + nz * depth],
    [x - tx * hw + nx * depth, z - tz * hw + nz * depth],
  ];
  const s = new Soup();
  for (let i = 0; i < 4; i++) {
    const p = corners[i];
    const q = corners[(i + 1) % 4];
    s.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]);
  }
  s.quad([corners[0][0], y1, corners[0][1]], [corners[1][0], y1, corners[1][1]], [corners[2][0], y1, corners[2][1]], [corners[3][0], y1, corners[3][1]]);
  return s.orientOutward();
}

/** Tip of wing `i` at height y within the wing stack (below the top floor). */
function tipAt(i: number, y: number): number {
  for (const [top, tip] of WING_STEPS[i]) if (y < top) return tip;
  return WING_STEPS[i][WING_STEPS[i].length - 1][1];
}

/** Corner distance in the wing stack: the re-entrant corners are filled out to 16 m up to 545-580 m. */
const STACK_CORNER = 16;

interface Band {
  y0: number;
  y1: number;
  spec: PlanSpec;
}

function bands(): Band[] {
  const cuts = new Set<number>([-5]);
  for (const steps of WING_STEPS) for (const [top] of steps) cuts.add(top);
  const ys = [...cuts].sort((a, b) => a - b);
  const out: Band[] = [];
  for (let k = 0; k + 1 < ys.length; k++) {
    const mid = (ys[k] + ys[k + 1]) / 2;
    const corner = mid < 545 ? STACK_CORNER : HALF_WIDTH / Math.sin(Math.PI / 3) + 0.5;
    out.push({ y0: ys[k], y1: ys[k + 1], spec: { tips: [tipAt(0, mid), tipAt(1, mid), tipAt(2, mid)], halfWidth: HALF_WIDTH, corner } });
  }
  let y0 = TOP_FLOOR;
  for (const [top, a, b, c, w] of CROWN) {
    out.push({ y0, y1: top, spec: { tips: [a, b, c], halfWidth: w, corner: w / Math.sin(Math.PI / 3) + 0.3 } });
    y0 = top;
  }
  return out;
}

const FIN_WIDTH = 0.45;
const FIN_DEPTH = 0.75;
const SIDE_FIN_SPACING = 4.2;

/** Fins on the noses (per wing step) and along the straight sides of the wings. */
function wingFins(list: readonly Band[], into: Soup): void {
  WING_BEARINGS.forEach((bearing, i) => {
    // Runs of bands in which this wing keeps the same tip, half-width and corner.
    let k = 0;
    while (k < list.length) {
      const first = list[k];
      let last = k;
      while (
        last + 1 < list.length &&
        list[last + 1].spec.tips[i] === first.spec.tips[i] &&
        list[last + 1].spec.halfWidth === first.spec.halfWidth &&
        list[last + 1].spec.corner === first.spec.corner
      ) {
        last++;
      }
      const spec = first.spec;
      const y0 = first.y0;
      const y1 = list[last].y1;
      const tip = spec.tips[i];
      const w = spec.halfWidth;
      const n = noseLength(spec, tip);
      // Nose fins, at the outline points of the nose (including the tip).
      for (let j = -(NOSE_STEPS - 1); j <= NOSE_STEPS - 1; j++) {
        const s = Math.abs(j) / NOSE_STEPS;
        const c = Math.sign(j) * noseWidth(w, s);
        const [x, z] = wingPoint(bearing, tip - n * s, c);
        // Outward normal of the nose there (finite difference along the profile).
        const ds = 0.02;
        const s2 = Math.min(1, s + ds);
        const [xa, za] = wingPoint(bearing, tip - n * s2, (j === 0 ? 1 : Math.sign(j)) * noseWidth(w, s2));
        let nx: number;
        let nz: number;
        if (j === 0) {
          [nx, nz] = dir(bearing);
        } else {
          const tx = x - xa;
          const tz = z - za;
          const len = Math.hypot(tx, tz);
          // Turn the tangent (pointing toward the tip) outward: to the left on the left side.
          const sign = j > 0 ? 1 : -1;
          [nx, nz] = [(sign * -tz) / len, (sign * tx) / len];
          const [ax, az] = dir(bearing);
          if (nx * ax + nz * az < -0.2) [nx, nz] = [-nx, -nz];
        }
        into.append(fin(x, z, nx, nz, y0, y1, FIN_WIDTH, FIN_DEPTH));
      }
      // Side fins on the straight part of both sides.
      const aS = shoulder(spec);
      for (let a = aS + 1.5; a < tip - n - 0.8; a += SIDE_FIN_SPACING) {
        for (const side of [1, -1]) {
          const [x, z] = wingPoint(bearing, a, side * w);
          const [lx, lz] = dir(bearing - 90);
          into.append(fin(x, z, lx * side, lz * side, y0, y1, FIN_WIDTH, FIN_DEPTH * 0.7));
        }
      }
      k = last + 1;
    }
  });
}

function wingPrism(bearing: number, tip: number, w: number, bottom: number, top: number, part?: string): PrismShape {
  const n = Math.min(NOSE, tip * 0.4);
  const pts: [number, number][] = [
    wingPoint(bearing, 0, w),
    wingPoint(bearing, tip - n, w),
    wingPoint(bearing, tip - n * 0.45, noseWidth(w, 0.45)),
    wingPoint(bearing, tip, 0),
    wingPoint(bearing, tip - n * 0.45, -noseWidth(w, 0.45)),
    wingPoint(bearing, tip - n, -w),
    wingPoint(bearing, 0, -w),
  ];
  const shape: PrismShape = { kind: 'prism', outline: pts, bottom, top };
  return part === undefined ? shape : { ...shape, part };
}

function hexagon(r: number, startDeg: number): [number, number][] {
  return Array.from({ length: 6 }, (_, k) => {
    const [x, z] = dir(startDeg + k * 60);
    return [x * r, z * r] as [number, number];
  });
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('burj-khalifa', PALETTE);
  const shapes: CollisionShape[] = [];
  const list = bands();
  const stack = list.filter((b) => b.y1 <= TOP_FLOOR + 1e-6);
  const crown = list.filter((b) => b.y0 >= TOP_FLOOR - 1e-6);

  // The tower up to the top floor.
  const towerGlass = new Soup();
  const towerRoof = new Soup();
  for (const b of stack) {
    const { up, side } = splitUp(extrude(plan(b.spec), b.y0, b.y1));
    towerGlass.append(side);
    towerRoof.append(up);
  }
  const towerFins = new Soup();
  wingFins(stack, towerFins);
  const tower = model.node('tower', [0, 0, 0]);
  model.add(tower, { glass: towerGlass, roof: towerRoof }, 35);
  model.add(tower, { fin: towerFins }, 35);

  // Podium at the foot: a band about 4.5 m round the wings, 15 m high (OpenStreetMap).
  const podiumSpec: PlanSpec = { tips: [62.9 + 4.5, 63.6 + 4.5, 62.2 + 4.5], halfWidth: HALF_WIDTH + 4.5, corner: STACK_CORNER + 6 };
  const podium = splitUp(extrude(plan(podiumSpec), -5, 15));
  model.add(model.node('podium', [0, 0, 0]), { podium: podium.side, roof: podium.up }, 35);

  // The crown above the top floor and the pinnacle.
  const crownGlass = new Soup();
  const crownRoof = new Soup();
  for (const b of crown) {
    const { up, side } = splitUp(extrude(plan(b.spec), b.y0, b.y1));
    crownGlass.append(side);
    crownRoof.append(up);
  }
  const crownFins = new Soup();
  wingFins(crown, crownFins);
  // Clad pinnacle: the last Y tapering to the top of the cladding.
  const last = CROWN[CROWN.length - 1];
  const pinSpec: PlanSpec = { tips: [last[1], last[2], last[3]], halfWidth: last[4], corner: last[4] / Math.sin(Math.PI / 3) + 0.3 };
  crownGlass.append(extrude(plan(pinSpec), last[0], CLADDING_TOP, [], 0.3, [0, 0]));
  const spireNode = model.node('spire', [0, TOP_FLOOR, 0]);
  model.add(spireNode, { glass: crownGlass, roof: crownRoof }, 35);
  model.add(spireNode, { fin: crownFins }, 35);

  // The exposed steel pinnacle above the cladding, with its rings.
  const pipe = new Soup();
  pipe.append(tube([0, CLADDING_TOP, 0], [0, 790, 0], 1.25, 0.8, { segments: 10 }));
  pipe.append(tube([0, 790, 0], [0, TIP, 0], 0.8, 0.25, { segments: 10 }));
  for (const y of [748, 760, 772, 784, 796]) pipe.append(tube([0, y, 0], [0, y + 1.2, 0], 1.6, 1.6, { segments: 10 }));
  model.add(model.node('pinnacle', [0, CLADDING_TOP, 0], spireNode), { steel: pipe }, 40);

  // Collision: every wing step as a prism from the ground, the core, the crown and the spire.
  WING_BEARINGS.forEach((bearing, i) => {
    for (const [top, tip] of WING_STEPS[i]) shapes.push(wingPrism(bearing, tip, HALF_WIDTH, -5, top));
    shapes.push(wingPrism(bearing, 62.9 + 4.5, HALF_WIDTH + 4.5, -5, 15));
  });
  shapes.push({ kind: 'prism', outline: hexagon(STACK_CORNER, 60), bottom: -5, top: TOP_FLOOR });
  let y0 = TOP_FLOOR;
  for (const [top, a, b, c, w] of CROWN) {
    [a, b, c].forEach((tip, i) => shapes.push(wingPrism(WING_BEARINGS[i], tip, w, y0, top)));
    y0 = top;
  }
  shapes.push({ kind: 'frustum', base: [0, last[0], 0], height: CLADDING_TOP - last[0], radiusBottom: last[1], radiusTop: last[1] * 0.3 });
  shapes.push({ kind: 'cylinder', base: [0, CLADDING_TOP, 0], radius: 1.6, height: TIP - CLADDING_TOP });
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'architectural height (top of the spire)', valueM: TIP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'top of the cladding around the pinnacle (roof)', valueM: CLADDING_TOP, toleranceM: 1, measure: { kind: 'min', axis: 'y', node: 'pinnacle' }, source: WIKI },
  { what: 'highest occupied floor (top of the wing stack)', valueM: TOP_FLOOR, toleranceM: 1, measure: { kind: 'max', axis: 'y', node: 'tower' }, source: WIKI },
  { what: 'spire above the top floor', valueM: 242.6, toleranceM: 1, measure: { kind: 'extent', axis: 'y', node: 'spire' }, source: WIKI },
  {
    // The glass tips; the stainless-steel fins on the noses stand 0.75 m proud of them.
    what: 'across the tips of wings B and C (OpenStreetMap parts: 63.6 m and 62.2 m from the centre, 120 degrees apart)',
    valueM: (63.6 + 62.2) * Math.sin(Math.PI / 3),
    toleranceM: 2,
    measure: { kind: 'extent', axis: 'x', node: 'tower' },
    source: OSM,
  },
];

const definition: LandmarkDefinition = {
  id: 'burj-khalifa',
  anchor: { latDeg: 25.197218, lonDeg: 55.274156 },
  anchorNote:
    'Centre of the core under the spire: the 828 m spire part of the OpenStreetMap building, 24.6 m west and 2.0 m ' +
    'north of the list coordinate (which lies on the tower, in the north-west wing).',
  headingDeg: 305.7,
  headingNote:
    'The three wings point to true bearings 305.7, 65.7 and 185.7 degrees: the mean bearing of the centroids of the ' +
    'OpenStreetMap setback parts of each wing from the core centre (all within 1.5 degrees of 120-degree spacing).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'circle', centre: [0, 0], radiusM: 74 }],
  terrain: [
    // The elevation data around the tower is noisy (0-16 m within 150 m): the plaza is levelled
    // at the median of the ring the placement samples, 4.0 m above sea level.
    { shape: { kind: 'circle', centre: [0, 0], radiusM: 72 }, mode: 'flatten', heightMslM: 4.0, blendM: 30 },
  ],
  placement: {
    samples: Array.from({ length: 12 }, (_, k) => {
      const [x, z] = dir(k * 30);
      return [x * 60, z * 60] as [number, number];
    }),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Burj Khalifa (Wikipedia): 828 m architectural, roof 739.4 m, top floor 585.4 m, spire 242.6 m, 27 setbacks, Y plan', url: WIKI },
    { label: 'CTBUH Skyscraper Center: Burj Khalifa (height to architectural top 828 m)', url: CTBUH },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): building parts (setback heights, wing tips), position, orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
