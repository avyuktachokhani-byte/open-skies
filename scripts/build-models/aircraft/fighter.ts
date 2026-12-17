/**
 * Shared fighter-modelling kit for the five fighter builders (f16c.ts, fa18e.ts, f35a.ts,
 * typhoon.ts, su27.ts). Each type file traces its own airframe from the published dimensions
 * and three-views and composes it from these pieces:
 *
 *   - `FighterFrame`: drawing coordinates (station aft of the nose tip, lateral offset positive
 *     to the LEFT, height above the ground when parked) -> glTF model frame;
 *   - `bodyShape` / `buildBody`: a lofted body (fuselage, nacelle, boom) from a station table
 *     of crown / keel heights, half-widths and superellipse exponents;
 *   - `buildDuct`: an intake with a real hollow lip, a light duct and the engine face inside;
 *   - `buildWing` / `finStations` / `allMoving`: wings with leading- and trailing-edge devices,
 *     canted fins with rudders, and all-moving stabilators and canards;
 *   - `buildNozzle`: the convergent-divergent nozzle (fixed shroud, liner, flame holder and one
 *     node per external flap, so the throat can open with the afterburner) and the afterburner
 *     flame (core, shock diamonds, plume) as a separate node;
 *   - `buildCanopy`: a see-through bubble with frame bows, an ejection seat and the coaming
 *     under it;
 *   - `fighterGear`: oleo legs with wheels and a door that rides on the leg and closes flush
 *     with the skin when the leg is stowed;
 *   - `bodyPanel`: a speedbrake (or any door) cut from a body's skin.
 *
 * Everything is built in the glTF model frame (+X left wing, +Y up, +Z nose, origin at the
 * nominal CG). No markings, no stores, no weapons (JETS.md).
 */

import { linspace, pchip, uniqueSorted } from '../lib/curve';
import { cylinder, ellipsoid, loft, revolve, tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { add, cross, DEG, dot, normalize, rotateAbout, scale, sub, type V3 } from '../lib/vec';
import type { AircraftBuild } from './common';
import { buildFuselage, fuselageNormal, fuselagePoint, mergeParts, type FuselageShape } from './parts/fuselage';
import { buildGearLeg, type GearLegSpec } from './parts/gear';
import { buildSurface, type BuiltDevice, type BuiltSurface, type DeviceSpec, type SurfaceStation } from './parts/surface';
import { bodyPoint } from '../../../src/sim/aircraft/data/stance';

// ------------------------------------------------------------------------------------ frame

/** Drawing coordinates of one aircraft -> model frame. */
export class FighterFrame {
  constructor(readonly b: AircraftBuild) {}

  /** Model point of a drawing point: station aft of the nose tip, `left` metres to the LEFT, `height` above the ground. */
  p(station: number, left: number, height: number): V3 {
    const body = bodyPoint(this.b.dims.stance, station, -left, height);
    return [-body[1], -body[2], body[0]];
  }

  /** Model z of a station. */
  z(station: number): number {
    return this.b.z(station);
  }

  /** Station of a model z. */
  st(z: number): number {
    return this.b.dims.stance.cgStationM - z;
  }

  /** Model y of a height at a station (on the centreline). */
  y(station: number, height: number): number {
    return this.p(station, 0, height)[1];
  }
}

// ------------------------------------------------------------------------------------ bodies

/** One row of a body table; heights above the ground, half-width in metres. */
export interface BodyRow {
  st: number;
  top: number;
  bottom: number;
  hw: number;
  /** Height of the widest line (default half-way). */
  mid?: number;
  /** Superellipse exponents of the upper and lower halves (2 = ellipse, below 2 = chined). */
  nTop?: number;
  nBottom?: number;
  /** Lateral offset of the body's centre line (nacelles, booms), positive left. */
  x?: number;
}

/** A body lofted through superellipse sections interpolated (monotone cubic) between the table rows. */
export interface BodyShape extends FuselageShape {
  /** Lateral centre of the section at z (0 for a fuselage on the centreline). */
  centreX: (z: number) => number;
  first: number;
  last: number;
}

export function bodyShape(f: FighterFrame, rows: readonly BodyRow[]): BodyShape {
  const st = rows.map((r) => r.st);
  const col = (get: (r: BodyRow) => number) => pchip(st, rows.map(get));
  const top = col((r) => r.top);
  const bottom = col((r) => r.bottom);
  const hw = col((r) => r.hw);
  const mid = col((r) => r.mid ?? (r.top + r.bottom) / 2);
  const nTop = col((r) => r.nTop ?? 2.2);
  const nBottom = col((r) => r.nBottom ?? 2.2);
  const cx = col((r) => r.x ?? 0);
  return {
    top: (z) => f.y(f.st(z), top(f.st(z))),
    bottom: (z) => f.y(f.st(z), bottom(f.st(z))),
    halfWidth: (z) => Math.max(hw(f.st(z)), 1e-4),
    widest: (z) => {
      const s = f.st(z);
      const t = top(s);
      const b = bottom(s);
      return t - b > 1e-6 ? Math.min(Math.max((mid(s) - b) / (t - b), 0.02), 0.98) : 0.5;
    },
    nTop: (z) => nTop(f.st(z)),
    nBottom: (z) => nBottom(f.st(z)),
    centreX: (z) => cx(f.st(z)),
    first: st[0],
    last: st[st.length - 1],
  };
}

/** A point on a body's skin (with its lateral offset). */
export function bodyPoint3(shape: BodyShape, z: number, theta: number): V3 {
  const p = fuselagePoint(shape, z, theta);
  return [p[0] + shape.centreX(z), p[1], p[2]];
}

/**
 * Skin a body through `stations` (drawing stations, nose first). `classify` names the material
 * of each quad from its station, angle and point. Open ends are closed with flat caps when
 * `caps` names their materials.
 */
export function buildBody(
  f: FighterFrame,
  shape: BodyShape,
  stations: readonly number[],
  segments: number,
  classify: (station: number, theta: number, p: V3) => string,
  caps: { nose?: string; tail?: string } = {},
): Map<string, Soup> {
  const skin = buildFuselage(
    shape,
    uniqueSorted(stations).map((s) => f.z(s)),
    segments,
    (z, theta, p) => classify(f.st(z), theta, p),
    caps,
  );
  const out = new Map<string, Soup>();
  for (const [k, s] of skin) out.set(k, s.map((p) => [p[0] + shape.centreX(p[2]), p[1], p[2]]));
  return out;
}

/** Stations clustered at both ends of [a, b] (blunt noses and tails), plus `extra`. */
export function bodyStations(a: number, b: number, count: number, extra: readonly number[] = []): number[] {
  const out: number[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    out.push(a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * t)));
  }
  return uniqueSorted([...out, ...extra.filter((s) => s > a && s < b)]);
}

