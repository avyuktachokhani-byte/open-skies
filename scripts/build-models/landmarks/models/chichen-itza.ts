/**
 * Chichen Itza, Yucatan: the Great Plaza of the Maya-Toltec city. El Castillo (the Temple of
 * Kukulcan): nine stepped terraces on a 55.3 m square base, 24 m to the top platform and 30 m
 * to the top of the temple, four stairs of 91 steps, the serpent heads at the foot of the north
 * stair, the terraces faced with a sloping base and a panelled band. Around the plaza: the
 * Temple of the Warriors with the colonnade in front of it, the Temple of the Big Tables, the
 * Platform of Venus, the Platform of the Eagles and Jaguars, the Tzompantli (skull platform)
 * and the Great Ball Court (two 95 m platforms 8 m high with their stone rings, the Temple of
 * the Jaguars, the North and South Temples).
 *
 * Model frame: El Castillo's sides are axis-aligned (+Z the side of the north stair, 23.8
 * degrees east of north), origin on the ground at the centre of its base. The other buildings
 * stand a few degrees off that grid; each is built in its own frame (`Frame`) from its
 * OpenStreetMap outline. The elevation data is a surface model with the forest canopy and a
 * spurious 15 m mound on the open plaza north of the pyramid, so the plaza is flattened.
 */
import { Model } from '../../lib/model';
import { box, extrude, loft, revolve } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beam, beamShape, boxShape, pyramidShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, PublishedDimension } from '../types';

const PALETTE = {
  /** Weathered limestone: pale grey with warm patches. */
  limestone: { color: '#d8cfba', metallic: 0, roughness: 0.92 },
  limestoneDark: { color: '#aea490', metallic: 0, roughness: 0.94 },
  temple: { color: '#c9bea7', metallic: 0, roughness: 0.92 },
  shadow: { color: '#3b352d', metallic: 0, roughness: 0.95 },
};
type Material = keyof typeof PALETTE;
type Soups = Record<Material, Soup>;

const WIKI = 'https://en.wikipedia.org/wiki/El_Castillo,_Chichen_Itza';
const WIKI_SITE = 'https://en.wikipedia.org/wiki/Chichen_Itza';
const OSM = 'https://www.openstreetmap.org/#map=18/20.6835/-88.5690';

/** El Castillo: base side, height to the top platform, to the top of the temple, terraces. */
const BASE = 55.3;
const PLATFORM = 24;
const TOP = 30;
const TERRACES = 9;
/** Half the top platform (OpenStreetMap: 14-16 m square at 24 m). */
const TOP_HALF = 7.6;
const STEP_IN = (BASE / 2 - TOP_HALF) / TERRACES;
/** The stairs' foot (OpenStreetMap outline: 35.3-35.7 m from the centre) and half width inside the balustrades. */
const STAIR_FOOT = 35.3;
const STAIR_HALF = 3.8;
const BALUSTRADE = 1.0;
/** Half the temple on top (OpenStreetMap: 9.7 x 9.2 m). */
const TEMPLE_HALF = 5.0;
/** Height of the plaza, metres above sea level (the open ground around El Castillo in the elevation data). */
const PLAZA_MSL = 31;

function soups(): Soups {
  return { limestone: new Soup(), limestoneDark: new Soup(), temple: new Soup(), shadow: new Soup() };
}

/**
 * A building's own frame: origin at its centre (model x, z); local (a, y, b) with +b along the
 * building's axis, turned `deg` from the model's +Z toward +X, and +a 90 degrees clockwise
 * from +b seen from above (a proper rotation of the model's x, z).
 */
