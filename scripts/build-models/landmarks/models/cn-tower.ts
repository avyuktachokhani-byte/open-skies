/**
 * CN Tower, Toronto (1976). Slip-formed concrete communications and observation tower: a
 * hollow hexagonal core braced by three legs (a Y in plan) that taper up to the main pod; the
 * pod carries the white radome "doughnut" (338 m), the glass floor and outdoor terrace (342 m),
 * the LookOut level (346 m), the 360 Restaurant (351 m) and the EdgeWalk ledge (356 m) on its
 * roof; the slimmer core rises on to the SkyPod (446.5 m) and the roof of the concrete
 * (457.2 m), above which the steel antenna reaches 553.33 m.
 *
 * Model frame: +Z along the north-east leg (the three legs at 0, 120 and 240 degrees about the
 * vertical axis), origin on the ground at the centre of the core.
 */
import { pchip } from '../../lib/curve';
import { Model } from '../../lib/model';
import { box, cylinder, extrude, loft, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import type { CollisionShape, LandmarkDefinition, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  /** Board-formed concrete, light warm grey. */
  concrete: { color: '#cdc6bb', metallic: 0, roughness: 0.85 },
  concreteShade: { color: '#aaa398', metallic: 0, roughness: 0.88 },
  /** Glass-fronted elevators and the pods' window bands. */
  glass: { color: '#2f3c48', metallic: 0.55, roughness: 0.18 },
  /** The radome and the SkyPod's white cladding. */
  white: { color: '#eceae4', metallic: 0, roughness: 0.6 },
  /** Pod roofs and soffits, steel grey. */
  steel: { color: '#8e9297', metallic: 0.5, roughness: 0.45 },
  /** The antenna: painted steel and its fibreglass radomes. */
  antenna: { color: '#d9dadb', metallic: 0.4, roughness: 0.45 },
  beacon: { color: '#c8322b', metallic: 0.1, roughness: 0.5 },
};

const WIKI = 'https://en.wikipedia.org/wiki/CN_Tower';
const CN = 'https://www.cntower.ca/about-us/facts-and-figures';
const OSM = 'https://www.openstreetmap.org/#map=18/43.64259/-79.38709';

const TIP = 553.33;
const ROOF = 457.2;
const SKYPOD = 446.5;
/** The main pod: radome from 328 m, the window levels, the restaurant and the roof with the EdgeWalk. */
const POD_BOTTOM = 326;
const EDGEWALK = 356;

/** Heading of the north-east leg (OpenStreetMap: the legs point to 46.5, 166.7 and 286.8 degrees). */
const HEADING = 46.5;
/** Hexagonal core: circumradius 10.6 m, vertices at 30 + 60k degrees from +Z (OpenStreetMap). */
const CORE_R = 10.6;
const APOTHEM = CORE_R * Math.cos(Math.PI / 6);

/** A direction in the horizontal plane at `deg` clockwise (seen from above) from +Z. */
function dir(deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [-Math.sin(a), Math.cos(a)];
}

function hexagon(r: number): [number, number][] {
  return [30, 90, 150, 210, 270, 330].map((d) => {
    const [x, z] = dir(d);
    return [x * r, z * r];
  });
}

/** Leg reach (from the axis) and width across the tip, by height (OpenStreetMap legs at the ground: 29 m, 5.9 m). */
const LEG_Y = [-5, 0, 40, 100, 170, 240, 300, POD_BOTTOM - 2];
const reach = pchip(LEG_Y, [29.6, 29.0, 26.4, 22.9, 19.2, 15.8, 13.2, 12.0]);
const tipWidth = pchip(LEG_Y, [6.0, 5.9, 5.7, 5.4, 5.1, 4.8, 4.5, 4.4]);
/** Width where the leg meets the core face (OpenStreetMap 9.3 m). */
const ROOT_WIDTH = 9.3;

/** One leg's section at height y: a trapezoid from the core face out to the tip. */
function legRing(deg: number, y: number): V3[] {
  const [rx, rz] = dir(deg);
  const [ax, az] = dir(deg + 90);
  const pt = (radial: number, across: number): V3 => [rx * radial + ax * across, y, rz * radial + az * across];
  const r0 = APOTHEM - 0.5;
  const r1 = reach(y);
  const w1 = tipWidth(y) / 2;
  return [pt(r0, -ROOT_WIDTH / 2), pt(r1, -w1), pt(r1, w1), pt(r0, ROOT_WIDTH / 2)];
}

function legs(shapes: CollisionShape[]): { concrete: Soup; glass: Soup } {
  const concrete = new Soup();
  const glass = new Soup();
  const ys = [-5, 0, 20, 40, 70, 100, 135, 170, 205, 240, 270, 300, POD_BOTTOM - 2];
  for (const deg of [0, 120, 240]) {
    concrete.append(loft(ys.map((y) => legRing(deg, y)), { capStart: true, capEnd: true }));
    // Collision: prisms of the lower section of each band (the legs taper upward).
    for (let i = 1; i + 1 < ys.length; i += 2) {
      const ring = legRing(deg, ys[i - 1]);
      const prism: PrismShape = { kind: 'prism', outline: ring.map((p) => [p[0], p[2]]), bottom: ys[i - 1], top: ys[i + 1] };
      shapes.push(prism);
    }
  }
  // The glass-fronted elevators run up the three angles between the legs to the main pod.
  for (const deg of [60, 180, 300]) {
    const [rx, rz] = dir(deg);
    const [ax, az] = dir(deg + 90);
    const c: V3 = [rx * (APOTHEM + 0.25), 0, rz * (APOTHEM + 0.25)];
    const corner = (across: number, y: number, out: number): V3 => [c[0] + ax * across + rx * out, y, c[2] + az * across + rz * out];
    const s = new Soup();
    const y0 = 6;
    const y1 = POD_BOTTOM;
    for (const off of [-2.4, 2.4]) {
      // A shaft 3.4 m wide, 0.5 m proud of the core face.
      s.append(box([0, 0, 0], [1, 1, 1]).map(([u, v, w]) => corner(off + (u - 0.5) * 3.4, y0 + v * (y1 - y0), w * 0.5 - 0.3)).orientOutward());
    }
    glass.append(s);
  }
  return { concrete, glass };
}

function core(shapes: CollisionShape[]): { concrete: Soup; shade: Soup } {
  const concrete = new Soup();
  const shade = new Soup();
  // Hexagonal core from the foundation to the roof of the concrete, slightly slimmer above the main pod.
  concrete.append(extrude(hexagon(CORE_R), -5, POD_BOTTOM));
  concrete.append(extrude(hexagon(CORE_R * 0.92), POD_BOTTOM, SKYPOD - 6, [], 0.9, [0, 0]));
  shade.append(extrude(hexagon(CORE_R * 0.83), SKYPOD - 6, ROOF));
  shapes.push({ kind: 'prism', outline: hexagon(CORE_R), bottom: -5, top: POD_BOTTOM });
  shapes.push({ kind: 'prism', outline: hexagon(CORE_R * 0.92), bottom: POD_BOTTOM, top: ROOF });
  return { concrete, shade };
}

/** The main pod as revolved profiles: radome, window levels, restaurant, roof. */
function mainPod(shapes: CollisionShape[]): { white: Soup; glass: Soup; steel: Soup; concrete: Soup } {
  const at = (y: number) => y;
  const white = revolve(
    [
      [at(POD_BOTTOM), 0],
      [at(POD_BOTTOM), 11],
      [at(POD_BOTTOM + 2), 15.5],
      [at(330), 19.2],
      [at(333), 21.6],
      [at(336), 22.6],
      [at(338.4), 22.4],
      [at(338.4), 0],
    ],
    [0, 0, 0],
    [0, 1, 0],
    40,
  );
  // Glass floor / terrace level, then the LookOut level with its outward-leaning windows.
  const glass = revolve(
    [
      [at(338.4), 0],
      [at(338.4), 22.9],
      [at(341.8), 23.0],
      [at(342.3), 23.4],
      [at(347.5), 24.2],
      [at(348.2), 0],
    ],
    [0, 0, 0],
    [0, 1, 0],
    40,
  );
  const steel = new Soup();
  // Floor slab bands between the window levels.
  steel.append(cylinder([0, 341.8, 0], [0, 342.4, 0], 23.5, { segments: 40 }));
  steel.append(cylinder([0, 348.0, 0], [0, 349.4, 0], 24.3, { segments: 40 }));
  // The 360 Restaurant's window band and the roof with the EdgeWalk ledge.
  glass.append(cylinder([0, 349.4, 0], [0, 354.6, 0], 22.6, { segments: 40 }));
  steel.append(cylinder([0, 354.6, 0], [0, EDGEWALK, 0], 23.6, { segments: 40 }));
  steel.append(
    revolve(
      [
        [EDGEWALK, 0],
        [EDGEWALK, 21.2],
        [EDGEWALK + 2.5, 19.6],
        [EDGEWALK + 5.5, 15.5],
        [EDGEWALK + 7.2, 11.5],
        [EDGEWALK + 7.2, 0],
      ],
      [0, 0, 0],
      [0, 1, 0],
      40,
    ),
  );
  // The concrete collar where the core leaves the pod roof.
  const concrete = extrude(hexagon(CORE_R * 0.98), EDGEWALK + 7.2, EDGEWALK + 9.5);
  shapes.push({ kind: 'cylinder', base: [0, POD_BOTTOM, 0], radius: 22.8, height: 338.4 - POD_BOTTOM });
  shapes.push({ kind: 'cylinder', base: [0, 338.4, 0], radius: 24.3, height: EDGEWALK - 338.4 });
  shapes.push({ kind: 'frustum', base: [0, EDGEWALK, 0], height: 7.2, radiusBottom: 21.4, radiusTop: 11.5 });
  return { white, glass, steel, concrete };
}

function skyPod(shapes: CollisionShape[]): { white: Soup; glass: Soup } {
  const white = revolve(
    [
      [SKYPOD - 7, 0],
      [SKYPOD - 7, 8.6],
      [SKYPOD - 4, 11.2],
      [SKYPOD - 1.6, 11.6],
      [SKYPOD - 1.6, 0],
    ],
    [0, 0, 0],
    [0, 1, 0],
    32,
  );
  const glass = cylinder([0, SKYPOD - 1.6, 0], [0, SKYPOD + 3.2, 0], 11.3, { segments: 32 });
  white.append(
    revolve(
      [
        [SKYPOD + 3.2, 0],
        [SKYPOD + 3.2, 11.6],
        [SKYPOD + 6.5, 10.8],
        [ROOF - 0.6, 8.6],
        [ROOF, 6.5],
        [ROOF, 0],
      ],
      [0, 0, 0],
      [0, 1, 0],
      32,
    ),
  );
  shapes.push({ kind: 'cylinder', base: [0, SKYPOD - 7, 0], radius: 11.7, height: ROOF - SKYPOD + 7 });
  return { white, glass };
}

/** The steel antenna in tapering stages with its fibreglass radome sleeves; aviation beacon at the tip. */
function antenna(shapes: CollisionShape[]): { antenna: Soup; beacon: Soup } {
  const s = new Soup();
  const beacon = new Soup();
  const stages: [number, number, number][] = [
    [ROOF, 482, 4.4],
    [482, 506, 3.5],
    [506, 528, 2.6],
    [528, 543, 1.7],
    [543, TIP - 1.6, 0.9],
  ];
  for (const [y0, y1, r] of stages) {
    s.append(tube([0, y0, 0], [0, y1, 0], r, r * 0.92, { segments: 12 }));
    s.append(cylinder([0, y1 - 0.8, 0], [0, y1, 0], r + 0.3, { segments: 12 }));
  }
  beacon.append(tube([0, TIP - 1.6, 0], [0, TIP, 0], 0.55, 0.35, { segments: 8 }));
  shapes.push({ kind: 'frustum', base: [0, ROOF, 0], height: TIP - ROOF, radiusBottom: 4.7, radiusTop: 0.9 });
  return { antenna: s, beacon };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('cn-tower', PALETTE);
  const shapes: CollisionShape[] = [];
  const l = legs(shapes);
  model.add(model.node('legs', [0, 0, 0]), { concrete: l.concrete, glass: l.glass }, 35);
  const c = core(shapes);
  model.add(model.node('core', [0, 0, 0]), { concrete: c.concrete, concreteShade: c.shade }, 35);
  const p = mainPod(shapes);
  model.add(model.node('main-pod', [0, 340, 0]), { white: p.white, glass: p.glass, steel: p.steel, concrete: p.concrete }, 40);
  const sp = skyPod(shapes);
  model.add(model.node('skypod', [0, SKYPOD, 0]), { white: sp.white, glass: sp.glass }, 40);
  const a = antenna(shapes);
  model.add(model.node('antenna', [0, ROOF, 0]), { antenna: a.antenna, beacon: a.beacon }, 40);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const LEG_EXCLUSION: [number, number][] = (() => {
  // The Y footprint grown by 2 m: around the three leg tips and the core between them.
  const pts: [number, number][] = [];
  for (const deg of [0, 120, 240]) {
    for (const [r, off] of [
      [APOTHEM + 2, -60],
      [31.5, -12],
      [31.5, 12],
    ] as const) {
      const [x, z] = dir(deg + off);
      pts.push([x * r, z * r]);
    }
  }
  return pts;
})();

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the antenna', valueM: TIP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'roof (top of the concrete, above the SkyPod)', valueM: ROOF, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'skypod' }, source: WIKI },
  { what: 'antenna spire', valueM: 96.1, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'antenna' }, source: WIKI },
  { what: 'main pod diameter (OpenStreetMap 46.3 m)', valueM: 46.3, toleranceM: 2.5, measure: { kind: 'extent', axis: 'x', node: 'main-pod' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'cn-tower',
  anchor: { latDeg: 43.6425892, lonDeg: -79.3870864 },
  anchorNote:
    'Centre of the hexagonal core and of the pods from the OpenStreetMap building parts (core way 2882734612, pods ' +
    '2882737932 / 2882737952), 1.1 m east and 1.2 m south of the list coordinate.',
  headingDeg: HEADING,
  headingNote:
    'OpenStreetMap legs (way 2882734580) point to 46.5, 166.7 and 286.8 degrees from the centre; +Z is the ' +
    'north-east leg.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: LEG_EXCLUSION }, { kind: 'circle', centre: [0, 0], radiusM: 25 }],
  placement: {
    // Around the base, outside the podium's mound in the elevation data (80-90 m above sea level).
    samples: [0, 60, 120, 180, 240, 300].map((d) => {
      const [x, z] = dir(d);
      return [x * 42, z * 42] as [number, number];
    }),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'CN Tower (Wikipedia): 553.3 m, roof 457.2 m, SkyPod 446.5 m, main pod levels 338-356 m, antenna 96.1 m', url: WIKI },
    { label: 'CN Tower: facts and figures (EdgeWalk at 356 m, LookOut 346 m, glass floor 342 m)', url: CN },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): legs, core, pods and antenna parts with heights', url: OSM },
  ],
  dimensions,
};

export default definition;