/** Two-tone paint: `upper` where the skin faces up more than `split` (sin of the section angle), `lower` elsewhere. */
export function twoTone(upper: string, lower: string, split = 0.15): (station: number, theta: number) => string {
  return (_station, theta) => (Math.sin(theta) > split ? upper : lower);
}

/** Angle on the LEFT half of a section (-90..90 deg) at which the skin is `x` from the centre line, upper or lower half. */
export function thetaAtX(shape: FuselageShape, z: number, x: number, upper: boolean): number {
  let lo = upper ? Math.PI / 2 : -Math.PI / 2;
  let hi = 0;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (fuselagePoint(shape, z, m)[0] < x) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

// ------------------------------------------------------------------------------------ intakes

/** One cross-section ring of an intake duct (drawing coordinates). */
export interface DuctRing {
  st: number;
  /** Centre: lateral (positive left) and height. */
  x: number;
  h: number;
  /** Half width and half height. */
  hw: number;
  hh: number;
  /** Superellipse exponent (2 = ellipse, 4+ = rounded rectangle). */
  n: number;
  /** Station offset per metre above the ring centre (a raked intake face: + = upper lip further aft). */
  rake?: number;
  /** Station offset per metre to the left of the centre (a swept intake face). */
  sweep?: number;
  /** Flatten the upper half (D-shaped F-16 intake: 0 = as the lower half, 1 = nearly flat). */
  flatTop?: number;
}

export interface DuctOptions {
  /** Lip thickness as a fraction of the ring size. */
  lip: number;
  /** How far back into the duct the engine face sits, m. */
  depth: number;
  outer: string;
  lipMaterial: string;
  inner: string;
  face: string;
  segments?: number;
}

function ductRing(f: FighterFrame, r: DuctRing, shrink: number, extraSt: number, segments: number): V3[] {
  const out: V3[] = [];
  for (let j = 0; j < segments; j++) {
    const phi = (j / segments) * Math.PI * 2;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    // A flat-topped (D-shaped) ring uses a boxier exponent for its upper half.
    const e = 2 / (s > 0 && r.flatTop !== undefined ? r.n + 6 * r.flatTop : r.n);
    const dy = Math.sign(s) * Math.pow(Math.abs(s), e) * r.hh * shrink;
    const dx = Math.sign(c) * Math.pow(Math.abs(c), e) * r.hw * shrink;
    const station = r.st + extraSt + (r.rake ?? 0) * dy + (r.sweep ?? 0) * dx;
    out.push(f.p(station, r.x + dx, r.h + dy));
  }
  return out;
}

/**
 * Intake: the outer skin lofted through `rings` (front first), the lip rolling into the duct,
 * the light duct walls and the dark engine face `depth` metres inside. One closed body.
 */
export function buildDuct(f: FighterFrame, rings: readonly DuctRing[], o: DuctOptions): Map<string, Soup> {
  const seg = o.segments ?? 32;
  const outerRings = rings.map((r) => ductRing(f, r, 1, 0, seg));
  const front = rings[0];
  const lipIn = ductRing(f, front, 1 - o.lip, o.lip * Math.min(front.hw, front.hh) * 0.8, seg);
  const back = ductRing(f, front, 1 - o.lip * 1.1, o.depth, seg);
  const out = new Map<string, Soup>();
  const centre = (ring: readonly V3[]): V3 => scale(ring.reduce((a, p) => add(a, p), [0, 0, 0] as V3), 1 / ring.length);
  // The ring direction depends on the frame's handedness: orient the outer skin away from the duct axis and
  // the interior toward it, whatever way the rings run.
  const ringsRunOutward = ((): boolean => {
    const r0 = outerRings[0];
    const r1 = outerRings[1];
    const n = cross(sub(r1[0], r0[0]), sub(r0[1], r0[0]));
    return dot(n, sub(r0[0], centre(r0))) > 0;
  })();
  const ordered = (rings: (readonly V3[])[]): (readonly V3[])[] =>
    ringsRunOutward ? rings : rings.map((r) => [...r].reverse());
  const outer = new Soup().grid(ordered(outerRings), true);
  // Lip: inner edge -> outer edge (faces forward), duct: back -> front (faces the axis).
  const lip = new Soup().grid(ordered([lipIn, outerRings[0]]), true);
  const duct = new Soup().grid(ordered([back, lipIn]), true);
  const face = new Soup().fan(centre(back), back);
  const last = outerRings[outerRings.length - 1];
  outer.fan(centre(last), [...last].reverse());
  // One merge per part: the outer skin and the lip often share a material, and an object literal would keep one.
  for (const [material, soup] of [[o.outer, outer], [o.lipMaterial, lip], [o.inner, duct], [o.face, face]] as const) {
    mergeParts(out, { [material]: soup });
  }
  return out;
}

// ------------------------------------------------------------------------------------ surfaces

/** A planform row: lateral position (positive left), leading-edge station, chord, chord-line height at the LE. */
export interface PlanRow {
  y: number;
  le: number;
  chord: number;
  h: number;
  tc: number;
  twistDeg?: number;
  camber?: number;
}

export function planStations(f: FighterFrame, rows: readonly PlanRow[]): SurfaceStation[] {
  return rows.map((r, i) => ({
    s: r.y,
    le: f.p(r.le, r.y, r.h),
    chord: r.chord,
    tc: r.tc,
    twistDeg: r.twistDeg ?? 0,
    camber: r.camber ?? 0,
    up: i === 0 && r.y === 0 ? [0, 1, 0] : undefined,
  }));
}

/** Wing (or stabilator, canard) for the LEFT side, with leading- and trailing-edge devices. */
export function buildWing(
  f: FighterFrame,
  rows: readonly PlanRow[],
  material: string,
  devices: readonly DeviceSpec[] = [],
  options: { capRoot?: boolean; capTip?: boolean; chordGrid?: number[] } = {},
): BuiltSurface {
  return buildSurface({
    stations: planStations(f, rows),
    material,
    devices,
    capRoot: options.capRoot ?? true,
    capTip: options.capTip ?? true,
    chordGrid: options.chordGrid ?? [0, 0.01, 0.04, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92, 1],
  });
}

/** A fin given by its root and tip chords; canted `cantDeg` outward (to the left for a left fin). */
export interface FinSpec {
  /** Lateral position of the root LE (positive left). */
  x: number;
  rootSt: number;
  rootH: number;
  rootChord: number;
  tipSt: number;
  tipH: number;
  tipChord: number;
  cantDeg: number;
  tc: number;
}

export function finStations(f: FighterFrame, spec: FinSpec): SurfaceStation[] {
  const c = spec.cantDeg * DEG;
  const up: V3 = [-Math.cos(c), Math.sin(c), 0];
  const span = spec.tipH - spec.rootH;
  const tipX = spec.x + Math.tan(c) * span;
  return [
    { s: 0, le: f.p(spec.rootSt, spec.x, spec.rootH), chord: spec.rootChord, tc: spec.tc, up },
    { s: span / Math.cos(c), le: f.p(spec.tipSt, tipX, spec.tipH), chord: spec.tipChord, tc: spec.tc * 0.8, up },
  ];
}

/** An all-moving surface (stabilator, canard): the whole built surface turns about `axis` through `pivot`. */
export function allMoving(node: string, surface: BuiltSurface, pivot: V3, axis: V3, extra: Map<string, Soup> = new Map()): BuiltDevice {
  const parts = new Map<string, Soup>();
  mergeParts(parts, surface.fixed);
  for (const d of surface.devices) mergeParts(parts, d.parts);
  mergeParts(parts, extra);
  return { node, parts, pivot, axis: normalize(axis) };
}

// ------------------------------------------------------------------------------------ nozzles

export interface NozzleSpec {
  /** Index of the engine in the aircraft data (the exit centre is the data's thrust point). */
  engine: number;
  /** Station of the petal hinge ring and of the front of the fixed shroud. */
  hingeSt: number;
  shroudSt: number;
  /** Radii: front of the shroud, hinge ring, exit (rest pose). */
  shroudRadius: number;
  hingeRadius: number;
  exitRadius: number;
  petals: number;
  /** Serrated (saw-tooth) trailing edges, F135 style: depth of the teeth, m. */
  serration?: number;
  /** Petal rotation per unit of nozzle opening, degrees (positive opens). */
  degPerUnit: number;
  /** Nozzle opening at which the rest pose is modelled (Telemetry.nozzle: 0.15 = MIL). */
  restOpening: number;
  shroudMaterial: string;
  /** Afterburner plume length (core to the last shock diamond), m. */
  flameLength: number;
}

/** Fixed parts of the nozzle (shroud, inner liner, flame holder) plus the petal and flame nodes registered on `b`. */
export function buildNozzle(f: FighterFrame, spec: NozzleSpec): Map<string, Soup> {
  const b = f.b;
  const exit = b.engine(spec.engine);
  const axisBack: V3 = [0, 0, -1];
  const centreAt = (station: number): V3 => [exit[0], exit[1], f.z(station)];
  const hinge = centreAt(spec.hingeSt);
  const seg = Math.max(spec.petals * 2, 24);
  const fixed = new Map<string, Soup>();
  // Shroud: closed body from the shroud front back to the hinge ring.
  const shroudLen = spec.hingeSt - spec.shroudSt;
  mergeParts(fixed, {
    [spec.shroudMaterial]: revolve(
      [
        [0, 0],
        [0, spec.shroudRadius],
        [shroudLen * 0.6, spec.shroudRadius * 0.98 + spec.hingeRadius * 0.02],
        [shroudLen, spec.hingeRadius * 1.02],
        [shroudLen, spec.hingeRadius * 0.86],
        [shroudLen - 0.02, 0],
      ],
      centreAt(spec.shroudSt),
      axisBack,
      seg,
    ),
  });
  // Liner seen through the exit: a dark tube, and the flame holder rings deeper in.
  mergeParts(fixed, {
    engineFace: revolve(
      [
        [0, 0],
        [0, spec.hingeRadius * 0.86],
        [0.55, spec.hingeRadius * 0.84],
        [0.6, 0],
      ],
      centreAt(spec.hingeSt - 0.5),
      axisBack,
      seg,
    ),
  });
  // Petals: external flaps round the ring, each its own node hinged at the ring.
  const n = spec.petals;
  const petals: { node: string; pivot: V3; axis: V3; parts: Map<string, Soup> }[] = [];
  const zHinge = hinge[2];
  const zExit = exit[2];
  const half = (Math.PI / n) * 1.08;
  const thick = 0.025;
  for (let i = 0; i < n; i++) {
    const phi = (i / n) * Math.PI * 2 + Math.PI / 2;
    const radial = (a: number): V3 => [Math.cos(a), Math.sin(a), 0];
    const rows = 6;
    const cols = 4;
    const outer: V3[][] = [];
    const inner: V3[][] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const rowO: V3[] = [];
      const rowI: V3[] = [];
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const a = phi - half + 2 * half * u;
        const tooth = spec.serration ? spec.serration * (1 - Math.abs(2 * u - 1)) : 0;
        const z = zHinge + (zExit - tooth - zHinge) * t;
        const rad = spec.hingeRadius + (spec.exitRadius - spec.hingeRadius) * t;
        const d = radial(a);
        rowO.push([hinge[0] + d[0] * rad, hinge[1] + d[1] * rad, z]);
        rowI.push([hinge[0] + d[0] * (rad - thick), hinge[1] + d[1] * (rad - thick), z]);
      }
      outer.push(rowO);
      inner.push(rowI);
    }
    const s = closedSlab(outer, inner);
    const d = radial(phi);
    const pivot: V3 = [hinge[0] + d[0] * spec.hingeRadius, hinge[1] + d[1] * spec.hingeRadius, zHinge];
    // Opening moves the trailing edge away from the axis: rotate about the clockwise tangent.
    const axis: V3 = [Math.sin(phi), -Math.cos(phi), 0];
    petals.push({ node: `nozzle_${spec.engine}_${i}`, pivot, axis, parts: new Map([['nozzleMetal', s]]) });
  }
  b.addNozzle(spec.engine, petals, spec.restOpening, spec.degPerUnit, {
    node: `ab_flame_${spec.engine}`,
    origin: exit,
    parts: buildFlame(exit, spec.exitRadius * 0.92, spec.flameLength),
  });
  return fixed;
}