class Frame {
  readonly cos: number;
  readonly sin: number;
  constructor(
    readonly centre: readonly [number, number],
    deg: number,
  ) {
    this.cos = Math.cos((deg * Math.PI) / 180);
    this.sin = Math.sin((deg * Math.PI) / 180);
  }
  /** Model point of a local point. */
  p(q: readonly [number, number, number]): V3 {
    const [x, z] = this.xz(q[0], q[2]);
    return [x, q[1], z];
  }
  /** Model direction of a local direction. */
  v(q: readonly [number, number, number]): V3 {
    return [q[0] * this.cos + q[2] * this.sin, q[1], -q[0] * this.sin + q[2] * this.cos];
  }
  xz(a: number, b: number): [number, number] {
    return [this.centre[0] + a * this.cos + b * this.sin, this.centre[1] - a * this.sin + b * this.cos];
  }
  /** Model-frame copy of a local collision shape (boxes and prisms). */
  shape(s: CollisionShape): CollisionShape {
    if (s.kind === 'box') {
      const axes = s.axes ?? [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
      return { ...s, centre: this.p(s.centre), axes: [this.v(axes[0]), this.v(axes[1]), this.v(axes[2])] };
    }
    if (s.kind === 'prism') {
      const centre = s.taperCentre ? this.xz(s.taperCentre[0], s.taperCentre[1]) : undefined;
      const outline = s.outline.map(([a, b]) => this.xz(a, b));
      return centre ? { ...s, outline, taperCentre: centre } : { ...s, outline };
    }
    throw new Error(`Frame.shape: ${s.kind} shapes are not used here`);
  }
  /** Model-frame rectangle (a0..a1, b0..b1) for exclusions. */
  rect(a0: number, a1: number, b0: number, b1: number): LandmarkExclusion {
    return { kind: 'polygon', points: [this.xz(a0, b0), this.xz(a1, b0), this.xz(a1, b1), this.xz(a0, b1)] };
  }
}

/** Unit outward directions of the four sides in a building's frame: +b, +a, -b, -a. */
type Side = readonly [number, number];
const NORTH: Side = [0, 1];
const WEST: Side = [1, 0];
const SOUTH: Side = [0, -1];
const EAST: Side = [-1, 0];
const SIDES: readonly Side[] = [NORTH, WEST, SOUTH, EAST];

/** Local point from (distance out along a side, height, distance across it). */
function onSide(side: Side, along: number, y: number, across: number): V3 {
  return [side[0] * along + side[1] * across, y, side[1] * along - side[0] * across];
}

/** Box between two local corners given in any order. */
function boxAny(p: V3, q: V3): Soup {
  return box([Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])]);
}

function rectRing(hx: number, hz: number, y: number, c: readonly [number, number] = [0, 0]): V3[] {
  return [
    [c[0] - hx, y, c[1] - hz],
    [c[0] + hx, y, c[1] - hz],
    [c[0] + hx, y, c[1] + hz],
    [c[0] - hx, y, c[1] + hz],
  ];
}

/** Closed rectangular frustum from half sizes (hx0, hz0) at y0 to (hx1, hz1) at y1. */
function frustum(hx0: number, hz0: number, hx1: number, hz1: number, y0: number, y1: number, c: readonly [number, number] = [0, 0]): Soup {
  return loft([rectRing(hx0, hz0, y0, c), rectRing(hx1, hz1, y1, c)], { capStart: true, capEnd: true });
}

interface TierOptions {
  /** Half sizes of the lowest tier at the ground. */
  hx: number;
  hz: number;
  tiers: number;
  height: number;
  /** How far each tier steps in from the one below. */
  stepIn: number;
  /** How far the sloping base of a tier leans in. */
  taludIn: number;
  /** Half the width of the stair (with balustrades) on each side that has one, to leave out of the panels. */
  stairs: Partial<Record<'north' | 'west' | 'south' | 'east', number>>;
  /** Recessed panels in the upright band of each tier. */
  panels: boolean;
  centre?: readonly [number, number];
}

const SIDE_NAMES = ['north', 'west', 'south', 'east'] as const;

/**
 * Stepped platform in the Toltec-Maya manner: each tier a sloping base (talud) and an upright
 * band (tablero) under a projecting cornice, optionally with a row of recessed panels.
 */
