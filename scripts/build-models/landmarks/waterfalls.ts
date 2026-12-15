/**
 * Falling water for the waterfall landmarks (niagara-falls, iguazu-falls, victoria-falls): a
 * curtain of white water hanging from the brink and arcing out as it falls, the smooth water
 * running to the brink, the foam where it lands and a veil of spray. Everything is
 * semi-transparent and double-sided, and has no collision (aircraft fly through spray).
 * Geometry in the model frame (types.ts); the brink is a polyline of (x, z) points.
 */
import { ellipsoid } from '../lib/primitives';
import { Soup } from '../lib/soup';
import type { V3 } from '../lib/vec';
import type { CollisionShape } from '../../../src/engine/world/landmarks/shapes';
import { beamShape } from './parts';

/** Materials the falls use: add them to the model's palette. */
export const WATERFALL_PALETTE = {
  fallingWater: { color: '#f4f8fa', metallic: 0, roughness: 0.35, opacity: 0.82, doubleSided: true },
  river: { color: '#4f7f86', metallic: 0.1, roughness: 0.12, opacity: 0.88, doubleSided: true },
  foam: { color: '#e9f1f3', metallic: 0, roughness: 0.6, opacity: 0.72, doubleSided: true },
  spray: { color: '#ffffff', metallic: 0, roughness: 0.9, opacity: 0.26, doubleSided: true },
  rock: { color: '#6e6a62', metallic: 0, roughness: 0.95 },
};
export type WaterfallMaterial = keyof typeof WATERFALL_PALETTE;

export interface FallSpec {
  /** The brink, model (x, z), in either direction; resampled to `spacingM`. */
  crest: readonly (readonly [number, number])[];
  /** A point on the downstream side of the brink (the plunge pool): the water falls toward it. */
  downstream: readonly [number, number];
  /** Model y of the water at the brink. */
  top: number;
  /** Model y where the falling water lands (the pool, or the top of a boulder slope). */
  bottom: number;
  /** Model y of the water below the falls. */
  pool: number;
  /** How far out from the brink the water lands, metres. */
  throwM: number;
  /** Width of a boulder slope (talus) from where the water lands down to the pool, metres. */
  talusM?: number;
  /** Length of the smooth water drawn above the brink and of the foam below it, metres. */
  approachM?: number;
  foamM?: number;
  spacingM?: number;
}

function resample(line: readonly (readonly [number, number])[], spacing: number): [number, number][] {
  const out: [number, number][] = [[line[0][0], line[0][1]]];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / spacing));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** Unit normals of a polyline, smoothed over neighbours, all on the side of `toward`. */