/**
 * Afterburner flame at a nozzle exit, along -Z: the glowing flame holder seen through the exit,
 * a yellow-white core, a train of shock diamonds (spaced about 1.2 exit diameters, as in
 * photographs of afterburning jets) and the translucent orange plume.
 */
export function buildFlame(exit: V3, radius: number, length: number): Map<string, Soup> {
  const out = new Map<string, Soup>();
  const z0 = exit[2];
  const at = (dz: number): V3 => [exit[0], exit[1], z0 - dz];
  mergeParts(out, { abGlow: revolve([[0, 0], [0, radius * 0.97], [0.02, 0]], at(-0.35), [0, 0, 1], 24) });
  mergeParts(out, { abCore: tube(at(-0.05), at(length * 0.55), radius * 0.95, radius * 0.18, { segments: 20, capStart: true, capEnd: true }) });
  mergeParts(out, { abPlume: tube(at(0), at(length), radius * 1.05, radius * 0.45, { segments: 20, capStart: true, capEnd: true }) });
  const spacing = 2.4 * radius;
  const diamonds = Math.max(3, Math.floor((length * 0.85) / spacing));
  for (let i = 0; i < diamonds; i++) {
    const dz = spacing * (0.75 + i);
    const r = radius * (0.42 - 0.05 * i);
    if (r <= 0.05) break;
    mergeParts(out, { abDiamond: ellipsoid(at(dz), [r, r, spacing * 0.32], 14, 7) });
  }
  return out;
}