function tiers(out: Soups, o: TierOptions): void {
  const c = o.centre ?? [0, 0];
  const th = o.height / o.tiers;
  out.limestone.append(frustum(o.hx, o.hz, o.hx, o.hz, -3, 0, c));
  for (let i = 0; i < o.tiers; i++) {
    const bx = o.hx - i * o.stepIn;
    const bz = o.hz - i * o.stepIn;
    const y0 = i * th;
    const yt = y0 + th * 0.5;
    const y1 = y0 + th;
    const tx = bx - o.taludIn;
    const tz = bz - o.taludIn;
    out.limestone.append(frustum(bx, bz, tx, tz, y0, yt, c));
    out.limestone.append(frustum(tx, tz, tx, tz, yt, y1 - 0.3, c));
    out.limestoneDark.append(frustum(tx + 0.14, tz + 0.14, tx + 0.14, tz + 0.14, y1 - 0.3, y1, c));
    if (!o.panels) continue;
    // Panels: dark rectangles just proud of the upright band, in pairs either side of the stair.
    const p0 = yt + 0.22;
    const p1 = y1 - 0.5;
    if (p1 - p0 < 0.3) continue;
    for (let s = 0; s < 4; s++) {
      const side = SIDES[s];
      const half = side[0] === 0 ? tx : tz;
      const reach = (side[0] === 0 ? tz : tx) + 0.03;
      const stair = o.stairs[SIDE_NAMES[s]] ?? -0.4;
      const from = stair + 0.6;
      const to = half - 0.6;
      const n = Math.floor((to - from + 0.8) / 2.8);
      if (n < 1) continue;
      const start = from + (to - from - (n * 2.8 - 0.8)) / 2;
      const faces = new Soup();
      for (const dir of [-1, 1]) {
        for (let k = 0; k < n; k++) {
          const u0 = dir * (start + k * 2.8);
          const u1 = dir * (start + k * 2.8 + 2.0);
          const q = (u: number, y: number): V3 => {
            const l = onSide(side, reach, y, u);
            return [l[0] + c[0], y, l[2] + c[1]];
          };
          faces.quad(q(u0, p0), q(u1, p0), q(u1, p1), q(u0, p1));
        }
      }
      out.shadow.append(faces.orientToward([side[0], 0, side[1]]));
    }
  }
}

/**
 * A straight stair up one side, from the foot (distance `foot` from the centre, at y0) to the
 * top (distance `top`, at y1): a stepped solid `half` wide either side of its axis, and the
 * balustrades along both edges.
 */
function stair(
  out: Soups,
  side: Side,
  o: { foot: number; top: number; y0?: number; y1: number; half: number; steps: number; balustrade: number; centre?: readonly [number, number] },
): void {
  const y0 = o.y0 ?? 0;
  const c = o.centre ?? [0, 0];
  const run = (o.foot - o.top) / o.steps;
  const profile: [number, number][] = [[o.foot, y0 - 2]];
  for (let i = 0; i < o.steps; i++) {
    const d = o.foot - run * i;
    const y = y0 + ((o.y1 - y0) * (i + 1)) / o.steps;
    profile.push([d, y], [d - run, y]);
  }
  profile.push([o.top, y0 - 2]);
  const at = (along: number, y: number, across: number): V3 => {
    const l = onSide(side, along, y, across);
    return [l[0] + c[0], y, l[2] + c[1]];
  };
  // The profile is in (along, height); extrude makes it (along, across, height).
  out.limestone.append(
    extrude(profile, -o.half, o.half)
      .map(([along, across, h]) => at(along, h, across))
      .orientOutward(),
  );
  const off = o.half + o.balustrade / 2;
  for (const across of [-off, off]) {
    out.limestoneDark.append(beam(at(o.foot + 0.2, y0 + 0.35, across), at(o.top - 0.3, o.y1 + 0.35, across), o.balustrade, 1.1, true));
  }
}

/** Collision box of a stair: a slab under its nosing line. */
function stairShape(side: Side, o: { foot: number; top: number; y0?: number; y1: number; half: number; balustrade: number; centre?: readonly [number, number] }, part?: string): CollisionShape {
  const y0 = o.y0 ?? 0;
  const c = o.centre ?? [0, 0];
  const depth = 4;
  const len = Math.hypot(o.foot - o.top, o.y1 - y0);
  // Unit normal of the slope, up and out.
  const nOut = (o.y1 - y0) / len;
  const nUp = (o.foot - o.top) / len;
  const a = onSide(side, o.foot - nOut * (depth / 2), y0 + 0.2 - nUp * (depth / 2), 0);
  const b = onSide(side, o.top - nOut * (depth / 2), o.y1 + 0.2 - nUp * (depth / 2), 0);
  const shift = (p: V3): V3 => [p[0] + c[0], p[1], p[2] + c[1]];
  return beamShape(shift(a), shift(b), 2 * (o.half + o.balustrade), depth, [0, 1, 0], part, 0.5);
}

interface DoorSpec {
  side: Side;
  /** Offsets of the openings across the side. */
  at: readonly number[];
  width: number;
}

/**
 * A temple: walls under a moulding, a sloping frieze and a cornice; dark openings on the
 * given sides. Local centre (ca, cb), floor y0, total height h.
 */