function normals(line: readonly [number, number][], toward: readonly [number, number]): [number, number][] {
  const raw = line.map((_, i): [number, number] => {
    const a = line[Math.max(i - 1, 0)];
    const b = line[Math.min(i + 1, line.length - 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    return [dz / len, -dx / len];
  });
  // One side for the whole line: the side the downstream point is on, from the middle of the line.
  const mid = Math.floor(line.length / 2);
  const side = (toward[0] - line[mid][0]) * raw[mid][0] + (toward[1] - line[mid][1]) * raw[mid][1] >= 0 ? 1 : -1;
  return raw.map((_, i) => {
    let sx = 0;
    let sz = 0;
    for (let k = -2; k <= 2; k++) {
      const n = raw[Math.min(Math.max(i + k, 0), raw.length - 1)];
      sx += n[0];
      sz += n[1];
    }
    const len = Math.hypot(sx, sz) || 1;
    return [(side * sx) / len, (side * sz) / len];
  });
}

/** The falls of one brink, by material. */
export function waterfall(spec: FallSpec): Partial<Record<WaterfallMaterial, Soup>> {
  const line = resample(spec.crest, spec.spacingM ?? 8);
  const ns = normals(line, spec.downstream);
  const at = (i: number, out: number, y: number): V3 => [line[i][0] + ns[i][0] * out, y, line[i][1] + ns[i][1] * out];
  const drop = spec.top - spec.bottom;
  // The curtain: rows down the fall, the water arcing out (horizontal ~ time, drop ~ time squared).
  const fractions = [0, 0.04, 0.12, 0.25, 0.42, 0.62, 0.82, 1];
  const rows = fractions.map((f) => line.map((_, i) => at(i, spec.throwM * Math.sqrt(f), spec.top - drop * f)));
  const curtain = new Soup().grid(rows);
  // The smooth water running to the brink, bending over it.
  const approach = spec.approachM ?? 25;
  const lip = new Soup().grid([line.map((_, i) => at(i, -approach, spec.top + 0.15)), line.map((_, i) => at(i, -2, spec.top + 0.1)), line.map((_, i) => at(i, 0, spec.top))]);
  // Where it lands: a boulder slope (if any), then foam spreading on the pool.
  const talus = spec.talusM ?? 0;
  const parts: Partial<Record<WaterfallMaterial, Soup>> = { fallingWater: curtain, river: lip };
  if (talus > 0) {
    parts.rock = new Soup().grid([
      line.map((_, i) => at(i, spec.throwM - 2, spec.bottom - 0.5)),
      line.map((_, i) => at(i, spec.throwM + talus * 0.4, spec.bottom - (spec.bottom - spec.pool) * 0.55)),
      line.map((_, i) => at(i, spec.throwM + talus, spec.pool - 1)),
    ]);
    parts.rock.orientToward([0, 1, 0]);
  }
  const foamFrom = spec.throwM + talus;
  const foamTo = foamFrom + (spec.foamM ?? 45);
  parts.foam = new Soup().grid([line.map((_, i) => at(i, foamFrom - 3, spec.pool + 0.4)), line.map((_, i) => at(i, foamTo, spec.pool + 0.25))]);
  // Spray: soft white clouds along the foot of the falls, about every 45 m.
  const spray = new Soup();
  const every = Math.max(1, Math.round(45 / (spec.spacingM ?? 8)));
  const height = Math.max(spec.top - spec.pool, 10);
  for (let i = Math.floor(every / 2); i < line.length; i += every) {
    const c = at(i, foamFrom + 6, spec.pool + height * 0.28);
    spray.append(ellipsoid(c, [26, height * 0.4, 20], 10, 5));
  }
  parts.spray = spray;
  return parts;
}

/** Span of a brink as given (before resampling) along model x (axis 0) or z (axis 1), metres. */
export function crestSpan(spec: FallSpec, axis: 0 | 1): number {
  const v = spec.crest.map((p) => p[axis]);
  return Math.max(...v) - Math.min(...v);
}

/** Merge per-material soups. */
export function mergeParts(...all: Partial<Record<WaterfallMaterial, Soup>>[]): Partial<Record<WaterfallMaterial, Soup>> {
  const out: Partial<Record<WaterfallMaterial, Soup>> = {};
  for (const p of all) {
    for (const [k, s] of Object.entries(p) as [WaterfallMaterial, Soup][]) (out[k] ??= new Soup()).append(s);
  }
  return out;
}

/**
 * Collision for the boulder slope (talus) of a fall that has one: boxes along the brink,
 * from the pool up to halfway to where the water lands (the water itself has none).
 */
export function talusShapes(spec: FallSpec, segmentM = 60): CollisionShape[] {
  const talus = spec.talusM ?? 0;
  if (talus <= 0) return [];
  const line = resample(spec.crest, segmentM);
  const ns = normals(line, spec.downstream);
  const out = spec.throwM + talus * 0.5;
  const yMid = (spec.pool + (spec.bottom + spec.pool) / 2) / 2;
  const depth = (spec.bottom + spec.pool) / 2 - spec.pool + 2;
  const shapes: CollisionShape[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a: V3 = [line[i][0] + ns[i][0] * out, yMid, line[i][1] + ns[i][1] * out];
    const b: V3 = [line[i + 1][0] + ns[i + 1][0] * out, yMid, line[i + 1][1] + ns[i + 1][1] * out];
    shapes.push(beamShape(a, b, talus * 0.8, depth, [0, 1, 0]));
  }
  return shapes;
}

/**
 * Collision for the rock lip of a brink: boxes just upstream of it, under the water running to
 * the edge (for falls without a talus; the water itself has none).
 */
export function brinkShapes(spec: FallSpec, segmentM = 60): CollisionShape[] {
  const line = resample(spec.crest, segmentM);
  const ns = normals(line, spec.downstream);
  const shapes: CollisionShape[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a: V3 = [line[i][0] - ns[i][0] * 6, spec.top - 4.5, line[i][1] - ns[i][1] * 6];
    const b: V3 = [line[i + 1][0] - ns[i + 1][0] * 6, spec.top - 4.5, line[i + 1][1] - ns[i + 1][1] * 6];
    shapes.push(beamShape(a, b, 11, 8, [0, 1, 0]));
  }
  return shapes;
}