// ------------------------------------------------------------------------------------ canopy

export interface CanopyRow {
  st: number;
  /** Sill height (where the glass meets the fuselage) and crown height. */
  sill: number;
  top: number;
  /** Half width at the sill. */
  hw: number;
  /** Superellipse exponent of the cross-section (2 = elliptical bubble). */
  n?: number;
}

function canopySection(f: FighterFrame, r: CanopyRow, grow: number, points: number): V3[] {
  const out: V3[] = [];
  const e = 2 / (r.n ?? 2);
  for (let j = 0; j <= points; j++) {
    const a = (j / points) * Math.PI;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), e) * (r.hw + grow);
    const y = r.sill + Math.pow(s, e) * (r.top - r.sill + grow);
    out.push(f.p(r.st, x, y));
  }
  return out;
}

/** A closed glass bubble through `rows` (front first), with a flat floor at the sills. */
export function canopyGlass(f: FighterFrame, rows: readonly CanopyRow[], grow = 0, points = 16): Soup {
  const sections = rows.map((r) => canopySection(f, r, grow, points));
  const skin = new Soup().grid(sections);
  const floor = new Soup();
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i];
    const c = sections[i + 1];
    floor.quad(a[0], c[0], c[points], a[points]);
  }
  floor.orientToward([0, -1, 0]);
  const ends = new Soup();
  const cap = (ring: readonly V3[], facing: V3): void => {
    const centre = scale(add(ring[0], ring[points]), 0.5);
    const s = new Soup();
    for (let j = 0; j < points; j++) s.tri(centre, ring[j], ring[j + 1]);
    ends.append(s.orientToward(facing));
  };
  cap(sections[0], [0, 0, 1]);
  cap(sections[sections.length - 1], [0, 0, -1]);
  return skin.append(floor).append(ends).orientOutward();
}