function temple(out: Soups, ca: number, cb: number, ha: number, hb: number, y0: number, h: number, doors: readonly DoorSpec[]): void {
  const c: [number, number] = [ca, cb];
  const yw = y0 + h * 0.53;
  const ym = yw + h * 0.07;
  const yf = y0 + h * 0.92;
  out.temple.append(frustum(ha, hb, ha, hb, y0 - 0.3, yw, c));
  out.limestoneDark.append(frustum(ha + 0.2, hb + 0.2, ha + 0.2, hb + 0.2, yw, ym, c));
  out.temple.append(frustum(ha + 0.12, hb + 0.12, ha + 0.3, hb + 0.3, ym, yf, c));
  out.limestoneDark.append(frustum(ha + 0.38, hb + 0.38, ha + 0.38, hb + 0.38, yf, y0 + h, c));
  for (const d of doors) {
    const reach = d.side[0] === 0 ? hb : ha;
    for (const u of d.at) {
      const p = onSide(d.side, reach + 0.04, y0, u - d.width / 2);
      const q = onSide(d.side, reach - 0.4, y0 + h * 0.43, u + d.width / 2);
      out.shadow.append(boxAny([p[0] + ca, p[1], p[2] + cb], [q[0] + ca, q[1], q[2] + cb]));
    }
  }
}

function templeShape(ca: number, cb: number, ha: number, hb: number, y0: number, h: number, part?: string): CollisionShape {
  return boxShape([ca - ha - 0.38, y0, cb - hb - 0.38], [ca + ha + 0.38, y0 + h, cb + hb + 0.38], part);
}

/** Square column from the floor y0 up to y1. */
function column(s: Soup, a: number, b: number, y0: number, y1: number, half = 0.42): void {
  s.append(box([a - half, y0, b - half], [a + half, y1, b + half]));
}

// ---------------------------------------------------------------------------------------------
// The buildings. Frames from the OpenStreetMap outlines (model frame, metres).

const CASTILLO = new Frame([0, 0], 0);
/** Temple of the Warriors: the 40 x 38 m platform, its stair facing the plaza (west, +a). */
const WARRIORS = new Frame([-139.2, 79.2], 3.1);
/** Temple of the Big Tables, north of it (the south block of its OpenStreetMap outline). */
const MESAS = new Frame([-117.8, 120.3], 2.2);
const VENUS = new Frame([13.4, 115.2], 6.5);
const EAGLES = new Frame([112.4, 77.5], 8);
const TZOMPANTLI = new Frame([132.8, 104.2], 5.1);
/** Great Ball Court: centre of the playing alley between the inner faces of the two platforms. */
const COURT = new Frame([202.5, 92.4], 6.4);
/** Half the alley between the platforms' inner faces (29.8 m in OpenStreetMap). */
const ALLEY = 14.9;

type Built = Record<string, { frame: Frame; soups: Soups; parent?: string; pivotY?: number }>;

function castillo(b: Built, shapes: CollisionShape[]): void {
  const body = b.castillo.soups;
  const stairs = b.castilloStairs.soups;
  const top = b.castilloTemple.soups;
  const stairHalf = STAIR_HALF + BALUSTRADE;
  const platformHalf = TOP_HALF - STEP_IN * 0.62;
  tiers(body, {
    hx: BASE / 2,
    hz: BASE / 2,
    tiers: TERRACES,
    height: PLATFORM,
    stepIn: STEP_IN,
    taludIn: STEP_IN * 0.62,
    stairs: { north: stairHalf, west: stairHalf, south: stairHalf, east: stairHalf },
    panels: true,
  });
  const s = { foot: STAIR_FOOT, top: platformHalf, y1: PLATFORM, half: STAIR_HALF, steps: 91, balustrade: BALUSTRADE };
  for (const side of SIDES) {
    stair(stairs, side, s);
    shapes.push(stairShape(side, s));
  }
  // The serpent heads at the foot of the north stair's balustrades: head, upper jaw, the mouth.
  for (const u of [-(STAIR_HALF + BALUSTRADE / 2), STAIR_HALF + BALUSTRADE / 2]) {
    const head = (along0: number, along1: number, y0: number, y1: number, w: number): Soup =>
      boxAny(onSide(NORTH, along0, y0, u - w / 2), onSide(NORTH, along1, y1, u + w / 2));
    stairs.limestoneDark.append(head(STAIR_FOOT - 0.4, STAIR_FOOT + 1.1, -0.3, 1.0, 1.5));
    stairs.limestoneDark.append(head(STAIR_FOOT - 0.4, STAIR_FOOT + 1.4, 1.15, 1.75, 1.5));
    stairs.shadow.append(head(STAIR_FOOT + 0.2, STAIR_FOOT + 1.2, 0.98, 1.17, 1.2));
  }
  // The temple: the north entrance has three openings between two serpent columns, the others one.
  const doors: DoorSpec[] = [
    { side: NORTH, at: [-2.5, 0, 2.5], width: 1.5 },
    { side: WEST, at: [0], width: 1.6 },
    { side: SOUTH, at: [0], width: 1.6 },
    { side: EAST, at: [0], width: 1.6 },
  ];
  temple(top, 0, 0, TEMPLE_HALF, TEMPLE_HALF * 0.95, PLATFORM + 0.3, TOP - PLATFORM - 0.3, doors);
  shapes.push(pyramidShape([0, 0], BASE + 5, BASE + 5, -3, PLATFORM + 3, platformHalf / (BASE / 2 + 2.5)));
  shapes.push(templeShape(0, 0, TEMPLE_HALF, TEMPLE_HALF * 0.95, PLATFORM, TOP - PLATFORM));
}

