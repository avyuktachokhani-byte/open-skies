/**
 * Where a landmark model stands on the globe: the anchor frame (model frame <-> ECEF), the
 * Cesium model matrix, ground heights from terrain samples, and the building-exclusion zones.
 * Pure (no Cesium, no DOM).
 *
 * The model frame (shapes.ts) is attached to the anchor's local east-north-up frame at the
 * placed ground height, turned by the heading:
 *   +Z (forward) = sin(h) east + cos(h) north
 *   +X (left)    = -cos(h) east + sin(h) north
 *   +Y (up)      = the ellipsoid normal at the anchor
 * It is a rigid frame: the model is flat, as drawn by Cesium; over a 1.4 km half-length bridge
 * the ellipsoid falls away 15 cm below it, which is ignored.
 */
import { ecefToGeodetic, geodeticToEcef, type Geodetic } from '@/lib/geo/ecef';
import { ecefToEnuMatrix } from '@/lib/geo/frames';
import { meridianRadius, primeVerticalRadius, type Mat3, type Vec3 } from '@/lib/geo/wgs84';
import type { ExclusionZone } from '../buildings/exclusions';
import type { ShapeVec2, ShapeVec3 } from './shapes';
import type { GroundRule, GroundSampling, LandmarkExclusion, LandmarkModelEntry } from './types';

const DEG = Math.PI / 180;

export interface AnchorFrame {
  latRad: number;
  lonRad: number;
  /** Ellipsoidal height of the model origin, metres. */
  heightM: number;
  headingRad: number;
  /** Model origin, ECEF metres. */
  origin: Vec3;
  /** The model's +X (left), +Y (up) and +Z (forward) axes in ECEF. */
  left: Vec3;
  up: Vec3;
  forward: Vec3;
  /** Metres per radian of latitude and of longitude at the anchor (for quick distance checks). */
  metresPerLat: number;
  metresPerLon: number;
}