/** A frame bow: a slice of the canopy section between two stations, standing proud of the glass. */
export function canopyBow(f: FighterFrame, a: CanopyRow, c: CanopyRow, thickness: number, points = 16): Soup {
  const outerA = canopySection(f, a, thickness, points);
  const outerC = canopySection(f, c, thickness, points);
  const innerA = canopySection(f, a, -thickness, points);
  const innerC = canopySection(f, c, -thickness, points);
  const s = new Soup();
  s.grid([outerA, outerC]);
  s.grid([innerC, innerA]);
  for (let j = 0; j < points; j++) {
    s.quad(innerA[j], outerA[j], outerA[j + 1], innerA[j + 1]);
    s.quad(outerC[j], innerC[j], innerC[j + 1], outerC[j + 1]);
  }
  s.quad(innerA[0], innerC[0], outerC[0], outerA[0]);
  s.quad(outerA[points], outerC[points], innerC[points], innerA[points]);
  return s.orientOutward();
}

/** Ejection seat (headrest, back, pan) seen through the canopy, centred on the eye's station. */
export function ejectionSeat(f: FighterFrame, eyeSt: number, eyeH: number, reclineDeg: number): Soup {
  const r = reclineDeg * DEG;
  const base = f.p(eyeSt + 0.32 + 0.55 * Math.sin(r), 0, eyeH - 0.85);
  const s = new Soup();
  const up: V3 = [0, Math.cos(r), -Math.sin(r)];
  const back = (t: number): V3 => add(base, scale(up, t));
  s.append(tube(back(0.1), back(0.95), 0.2, 0.17, { segments: 10, flatten: 0.35, up: [0, 0, 1] }));
  s.append(tube(back(0.92), back(1.12), 0.15, 0.14, { segments: 10, flatten: 0.6, up: [0, 0, 1] }));
  return s;
}

// ------------------------------------------------------------------------------------ gear

export interface FighterLegSpec extends GearLegSpec {
  /** Retraction: axis (unit) and angle, degrees. */
  axis: V3;
  angleDeg: number;
}

/**
 * A gear leg. The door rides on the leg: it is cut from the given body's skin where the stowed
 * leg lies (so it closes flush), then turned back to the extended pose with the leg.
 */
export function fighterLeg(
  b: AircraftBuild,
  id: 'nose' | 'mainL' | 'mainR',
  spec: FighterLegSpec,
  door: Soup | null,
  doorMaterial = 'greyMedium',
): void {
  const parts = buildGearLeg(spec);
  if (door !== null) {
    // The door is given where it lies when the leg is stowed; turn it back to the extended pose.
    mergeParts(parts, { [doorMaterial]: door.clone().rotate(spec.axis, -spec.angleDeg * DEG, spec.pivot) });
  }
  b.addGear(id, spec.pivot, spec.axis, spec.angleDeg, parts);
}

/**
 * Retraction that takes the axle from `extended` to `stowed` by one rotation about an axis
 * through `pivot` (the two points must be the same distance from the pivot).
 */
export function retraction(pivot: V3, extended: V3, stowed: V3): { axis: V3; angleDeg: number } {
  const u = sub(extended, pivot);
  const v = sub(stowed, pivot);
  const lu = Math.hypot(u[0], u[1], u[2]);
  const lv = Math.hypot(v[0], v[1], v[2]);
  if (Math.abs(lu - lv) > 0.02) throw new Error(`retraction: leg length ${lu.toFixed(3)} vs ${lv.toFixed(3)}`);
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv);
  return { axis: normalize(cross(u, v)), angleDeg: (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI };
}

/**
 * The point on the ray from `pivot` towards `target` at the leg's length (pivot to `axle`), so
 * a stowed axle position chosen by eye is reachable by one rotation of the leg.
 */
export function reach(pivot: V3, axle: V3, target: V3): V3 {
  const length = Math.hypot(axle[0] - pivot[0], axle[1] - pivot[1], axle[2] - pivot[2]);
  const d = sub(target, pivot);
  const l = Math.hypot(d[0], d[1], d[2]);
  return add(pivot, scale(d, length / l));
}

/** A body shape following a duct's rings (for stowage checks against a nacelle). */
export function ductShape(f: FighterFrame, rings: readonly DuctRing[]): BodyShape {
  return bodyShape(
    f,
    rings.map((r) => ({ st: r.st, top: r.h + r.hh, bottom: r.h - r.hh, hw: r.hw, x: r.x, nTop: r.n, nBottom: r.n })),
  );
}

/** A boxy slab standing for a wing root (stations st0..st1, lateral centre x +- hw, heights bottom..top), for stowage checks. */
export function slabShape(f: FighterFrame, st0: number, st1: number, x: number, hw: number, bottom: number, top: number): BodyShape {
  const row = (st: number): BodyRow => ({ st, top, bottom, hw, x, nTop: 8, nBottom: 8 });
  return bodyShape(f, [row(st0), row(st1)]);
}

/**
 * How far a model point lies outside a body (0 inside): the distance along the ray from the
 * section centre beyond the superellipse skin, plus the distance past either end.
 */
export function outsideBody(f: FighterFrame, shape: BodyShape, p: V3): number {
  const zMax = f.z(shape.first);
  const zMin = f.z(shape.last);
  let z = p[2];
  let dz = 0;
  if (z > zMax) {
    dz = z - zMax;
    z = zMax;
  } else if (z < zMin) {
    dz = zMin - z;
    z = zMin;
  }
  const top = shape.top(z);
  const bottom = shape.bottom(z);
  const mid = bottom + (top - bottom) * (shape.widest ? shape.widest(z) : 0.5);
  const hw = shape.halfWidth(z);
  const x = Math.abs(p[0] - shape.centreX(z));
  const dy = p[1] - mid;
  const half = dy >= 0 ? top - mid : mid - bottom;
  const r = Math.hypot(x, dy);
  if (half < 1e-4 || hw < 1e-4) return Math.hypot(r, dz);
  const n = dy >= 0 ? shape.nTop?.(z) ?? 2 : shape.nBottom?.(z) ?? 2;
  const k = ((x / hw) ** n + (Math.abs(dy) / half) ** n) ** (1 / n);
  const radial = k > 1 ? r * (1 - 1 / k) : 0;
  return Math.hypot(radial, dz);
}