function warriors(b: Built, shapes: CollisionShape[]): void {
  const out = b.warriors.soups;
  const local: CollisionShape[] = [];
  const h = 11;
  const stepIn = 2.0;
  const taludIn = 1.2;
  tiers(out, { hx: 20, hz: 19, tiers: 4, height: h, stepIn, taludIn, stairs: { west: 4.6 }, panels: true });
  const topA = 20 - 3 * stepIn - taludIn;
  const s = { foot: 22.5, top: topA, y1: h, half: 3.8, steps: 30, balustrade: 0.8 };
  stair(out, WEST, s);
  local.push(stairShape(WEST, s));
  // The upper temple, set back to the east, with two serpent columns at its entrance.
  temple(out, -3.5, 0, 8.5, 9.5, h, 5.2, [{ side: WEST, at: [-3, 0, 3], width: 1.6 }]);
  for (const u of [-1.8, 1.8]) column(out.limestoneDark, topA - 2.5, u, h, h + 3.6, 0.5);
  local.push(templeShape(-3.5, 0, 8.5, 9.5, h, 5.2));
  local.push(pyramidShape([0, 0], 44, 42, -3, h + 3, (topA + 0.3) / 22));
  // The colonnade in front: a low floor and four rows of square pillars, the stair's aisle open.
  out.limestone.append(box([21, -1, -22], [36, 0.6, 22]));
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 13; i++) {
      const bb = -20 + (i * 40) / 12;
      if (Math.abs(bb) < 4.5) continue;
      column(out.temple, 23.6 + r * 3.6, bb, 0.6, 3.8);
    }
  }
  local.push(boxShape([21, -1, -22], [36, 3.8, 22]));
  for (const sh of local) shapes.push(WARRIORS.shape(sh));
}

function mesas(b: Built, shapes: CollisionShape[]): void {
  const out = b.mesas.soups;
  const f = MESAS;
  const local: CollisionShape[] = [];
  const h = 6.5;
  tiers(out, { hx: 10.2, hz: 11.8, tiers: 2, height: h, stepIn: 1.8, taludIn: 1.0, stairs: { west: 3.6 }, panels: true });
  const topA = 10.2 - 1.8 - 1.0;
  const s = { foot: 14.5, top: topA, y1: h, half: 2.8, steps: 18, balustrade: 0.7 };
  stair(out, WEST, s);
  local.push(stairShape(WEST, s));
  temple(out, -1.5, 0, 5.2, 6.8, h, 4.6, [{ side: WEST, at: [-1.6, 1.6], width: 1.3 }]);
  local.push(templeShape(-1.5, 0, 5.2, 6.8, h, 4.6));
  local.push(pyramidShape([0, 0], 22.4, 25.6, -3, h + 3, 0.62));
  // The rest of its outline to the north: a low terrace (model frame, from OpenStreetMap).
  const north: [number, number][] = [
    [-92.64, 164.59],
    [-117.71, 165.93],
    [-117.75, 151.98],
    [-132.77, 152.54],
    [-132.98, 136.84],
    [-120.23, 136.68],
    [-120.51, 132.3],
    [-93.73, 131.67],
  ];
  const toLocal = (x: number, z: number): [number, number] => {
    const dx = x - f.centre[0];
    const dz = z - f.centre[1];
    return [dx * f.cos - dz * f.sin, dx * f.sin + dz * f.cos];
  };
  out.limestone.append(extrude(north.map(([x, z]) => toLocal(x, z)), -1, 0.8));
  for (const sh of local) shapes.push(f.shape(sh));
  shapes.push(boxShape([-117.7, -1, 131.7], [-93.2, 0.8, 165.5]), boxShape([-133, -1, 136.8], [-117.7, 0.8, 152.5]));
}