/** The frame of a model whose origin is at (latRad, lonRad, heightM) and whose +Z points along headingDeg. */
export function anchorFrame(latRad: number, lonRad: number, heightM: number, headingDeg: number): AnchorFrame {
  const enu: Mat3 = ecefToEnuMatrix(latRad, lonRad, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const h = headingDeg * DEG;
  const s = Math.sin(h);
  const c = Math.cos(h);
  const east: Vec3 = [enu[0], enu[1], enu[2]];
  const north: Vec3 = [enu[3], enu[4], enu[5]];
  const up: Vec3 = [enu[6], enu[7], enu[8]];
  return {
    latRad,
    lonRad,
    heightM,
    headingRad: h,
    origin: geodeticToEcef(latRad, lonRad, heightM, [0, 0, 0]),
    forward: [s * east[0] + c * north[0], s * east[1] + c * north[1], s * east[2] + c * north[2]],
    left: [-c * east[0] + s * north[0], -c * east[1] + s * north[1], -c * east[2] + s * north[2]],
    up,
    metresPerLat: meridianRadius(latRad),
    metresPerLon: primeVerticalRadius(latRad) * Math.cos(latRad),
  };
}

/** Model-frame point to ECEF. Writes into and returns `out`. */
export function modelToEcef(frame: AnchorFrame, p: ShapeVec3, out: Vec3): Vec3 {
  const { origin, left, up, forward } = frame;
  out[0] = origin[0] + p[0] * left[0] + p[1] * up[0] + p[2] * forward[0];
  out[1] = origin[1] + p[0] * left[1] + p[1] * up[1] + p[2] * forward[1];
  out[2] = origin[2] + p[0] * left[2] + p[1] * up[2] + p[2] * forward[2];
  return out;
}

/** ECEF point to the model frame. Writes into and returns `out`. */
export function ecefToModel(frame: AnchorFrame, p: Vec3, out: Vec3): Vec3 {
  const x = p[0] - frame.origin[0];
  const y = p[1] - frame.origin[1];
  const z = p[2] - frame.origin[2];
  const { left, up, forward } = frame;
  out[0] = left[0] * x + left[1] * y + left[2] * z;
  out[1] = up[0] * x + up[1] * y + up[2] * z;
  out[2] = forward[0] * x + forward[1] * y + forward[2] * z;
  return out;
}

/** ECEF direction to the model frame. Writes into and returns `out`. */
export function ecefDirectionToModel(frame: AnchorFrame, d: Vec3, out: Vec3): Vec3 {
  const { left, up, forward } = frame;
  const x = d[0];
  const y = d[1];
  const z = d[2];
  out[0] = left[0] * x + left[1] * y + left[2] * z;
  out[1] = up[0] * x + up[1] * y + up[2] * z;
  out[2] = forward[0] * x + forward[1] * y + forward[2] * z;
  return out;
}

/**
 * Cesium's model matrix for the GLB (16 numbers, column-major). Cesium turns a glTF into its
 * own model frame on load (up axis Y -> Z, forward axis Z -> X), so a glTF point (x, y, z)
 * arrives as (z, x, y): the columns are forward, left, up and the origin.
 */
export function cesiumModelMatrix(frame: AnchorFrame, out: number[] = new Array<number>(16)): number[] {
  const { forward, left, up, origin } = frame;
  out[0] = forward[0];
  out[1] = forward[1];
  out[2] = forward[2];
  out[3] = 0;
  out[4] = left[0];
  out[5] = left[1];
  out[6] = left[2];
  out[7] = 0;
  out[8] = up[0];
  out[9] = up[1];
  out[10] = up[2];
  out[11] = 0;
  out[12] = origin[0];
  out[13] = origin[1];
  out[14] = origin[2];
  out[15] = 1;
  return out;
}

const scratchEcef: Vec3 = [0, 0, 0];
const scratchGeodetic: Geodetic = { lat: 0, lon: 0, height: 0 };

/**
 * Geodetic position (radians) of the model-frame ground point (x, 0, z) of a model anchored
 * at (latRad, lonRad) with the given heading (the height does not matter here).
 */
export function modelPointToGeodetic(frame: AnchorFrame, point: ShapeVec2): { latRad: number; lonRad: number } {
  modelToEcef(frame, [point[0], 0, point[1]], scratchEcef);
  ecefToGeodetic(scratchEcef[0], scratchEcef[1], scratchEcef[2], scratchGeodetic);
  return { latRad: scratchGeodetic.lat, lonRad: scratchGeodetic.lon };
}

/** Combines terrain samples by a rule. @throws on an empty list. */
export function combineGround(heights: readonly number[], rule: GroundRule): number {
  if (heights.length === 0) {
    throw new Error('No ground samples.');
  }
  switch (rule) {
    case 'min':
      return Math.min(...heights);
    case 'mean':
      return heights.reduce((sum, h) => sum + h, 0) / heights.length;
    case 'median': {
      const sorted = [...heights].sort((a, b) => a - b);
      const middle = sorted.length >> 1;
      return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }
  }
}

/** The building-exclusion zones of a model at its anchor (radians), for `buildingExclusions`. */
export function exclusionZones(frame: AnchorFrame, exclusions: readonly LandmarkExclusion[]): ExclusionZone[] {
  return exclusions.map((exclusion): ExclusionZone => {
    if (exclusion.kind === 'circle') {
      const centre = modelPointToGeodetic(frame, exclusion.centre);
      return { kind: 'circle', latRad: centre.latRad, lonRad: centre.lonRad, radiusM: exclusion.radiusM };
    }
    return { kind: 'polygon', vertices: exclusion.points.map((point) => modelPointToGeodetic(frame, point)) };
  });
}

/** Horizontal distance in metres from the anchor to a point (radians), on the local tangent plane. */
export function distanceFromAnchor(frame: AnchorFrame, latRad: number, lonRad: number): number {
  let dLon = lonRad - frame.lonRad;
  dLon -= 2 * Math.PI * Math.round(dLon / (2 * Math.PI));
  return Math.hypot((latRad - frame.latRad) * frame.metresPerLat, dLon * frame.metresPerLon);
}

export interface GeoPoint {
  latRad: number;
  lonRad: number;
}

/** Where the terrain is read to place a model: the main samples and each part's. */
export interface GroundSamplePoints {
  main: GeoPoint[];
  parts: GeoPoint[][];
  /** Largest distance of any sample from the anchor, metres. */
  radiusM: number;
}

type PlacedEntry = Pick<LandmarkModelEntry, 'anchor' | 'headingDeg' | 'placement'>;

export function groundSamplePoints(entry: PlacedEntry): GroundSamplePoints {
  const frame = anchorFrame(entry.anchor.latDeg * DEG, entry.anchor.lonDeg * DEG, 0, entry.headingDeg);
  let radiusM = 0;
  const points = (sampling: GroundSampling): GeoPoint[] =>
    sampling.samples.map((sample) => {
      radiusM = Math.max(radiusM, Math.hypot(sample[0], sample[1]));
      return modelPointToGeodetic(frame, sample);
    });
  return { main: points(entry.placement), parts: entry.placement.parts.map(points), radiusM };
}

export interface GroundPlacement {
  frame: AnchorFrame;
  /** Ellipsoidal height of the main ground (placement samples combined by its rule), metres. */
  groundM: number;
  /** Vertical offset of each part (by node name) relative to the rest of the model, metres. */
  partOffsets: Map<string, number>;
}

/**
 * Puts a model on measured ground: the model's `placement.baseY` on the main ground, and each
 * part's `baseY` on that part's ground.
 * @param main terrain heights at `groundSamplePoints(entry).main` (ellipsoidal metres).
 * @param parts terrain heights at each part's points, in the same order.
 */
export function placeOnGround(entry: PlacedEntry, main: readonly number[], parts: readonly (readonly number[])[]): GroundPlacement {
  const { placement } = entry;
  const groundM = combineGround(main, placement.rule);
  const originM = groundM - placement.baseY;
  const partOffsets = new Map<string, number>();
  placement.parts.forEach((part, i) => {
    partOffsets.set(part.node, combineGround(parts[i] ?? [], part.rule) - part.baseY - originM);
  });
  return {
    frame: anchorFrame(entry.anchor.latDeg * DEG, entry.anchor.lonDeg * DEG, originM, entry.headingDeg),
    groundM,
    partOffsets,
  };
}