/** Distinct vertices of a gear leg (strut, fork and wheels; or one material), merged on a 1 cm grid. */
function legPoints(spec: GearLegSpec, only?: string): V3[] {
  const seen = new Map<string, V3>();
  for (const [material, soup] of buildGearLeg(spec)) {
    if (only !== undefined && material !== only) continue;
    const v = soup.data;
    for (let i = 0; i < v.length; i += 3) {
      const k = `${Math.round(v[i] * 100)},${Math.round(v[i + 1] * 100)},${Math.round(v[i + 2] * 100)}`;
      if (!seen.has(k)) seen.set(k, [v[i], v[i + 1], v[i + 2]]);
    }
  }
  return [...seen.values()];
}

/** Stowed leg points for a retraction about `axis` through the pivot. */
function stowedPoints(points: readonly V3[], pivot: V3, axis: V3, angleDeg: number): V3[] {
  return points.map((p) => add(pivot, rotateAbout(sub(p, pivot), axis, angleDeg * DEG)));
}

export interface Stowage {
  /** The hinge used (the drawn pivot, possibly raised into the airframe to make room). */
  pivot: V3;
  /** Retraction axis and angle that put the leg there. */
  axis: V3;
  angleDeg: number;
  /** Largest distance of the stowed leg outside the bodies, m (0 = fully inside). */
  protrusion: number;
  /** Bounds of the stowed wheels (model frame), for the door. */
  min: V3;
  max: V3;
}

export interface StowOptions {
  /** Search half-extent of the stowed axle around the drawn position, model x, y, z (m). */
  range?: V3;
  /** Heights (m) by which the hinge may be raised into the airframe (a longer strut, the same contact). */
  raise?: readonly number[];
  /** Points this close to the hinge are not checked (a hinge under a wing root, inside the wing). */
  ignoreWithin?: number;
}

/**
 * Where a leg stows: searches retraction targets around `preferred` (the stowed axle as drawn),
 * and optionally a higher hinge, for the pose that leaves least of the leg outside the given
 * bodies, keeping close to the drawing and to a 90-degree swing. A target on the centre line
 * stays on it (nose legs).
 */
export function stowInside(f: FighterFrame, bodies: readonly BodyShape[], spec: GearLegSpec, preferred: V3, options: StowOptions = {}): Stowage {
  const range = options.range ?? [0.3, 0.3, 1.0];
  const ignore = options.ignoreWithin ?? 0;
  const axle: V3 = [spec.contact[0], spec.contact[1] + spec.wheelRadius, spec.contact[2]];
  const steps = (half: number, step: number): number[] => (half <= 0 ? [0] : linspace(-half, half, Math.round((2 * half) / step) + 1));
  const xs = Math.abs(preferred[0]) < 1e-6 ? [0] : steps(range[0], 0.05);
  let best: Stowage | null = null;
  let bestScore = Infinity;
  for (const raise of options.raise ?? [0]) {
    const pivot: V3 = [spec.pivot[0], spec.pivot[1] + raise, spec.pivot[2]];
    const points = legPoints({ ...spec, pivot }).filter((p) => Math.hypot(p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]) > ignore);
    for (const dx of xs) {
      for (const dy of steps(range[1], 0.05)) {
        for (const dz of steps(range[2], 0.1)) {
          const target = reach(pivot, axle, add(preferred, [dx, dy + raise, dz]));
          const { axis, angleDeg } = retraction(pivot, axle, target);
          if (!Number.isFinite(angleDeg) || angleDeg < 45 || angleDeg > 125) continue;
          const penalty = 0.01 * Math.hypot(dx, dy, dz) + 0.05 * raise + 0.0005 * Math.abs(angleDeg - 90);
          const stowed = stowedPoints(points, pivot, axis, angleDeg);
          let protrusion = 0;
          for (const p of stowed) {
            let d = Infinity;
            for (const body of bodies) d = Math.min(d, outsideBody(f, body, p));
            protrusion = Math.max(protrusion, d);
            if (protrusion + penalty > bestScore) break;
          }
          const score = protrusion + penalty;
          if (score < bestScore) {
            bestScore = score;
            // The door covers the wheels' footprint: the strut above them lies deeper in the bay.
            const all = stowedPoints(legPoints({ ...spec, pivot }, 'tyre'), pivot, axis, angleDeg);
            const min: V3 = [Infinity, Infinity, Infinity];
            const max: V3 = [-Infinity, -Infinity, -Infinity];
            for (const p of all) {
              for (let k = 0; k < 3; k++) {
                min[k] = Math.min(min[k], p[k]);
                max[k] = Math.max(max[k], p[k]);
              }
            }
            best = { pivot, axis, angleDeg, protrusion, min, max };
          }
        }
      }
    }
  }
  if (best === null) throw new Error('stowInside: no retraction found');
  return best;
}

/** A door on a body's lower skin covering a stowed leg's footprint (plus `margin`). */
export function stowedDoor(shape: BodyShape, s: Stowage, margin = 0.04): Soup {
  return skinPanel(shape, s.max[2] + margin, s.min[2] - margin, s.min[0] - margin, s.max[0] + margin, false, 0.015, 0.012);
}

/** A flat door under a flat-bottomed duct covering a stowed leg's footprint, its top at drawing height `h`. */
export function stowedPlate(f: FighterFrame, s: Stowage, h: number, margin = 0.04): Soup {
  return flatPlate(f, f.st(s.max[2] + margin), f.st(s.min[2] - margin), s.max[0] + margin, s.min[0] - margin, h, 0.012);
}

/**
 * A door made by `make` for the stowed footprint, shortened (fore or aft, whichever helps) until
 * it clears the ground by `clearance` when the leg is down: the door rides on the leg, so its
 * outer edge swings down beside the wheel.
 */