function smallPlatforms(b: Built, shapes: CollisionShape[]): void {
  // Platform of Venus: square, a stair on each side, panels on the upright band.
  {
    const out = b.venus.soups;
    const half = 7.2;
    const sh = 3.4;
    tiers(out, { hx: half, hz: half, tiers: 1, height: 4.2, stepIn: 0, taludIn: 0.9, stairs: { north: sh, west: sh, south: sh, east: sh }, panels: true });
    const s = { foot: 10.8, top: half - 0.9, y1: 4.2, half: 2.7, steps: 13, balustrade: 0.7 };
    for (const side of SIDES) {
      stair(out, side, s);
      shapes.push(VENUS.shape(stairShape(side, s)));
    }
    shapes.push(VENUS.shape(boxShape([-half, -1, -half], [half, 4.2, half])));
  }
  // Platform of the Eagles and Jaguars: smaller, the same plan.
  {
    const out = b.eagles.soups;
    const half = 4.5;
    const sh = 2.2;
    tiers(out, { hx: half, hz: half, tiers: 1, height: 3.2, stepIn: 0, taludIn: 0.6, stairs: { north: sh, west: sh, south: sh, east: sh }, panels: false });
    const s = { foot: 6.8, top: half - 0.6, y1: 3.2, half: 1.7, steps: 10, balustrade: 0.5 };
    for (const side of SIDES) stair(out, side, s);
    shapes.push(EAGLES.shape(boxShape([-half, -1, -half], [half, 3.2, half])));
  }
  // Tzompantli: the 56 m skull-rack platform, its T-shaped projection and stair to the east.
  {
    const out = b.tzompantli.soups;
    const h = 2.6;
    const pc: [number, number] = [-11, -0.3];
    tiers(out, { hx: 6.0, hz: 28.0, tiers: 1, height: h, stepIn: 0, taludIn: 0.2, stairs: {}, panels: false });
    out.limestone.append(frustum(5, 8.4, 5, 8.4, -1, h - 0.3, pc));
    out.limestoneDark.append(frustum(5.14, 8.54, 5.14, 8.54, h - 0.3, h, pc));
    stair(out, EAST, { foot: 20, top: 16, y1: h, half: 3.6, steps: 8, balustrade: 0.6, centre: [0, -0.3] });
    // The racks of carved skulls: rows of small dark blocks along the faces.
    for (const side of [WEST, EAST]) {
      for (let row = 0; row < 3; row++) {
        const y = 0.35 + row * 0.7;
        for (let i = 0; i < 60; i++) {
          const bb = -27.2 + i * 0.92;
          if (side === EAST && bb > -9.2 && bb < 8.6) continue;
          out.limestoneDark.append(boxAny(onSide(side, 5.82, y, bb - 0.3), onSide(side, 5.98, y + 0.42, bb + 0.3)));
        }
      }
    }
    shapes.push(TZOMPANTLI.shape(boxShape([-6, -1, -28], [6, h, 28])), TZOMPANTLI.shape(boxShape([-20, -1, -8.7], [-6, h, 8.1])));
  }
}