export function fitDoor(make: (s: Stowage) => Soup, s: Stowage, contact: V3, clearance = 0.15): Soup {
  const lowest = (door: Soup): number => {
    const v = door.clone().rotate(s.axis, -s.angleDeg * DEG, s.pivot).data;
    let low = Infinity;
    for (let i = 1; i < v.length; i += 3) low = Math.min(low, v[i]);
    return low;
  };
  let cur = s;
  let door = make(cur);
  for (let i = 0; i < 12 && lowest(door) < contact[1] + clearance; i++) {
    const fore = { ...cur, max: [cur.max[0], cur.max[1], cur.max[2] - 0.05] as V3 };
    const aft = { ...cur, min: [cur.min[0], cur.min[1], cur.min[2] + 0.05] as V3 };
    const a = make(fore);
    const b = make(aft);
    if (lowest(a) >= lowest(b)) {
      cur = fore;
      door = a;
    } else {
      cur = aft;
      door = b;
    }
  }
  return door;
}

/** Build log line for a leg's stowage. */
export function stowNote(id: string, leg: string, s: Stowage): string {
  return `${id} ${leg}: hinge y ${s.pivot[1].toFixed(2)}, retracts ${s.angleDeg.toFixed(1)} deg, ${(s.protrusion * 100).toFixed(1)} cm outside the airframe when stowed`;
}

/** A flat horizontal plate (a door under a flat-bottomed duct), `thickness` thick, its top at model height y. */
export function flatPlate(f: FighterFrame, st0: number, st1: number, x0: number, x1: number, h: number, thickness: number): Soup {
  const a = f.p(st0, x0, h);
  const c = f.p(st1, x1, h);
  const lo: V3 = [Math.min(a[0], c[0]), a[1] - thickness, Math.min(a[2], c[2])];
  const hi: V3 = [Math.max(a[0], c[0]), a[1], Math.max(a[2], c[2])];
  const s = new Soup();
  const [x0m, y0, z0] = lo;
  const [x1m, y1, z1] = hi;
  s.quad([x0m, y0, z1], [x1m, y0, z1], [x1m, y1, z1], [x0m, y1, z1]);
  s.quad([x1m, y0, z0], [x0m, y0, z0], [x0m, y1, z0], [x1m, y1, z0]);
  s.quad([x1m, y0, z1], [x1m, y0, z0], [x1m, y1, z0], [x1m, y1, z1]);
  s.quad([x0m, y0, z0], [x0m, y0, z1], [x0m, y1, z1], [x0m, y1, z0]);
  s.quad([x0m, y1, z1], [x1m, y1, z1], [x1m, y1, z0], [x0m, y1, z0]);
  s.quad([x0m, y0, z0], [x1m, y0, z0], [x1m, y0, z1], [x0m, y0, z1]);
  return s;
}

/** Re-paint parts by the way each triangle faces: up (normal y above `threshold`) -> `upper`, else `lower`. */
export function paintByFacing(parts: Map<string, Soup>, upper: string, lower: string, threshold = 0): Map<string, Soup> {
  const out = new Map<string, Soup>();
  const put = (k: string, a: V3, c: V3, d: V3): void => {
    let s = out.get(k);
    if (!s) {
      s = new Soup();
      out.set(k, s);
    }
    s.tri(a, c, d);
  };
  for (const [, soup] of parts) {
    const v = soup.data;
    for (let i = 0; i < v.length; i += 9) {
      const a: V3 = [v[i], v[i + 1], v[i + 2]];
      const c: V3 = [v[i + 3], v[i + 4], v[i + 5]];
      const d: V3 = [v[i + 6], v[i + 7], v[i + 8]];
      const n = normalize(cross(sub(c, a), sub(d, a)));
      put(n[1] > threshold ? upper : lower, a, c, d);
    }
  }
  return out;
}

/** Half width of a body at a height (model y) at station z (0 above the crown or below the keel). */
export function bodyHalfWidthAt(shape: FuselageShape, z: number, y: number): number {
  if (y >= shape.top(z) || y <= shape.bottom(z)) return 0;
  let lo = -Math.PI / 2;
  let hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (fuselagePoint(shape, z, m)[1] < y) lo = m;
    else hi = m;
  }
  return fuselagePoint(shape, z, (lo + hi) / 2)[0];
}

/**
 * A thin closed panel lying on a body's skin between stations z0..z1 (model z) and lateral
 * x0..x1 (left positive) on its lower (or upper) half, `lift` off the skin, `thickness` thick.
 */
export function skinPanel(shape: BodyShape, z0: number, z1: number, x0: number, x1: number, upper: boolean, lift: number, thickness: number): Soup {
  const nu = Math.max(2, Math.ceil(Math.abs(z1 - z0) / 0.15));
  const nv = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 0.12));
  const outer: V3[][] = [];
  const inner: V3[][] = [];
  for (let i = 0; i <= nu; i++) {
    const z = z0 + ((z1 - z0) * i) / nu;
    const cx = shape.centreX(z);
    const rowO: V3[] = [];
    const rowI: V3[] = [];
    for (let j = 0; j <= nv; j++) {
      const x = x0 + ((x1 - x0) * j) / nv - cx;
      const hw = shape.halfWidth(z);
      const xc = Math.min(Math.max(x, -hw * 0.999), hw * 0.999);
      const left = xc >= 0;
      let t = thetaAtX(shape, z, Math.abs(xc), upper);
      if (!left) t = Math.PI - t;
      const p = fuselagePoint(shape, z, t);
      const nrm = fuselageNormal(shape, z, t);
      const base: V3 = [p[0] + cx, p[1], p[2]];
      rowO.push(add(base, scale(nrm, lift + thickness)));
      rowI.push(add(base, scale(nrm, lift)));
    }
    outer.push(rowO);
    inner.push(rowI);
  }
  return closedSlab(outer, inner);
}

/**
 * A closed slab between two matching point grids (rows x columns): both faces and the four
 * edge strips, wound consistently and turned outward.
 */
export function closedSlab(outer: readonly (readonly V3[])[], inner: readonly (readonly V3[])[]): Soup {
  const rows = outer.length - 1;
  const cols = outer[0].length - 1;
  const s = new Soup();
  s.grid(outer);
  s.grid(inner.map((r) => [...r].reverse()));
  // Each strip runs its shared edges opposite to the faces' grid edges.
  for (let j = 0; j < cols; j++) {
    s.quad(outer[0][j + 1], inner[0][j + 1], inner[0][j], outer[0][j]);
    s.quad(outer[rows][j], inner[rows][j], inner[rows][j + 1], outer[rows][j + 1]);
  }
  for (let i = 0; i < rows; i++) {
    s.quad(inner[i][0], inner[i + 1][0], outer[i + 1][0], outer[i][0]);
    s.quad(inner[i + 1][cols], inner[i][cols], outer[i][cols], outer[i + 1][cols]);
  }
  return s.orientOutward();
}

/**
 * A panel cut from a body's skin between section angles theta0..theta1 (radians, left half
 * convention of `fuselagePoint`) and stations z0 (front, the hinge) .. z1, `thickness` thick
 * and `lift` off the skin. Returns the panel and its hinge line (front edge) for a node.
 */
export function bodyPanel(
  shape: BodyShape,
  z0: number,
  z1: number,
  theta0: number,
  theta1: number,
  lift: number,
  thickness: number,
): { soup: Soup; hingeA: V3; hingeB: V3 } {
  const nu = Math.max(2, Math.ceil(Math.abs(z1 - z0) / 0.12));
  const nv = Math.max(2, Math.ceil(Math.abs(theta1 - theta0) / 0.12));
  const outer: V3[][] = [];
  const inner: V3[][] = [];
  const at = (z: number, t: number, off: number): V3 => {
    const p = fuselagePoint(shape, z, t);
    const n = fuselageNormal(shape, z, t);
    return add([p[0] + shape.centreX(z), p[1], p[2]], scale(n, off));
  };
  for (let i = 0; i <= nu; i++) {
    const z = z0 + ((z1 - z0) * i) / nu;
    const rowO: V3[] = [];
    const rowI: V3[] = [];
    for (let j = 0; j <= nv; j++) {
      const t = theta0 + ((theta1 - theta0) * j) / nv;
      rowO.push(at(z, t, lift + thickness));
      rowI.push(at(z, t, lift));
    }
    outer.push(rowO);
    inner.push(rowI);
  }
  const s = new Soup();
  s.grid(outer);
  s.grid(inner.map((r) => [...r].reverse()));
  for (let j = 0; j < nv; j++) {
    s.quad(outer[0][j], inner[0][j], inner[0][j + 1], outer[0][j + 1]);
    s.quad(outer[nu][j + 1], inner[nu][j + 1], inner[nu][j], outer[nu][j]);
  }
  for (let i = 0; i < nu; i++) {
    s.quad(outer[i + 1][0], inner[i + 1][0], inner[i][0], outer[i][0]);
    s.quad(outer[i][nv], inner[i][nv], inner[i + 1][nv], outer[i + 1][nv]);
  }
  s.orientOutward();
  return { soup: s, hingeA: at(z0, theta0, lift), hingeB: at(z0, theta1, lift) };
}

// ------------------------------------------------------------------------------------ odds and ends

/** Pitot / air-data probe: a thin tapered tube from `base` to `tip`. */
export function probe(base: V3, tip: V3, radius: number): Soup {
  return tube(base, tip, radius, radius * 0.35, { segments: 8 });
}

/** A wingtip launch rail (empty): a slim box-section rail with a tapered nose, from st0 to st1. */
export function tipRail(f: FighterFrame, x: number, h: number, st0: number, st1: number, width: number, height: number): Soup {
  const a = f.p(st0, x, h);
  const c = f.p(st1, x, h);
  const s = new Soup();
  s.append(tube(add(a, [0, 0, 0.25]), a, 0.001, width / 2, { segments: 10, flatten: height / width, up: [0, 1, 0], capStart: false }));
  s.append(tube(a, c, width / 2, width / 2, { segments: 10, flatten: height / width, up: [0, 1, 0] }));
  return s;
}

/** A blade antenna or small fence: a thin swept slab. */
export function blade(f: FighterFrame, st: number, x: number, h: number, length: number, heightUp: number, thickness: number): Soup {
  const base = f.p(st, x, h);
  return loft(
    [
      [add(base, [thickness / 2, 0, 0]), add(base, [-thickness / 2, 0, 0]), add(base, [-thickness / 2, 0, -length]), add(base, [thickness / 2, 0, -length])],
      [
        add(base, [thickness / 4, heightUp, -length * 0.55]),
        add(base, [-thickness / 4, heightUp, -length * 0.55]),
        add(base, [-thickness / 4, heightUp, -length * 0.85]),
        add(base, [thickness / 4, heightUp, -length * 0.85]),
      ],
    ],
    { capStart: true, capEnd: true },
  );
}

/** A rotation of `v` about `axis` through `pivot` (degrees), for placing hinged parts. */
export function turned(v: V3, axis: V3, deg: number, pivot: V3): V3 {
  return add(rotateAbout(sub(v, pivot), normalize(axis), deg * DEG), pivot);
}

/** Unit vector perpendicular to a and b (a x b normalised). */
export function perpendicular(a: V3, c: V3): V3 {
  return normalize(cross(a, c));
}

export { cylinder, linspace };