function ballCourt(b: Built, shapes: CollisionShape[]): void {
  const local: CollisionShape[] = [];
  const wallH = 8;
  for (const [name, s] of [
    ['courtEast', -1],
    ['courtWest', 1],
  ] as const) {
    const out = b[name].soups;
    const inner = s * ALLEY;
    const outer = s * (ALLEY + 10);
    // The platform: upright inner face, the sloping bench at its foot, a cornice on top.
    out.limestone.append(boxAny([inner, -3, -47.5], [outer, wallH - 0.35, 47.5]));
    out.limestoneDark.append(boxAny([inner - s * 0.15, wallH - 0.35, -47.65], [outer + s * 0.15, wallH, 47.65]));
    const bench = extrude(
      [
        [inner, -1],
        [inner - s * 2.6, -1],
        [inner - s * 2.6, 0.1],
        [inner - s * 0.2, 1.4],
        [inner, 1.4],
      ],
      -46,
      46,
    )
      .map(([a, z, y]): V3 => [a, y, z])
      .orientOutward();
    out.limestoneDark.append(bench);
    // The stone ring, high in the middle of the inner face, its hole across the court.
    const ring = revolve(
      [
        [0, 0.82],
        [0.42, 0.82],
        [0.42, 0.34],
        [0, 0.34],
        [0, 0.82],
      ],
      [inner, 6.6, 0],
      [-s, 0, 0],
      14,
    );
    out.limestoneDark.append(ring);
    local.push(boxShape([Math.min(inner, outer), -3, -47.5], [Math.max(inner, outer), wallH, 47.5]));
  }
  // The Upper Temple of the Jaguars on the south end of the east platform, facing the court,
  // and the Lower Temple at its foot on the plaza side.
  {
    const out = b.courtEast.soups;
    temple(out, -(ALLEY + 5.5), -34, 4.2, 6.2, wallH, 5.6, [{ side: WEST, at: [-2.2, 2.2], width: 1.4 }]);
    for (const u of [-35.1, -32.9]) column(out.limestoneDark, -(ALLEY + 1.0), u, wallH, wallH + 3.1, 0.4);
    local.push(templeShape(-(ALLEY + 5.5), -34, 4.2, 6.2, wallH, 5.6));
    temple(out, -(ALLEY + 13.2), -33.5, 3.0, 5.6, 0, 5.2, [{ side: EAST, at: [-1.6, 1.6], width: 1.3 }]);
    local.push(templeShape(-(ALLEY + 13.2), -33.5, 3.0, 5.6, 0, 5.2));
  }
  // North Temple (the Temple of the Bearded Man), on its platform at the north end.
  {
    const out = b.north.soups;
    const c: [number, number] = [2, 76.8];
    out.limestone.append(frustum(7.5, 5.5, 7.2, 5.2, -2, 3.8, c));
    out.limestoneDark.append(frustum(7.36, 5.36, 7.36, 5.36, 3.8, 4.1, c));
    temple(out, c[0], c[1] + 0.8, 5, 3.6, 4.1, 4.6, [{ side: SOUTH, at: [-1.6, 1.6], width: 1.2 }]);
    stair(out, SOUTH, { foot: 9.6, top: 5.2, y1: 4.1, half: 2.4, steps: 12, balustrade: 0.5, centre: c });
    local.push(boxShape([c[0] - 7.5, -2, c[1] - 9.6], [c[0] + 7.5, 4.1, c[1] + 5.5]));
    local.push(templeShape(c[0], c[1] + 0.8, 5, 3.6, 4.1, 4.6));
  }
  // South Temple: a long colonnaded building on a low platform across the south end.
  {
    const out = b.south.soups;
    const c: [number, number] = [5.2, -79];
    out.limestone.append(frustum(17.8, 5.9, 17.6, 5.7, -2, 1.5, c));
    const openings = [-12.5, -8.3, -4.2, 0, 4.2, 8.3, 12.5].map((p) => p + c[0]);
    temple(out, c[0], c[1] - 0.6, 16.4, 4.2, 1.5, 6, [{ side: NORTH, at: openings, width: 2.6 }]);
    local.push(boxShape([c[0] - 17.8, -2, c[1] - 5.9], [c[0] + 17.8, 1.5, c[1] + 5.9]));
    local.push(templeShape(c[0], c[1] - 0.6, 16.4, 4.2, 1.5, 6));
  }
  for (const sh of local) shapes.push(COURT.shape(sh));
}

const NODES: Record<string, { frame: Frame; parent?: string; pivotY?: number }> = {
  castillo: { frame: CASTILLO },
  castilloTemple: { frame: CASTILLO, parent: 'castillo', pivotY: PLATFORM },
  castilloStairs: { frame: CASTILLO },
  warriors: { frame: WARRIORS },
  mesas: { frame: MESAS },
  venus: { frame: VENUS },
  eagles: { frame: EAGLES },
  tzompantli: { frame: TZOMPANTLI },
  courtEast: { frame: COURT },
  courtWest: { frame: COURT },
  north: { frame: COURT },
  south: { frame: COURT },
};

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('chichen-itza', PALETTE);
  const shapes: CollisionShape[] = [];
  const built: Built = {};
  for (const [name, n] of Object.entries(NODES)) built[name] = { ...n, soups: soups() };
  castillo(built, shapes);
  warriors(built, shapes);
  mesas(built, shapes);
  smallPlatforms(built, shapes);
  ballCourt(built, shapes);
  for (const [name, n] of Object.entries(built)) {
    const node = model.node(name, n.frame.p([0, n.pivotY ?? 0, 0]), n.parent ?? model.root);
    const parts: Partial<Record<Material, Soup>> = {};
    for (const [material, soup] of Object.entries(n.soups) as [Material, Soup][]) {
      if (soup.triangleCount > 0) parts[material] = soup.map((q) => n.frame.p(q));
    }
    model.add(node, parts, 30);
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** The plaza with all the modelled buildings (model frame). */
const PLAZA: [number, number][] = [
  [-178, -45],
  [60, -45],
  [175, -10],
  [262, -10],
  [262, 190],
  [-142, 190],
  [-178, 110],
];

const dimensions: PublishedDimension[] = [
  { what: 'El Castillo: height to the top of the temple', valueM: TOP, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'castillo' }, source: WIKI },
  { what: 'El Castillo: height of the temple', valueM: TOP - PLATFORM, toleranceM: 0.4, measure: { kind: 'extent', axis: 'y', node: 'castilloTemple' }, source: WIKI },
  { what: 'El Castillo: side of the square base', valueM: BASE, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'castillo' }, source: WIKI },
  {
    what: 'El Castillo: across the north and south stairs (OpenStreetMap outline)',
    valueM: 71.9,
    toleranceM: 1.5,
    measure: { kind: 'extent', axis: 'z', node: 'castilloStairs' },
    source: OSM,
  },
];

const definition: LandmarkDefinition = {
  id: 'chichen-itza',
  anchor: { latDeg: 20.6829906, lonDeg: -88.5686418 },
  anchorNote:
    "Centre of El Castillo's base from its OpenStreetMap outline (way 33709730 and the stacked terrace parts), 0.2 m from the " +
    'list coordinate (moved onto El Castillo by the coordinate check, src/data/landmarkVerification.ts; the owner\'s original ' +
    'point lies in the Great Plaza 88 m east and 145 m north of the anchor).',
  headingDeg: 23.8,
  headingNote: "El Castillo's sides run at 23.8 and 113.8 degrees in OpenStreetMap; +Z is the side of the north stair with the serpent heads.",
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-37, -37],
        [37, -37],
        [37, 38],
        [-37, 38],
      ],
    },
    WARRIORS.rect(-22, 37, -24, 24),
    {
      kind: 'polygon',
      points: [
        [-135, 106],
        [-90, 106],
        [-90, 168],
        [-135, 168],
      ],
    },
    VENUS.rect(-12, 12, -12, 12),
    EAGLES.rect(-8.5, 8.5, -8.5, 8.5),
    TZOMPANTLI.rect(-22, 8, -30, 30),
    {
      kind: 'polygon',
      points: [
        [166, 0],
        [248, 0],
        [248, 178],
        [166, 178],
      ],
    },
  ],
  terrain: [
    {
      // The open plaza: the surface model holds trees and a 15 m mound north of the pyramid here.
      shape: { kind: 'polygon', points: PLAZA },
      mode: 'flatten',
      heightMslM: PLAZA_MSL,
      blendM: 45,
    },
  ],
  placement: {
    // On the flattened plaza around El Castillo.
    samples: [
      [0, 45],
      [45, 0],
      [0, -45],
      [-45, 0],
      [40, 40],
      [-40, 40],
      [40, -40],
      [-40, -40],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'El Castillo (Wikipedia): 55.3 m base, 24 m + 6 m temple = 30 m, four stairs of 91 steps, nine terraces', url: WIKI },
    { label: 'Chichen Itza (Wikipedia): Great Ball Court platforms 95 m long and 8 m high with rings; the plaza platforms', url: WIKI_SITE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outlines and positions of the plaza buildings; El Castillo terrace parts', url: OSM },
  ],
  dimensions,
};

export default definition;
