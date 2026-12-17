/**
 * Collision sweep of the airframe between two collision checks (design.md 6.2).
 *
 * At 700 m/s an aircraft moves 11.7 m between two 60 Hz checks. Testing the terrain only where
 * each hull point is at the check would let a ridge narrower than that pass between two samples,
 * and a thin mast could slip between the swept paths of two hull points. So, per check:
 *
 *  1. Hull points (in `geometry.hull` order): terrain samples along the straight segment from the
 *     point's previous position to its current one, every `stepM` at most, the last sample being
 *     the current position itself; then a ray against the solids (buildings, landmarks, fixture
 *     boxes) along the same segment.
 *  2. Bone sample points (points along the airframe "bones", at most `stepM` apart, and the
 *     fixed body points a bone runs to): the same; terrain only when airborne (ground handling
 *     stays as it was), only along real structure and only when some point moved more than
 *     `stepM` since the last check (slower than that the hull points' samples are what the flight
 *     system always tested, and a height field has no feature narrow enough to pass between them
 *     unseen). Then, for every pair of neighbouring points on a bone, the two diagonals
 *     of the quadrilateral that segment swept (a deviation from design.md 6.2, which has only the
 *     point paths: with 2 m between sample paths a 1 m mast could pass between two of them).
 *  3. The bones themselves at the present pose: a ray against the solids along each.
 *  4. The present positions become the previous ones.
 *
 * When every point moved less than `stepM` since the last check (below 120 m/s with the default
 * 2 m), step 1 is exactly one terrain sample at the present position and one ray per hull point,
 * i.e. what the flight system did before, and step 2 casts rays only: they can only add
 * detections of a genuine crossing (a 1 m mast is passed in a single check from 60 m/s on).
 * The first check after `reset()` has no previous positions: one terrain sample per hull point,
 * no swept rays.
 *
 * Broadphase: every ray of steps 1-3 runs between two of the tracked points (present or
 * previous) or to a fixed body point, so all of them lie inside the sphere around the centre of
 * gravity that holds those points. When the probe says no solid comes within that sphere
 * (`solidsNear`), the rays are skipped: away from buildings and landmarks a check costs only its
 * terrain samples.
 *
 * Rays only hit what they cross: flying under a deck or through an arch stays legal. Nothing is
 * allocated per check.
 */

import { ecefToGeodetic, type Geodetic } from '@/lib/geo/ecef';
import { quatRotate } from '@/lib/geo/attitude';
import type { AircraftSpec, Quat, Vec3 } from '@/sim/types';
import type { RaycastHit } from '../world/collision';

/** What the sweep asks of the world (`GroundProbe` satisfies it). */
export interface SweepProbe {
  sampleHeight(latRad: number, lonRad: number, maxHeightM?: number): number | undefined;
  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number, includeTerrain?: boolean): RaycastHit | null;
  /** Broadphase: false only when no solid (terrain aside) comes within radiusM of the point. Absent: always "maybe". */
  solidsNear?(centreEcef: Vec3, radiusM: number): boolean;
}

/** Added to the broadphase sphere, m (rounding; the sphere already holds every ray exactly). */
const BROADPHASE_MARGIN_M = 1;

/** Longest distance between two terrain samples of one point, and between bone sample points, m. */
export const SWEEP_STEP_M = 2;
/** A point this far under the terrain is a crash: in flight / with the wheels on the ground. */
export const TERRAIN_TOLERANCE_AIR_M = 0.25;
export const TERRAIN_TOLERANCE_GROUND_M = 1;

export type SweepHit = 'terrain' | 'obstacle';

type HullPoints = AircraftSpec['geometry']['hull'];

/** A line along the airframe between two hull points, or from a hull point to a fixed body point. */
interface Bone {
  from: number;
  /** Index of the other hull point; -1 means the fixed body point `centre`. */
  to: number;
  centre: Vec3;
  /**
   * The line runs along real structure (fuselage, fin, wing, tailplane, canard). A line between
   * a left and a right engine nacelle, propeller arc or ventral fin crosses open air under the
   * fuselage: it still stops solids, but is not tested against the terrain (it would strike a
   * hill crest that the airframe clears).
   */
  structure: boolean;
}

/** Left / right hull-point pairs joined by a continuous surface. */
const STRUCTURAL_PAIRS = ['tailplaneTip', 'canardTip'];

/** Pairs of hull points whose connecting lines trace the airframe. */
function buildBones(hull: HullPoints): Bone[] {
  const index = (id: string) => hull.findIndex((point) => point.id === id);
  const bones: Bone[] = [];
  const line = (a: string, b: string, structure: boolean) => {
    const from = index(a);
    const to = index(b);
    if (from >= 0 && to >= 0) {
      bones.push({ from, to, centre: [0, 0, 0], structure });
    }
  };
  line('nose', 'tail', true);
  line('belly', 'finTip', true);
  for (let i = 0; i < hull.length; i += 1) {
    const { id, pos } = hull[i];
    if (id.startsWith('wingtip')) {
      // Wings are swept: follow each wing from its tip to the root instead of tip to tip.
      bones.push({ from: i, to: -1, centre: [0, 0, pos[2]], structure: true });
    } else if (id === 'finTipL' || id === 'finTipR') {
      // Twin fins: each fin down to its root at the height of the centre of gravity (a line from
      // fin tip to fin tip would cross the empty gap between them).
      bones.push({ from: i, to: -1, centre: [pos[0], pos[1], 0], structure: true });
    } else if (id.endsWith('L')) {
      const stem = id.slice(0, -1);
      line(id, `${stem}R`, STRUCTURAL_PAIRS.includes(stem));
    }
  }
  return bones;
}

export interface SweepOptions {
  /** Longest step between samples, m (default SWEEP_STEP_M; Infinity: one sample per point). */
  stepM?: number;
  /** Track sample points along the bones (default true). */
  boneSamples?: boolean;
}

export class CollisionSweeper {
  /** Hull points plus bone sample points (and the fixed bone ends they run to). */
  readonly pointCount: number;
  readonly hullCount: number;
  readonly boneCount: number;
  private readonly stepM: number;
  /** Rays per check along the swept bone segments (two diagonals per segment). */
  readonly diagonalCount: number;
  private readonly bones: Bone[];
  /** Tracked-point indices along every bone, end to end; bone k is chains[chainStarts[k] .. chainStarts[k + 1]). */
  private readonly chains: Int32Array;
  private readonly chainStarts: Int32Array;
  /** 1 where a tracked point is tested against the terrain (hull points, structural bones). */
  private readonly terrainPoint: Uint8Array;
  /** Body-frame positions of every tracked point (hull points first). */
  private readonly body: Float64Array;
  private readonly current: Float64Array;
  private readonly previous: Float64Array;
  private tracked = false;
  private readonly bodyPoint: Vec3 = [0, 0, 0];
  private readonly rotated: Vec3 = [0, 0, 0];
  private readonly origin: Vec3 = [0, 0, 0];
  private readonly direction: Vec3 = [0, 0, 0];
  private readonly geodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
  /** Longest distance from the centre of gravity to a fixed bone end (wing or fin root), m. */
  private readonly boneCentreReach: number;

  constructor(hull: HullPoints, options: SweepOptions = {}) {
    const stepM = options.stepM ?? SWEEP_STEP_M;
    if (!(stepM > 0)) throw new Error('CollisionSweeper: stepM must be positive');
    this.stepM = stepM;
    this.bones = buildBones(hull);
    this.hullCount = hull.length;
    this.boneCount = this.bones.length;
    const points: number[] = [];
    const terrain: number[] = [];
    for (const point of hull) {
      points.push(point.pos[0], point.pos[1], point.pos[2]);
      terrain.push(1);
    }
    // Bone chains: the tracked points along each bone, end to end. A bone that ends at a fixed
    // body point (wing root, fin root) gets that point tracked too.
    const chains: number[] = [];
    const chainStarts: number[] = [];
    if (options.boneSamples !== false && Number.isFinite(stepM)) {
      for (const bone of this.bones) {
        const a = hull[bone.from].pos;
        const b = bone.to >= 0 ? hull[bone.to].pos : bone.centre;
        const length = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2);
        const segments = Math.max(1, Math.ceil(length / stepM));
        chainStarts.push(chains.length);
        chains.push(bone.from);
        for (let j = 1; j < segments; j += 1) {
          const t = j / segments;
          chains.push(points.length / 3);
          terrain.push(bone.structure ? 1 : 0);
          points.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
        }
        if (bone.to >= 0) chains.push(bone.to);
        else {
          chains.push(points.length / 3);
          terrain.push(bone.structure ? 1 : 0);
          points.push(b[0], b[1], b[2]);
        }
      }
    }
    chainStarts.push(chains.length);
    this.chains = Int32Array.from(chains);
    this.chainStarts = Int32Array.from(chainStarts);
    this.diagonalCount = 2 * (chains.length - (chainStarts.length - 1));
    this.body = Float64Array.from(points);
    this.terrainPoint = Uint8Array.from(terrain);
    this.pointCount = points.length / 3;
    this.current = new Float64Array(points.length);
    this.previous = new Float64Array(points.length);
    let reach = 0;
    for (const bone of this.bones) {
      if (bone.to < 0) reach = Math.max(reach, Math.hypot(bone.centre[0], bone.centre[1], bone.centre[2]));
    }
    this.boneCentreReach = reach;
  }

  /** Forget the previous positions (after a spawn, teleport, reset or aircraft swap). */
  reset(): void {
    this.tracked = false;
  }

  /** Tests the airframe's motion since the last check; returns what it hit first, if anything. */
  check(probe: SweepProbe, pos: Vec3, quat: Quat, onGround: boolean): SweepHit | null {
    const current = this.current;
    const body = this.body;
    const bodyPoint = this.bodyPoint;
    const rotated = this.rotated;
    const previous = this.previous;
    // Broadphase sphere around the centre of gravity: the farthest tracked point, now or at the
    // last check, or fixed bone end.
    let reachSquared = 0;
    // Longest distance a tracked point moved since the last check.
    let moveSquared = 0;
    for (let i = 0; i < this.pointCount; i += 1) {
      bodyPoint[0] = body[i * 3];
      bodyPoint[1] = body[i * 3 + 1];
      bodyPoint[2] = body[i * 3 + 2];
      quatRotate(quat, bodyPoint, rotated);
      current[i * 3] = pos[0] + rotated[0];
      current[i * 3 + 1] = pos[1] + rotated[1];
      current[i * 3 + 2] = pos[2] + rotated[2];
      reachSquared = Math.max(reachSquared, rotated[0] * rotated[0] + rotated[1] * rotated[1] + rotated[2] * rotated[2]);
      if (this.tracked) {
        const dx = previous[i * 3] - pos[0];
        const dy = previous[i * 3 + 1] - pos[1];
        const dz = previous[i * 3 + 2] - pos[2];
        reachSquared = Math.max(reachSquared, dx * dx + dy * dy + dz * dz);
        const mx = current[i * 3] - previous[i * 3];
        const my = current[i * 3 + 1] - previous[i * 3 + 1];
        const mz = current[i * 3 + 2] - previous[i * 3 + 2];
        moveSquared = Math.max(moveSquared, mx * mx + my * my + mz * mz);
      }
    }
    const boneTerrain = !onGround && moveSquared > this.stepM * this.stepM;
    const reach = Math.max(Math.sqrt(reachSquared), this.boneCentreReach) + BROADPHASE_MARGIN_M;
    const solids = probe.solidsNear === undefined || probe.solidsNear(pos, reach);

    // 1. Hull points; 2. bone sample points (terrain only when airborne).
    for (let i = 0; i < this.pointCount; i += 1) {
      const isHull = i < this.hullCount;
      if (isHull || (boneTerrain && this.terrainPoint[i] === 1)) {
        const tolerance = isHull && onGround ? TERRAIN_TOLERANCE_GROUND_M : TERRAIN_TOLERANCE_AIR_M;
        if (this.terrainAlong(probe, i, tolerance)) return 'terrain';
      }
      if (solids && this.tracked && this.solidAlong(probe, i)) return 'obstacle';
    }

    // 2b. Solids inside the area each bone segment swept since the last check: both diagonals of
    // the quadrilateral (previous end a, previous end b, present b, present a). With the edges
    // (the point rays above) they leave no gap wider than half the sample spacing, so a 1 m
    // mast cannot slip between two sample paths.
    if (solids && this.tracked) {
      const chains = this.chains;
      const starts = this.chainStarts;
      for (let k = 0; k + 1 < starts.length; k += 1) {
        for (let j = starts[k]; j + 1 < starts[k + 1]; j += 1) {
          if (this.crossHitsSolid(probe, chains[j], chains[j + 1]) || this.crossHitsSolid(probe, chains[j + 1], chains[j])) {
            return 'obstacle';
          }
        }
      }
    }

    // 3. Solids crossing the airframe between the hull points, at the present pose.
    for (let b = 0; solids && b < this.bones.length; b += 1) {
      const bone = this.bones[b];
      const origin = this.origin;
      origin[0] = current[bone.from * 3];
      origin[1] = current[bone.from * 3 + 1];
      origin[2] = current[bone.from * 3 + 2];
      let x: number;
      let y: number;
      let z: number;
      if (bone.to >= 0) {
        x = current[bone.to * 3];
        y = current[bone.to * 3 + 1];
        z = current[bone.to * 3 + 2];
      } else {
        quatRotate(quat, bone.centre, rotated);
        x = pos[0] + rotated[0];
        y = pos[1] + rotated[1];
        z = pos[2] + rotated[2];
      }
      if (this.segmentHitsSolid(probe, x, y, z)) return 'obstacle';
    }

    // 4. Remember where everything was.
    this.previous.set(current);
    this.tracked = true;
    return null;
  }

  /** Terrain samples along point i's segment since the last check (or at its position only). */
  private terrainAlong(probe: SweepProbe, i: number, tolerance: number): boolean {
    const cx = this.current[i * 3];
    const cy = this.current[i * 3 + 1];
    const cz = this.current[i * 3 + 2];
    let samples = 1;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    if (this.tracked) {
      dx = cx - this.previous[i * 3];
      dy = cy - this.previous[i * 3 + 1];
      dz = cz - this.previous[i * 3 + 2];
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      samples = Math.max(1, Math.ceil(length / this.stepM));
    }
    const g = this.geodetic;
    for (let k = 1; k <= samples; k += 1) {
      if (k === samples) ecefToGeodetic(cx, cy, cz, g);
      else {
        const back = 1 - k / samples;
        ecefToGeodetic(cx - dx * back, cy - dy * back, cz - dz * back, g);
      }
      // Terrain only: the height limit excludes every other surface.
      const terrain = probe.sampleHeight(g.lat, g.lon, Number.NEGATIVE_INFINITY);
      if (terrain !== undefined && g.height < terrain - tolerance) return true;
    }
    return false;
  }

  /** Ray against the solids from point i's previous position to its present one. */
  private solidAlong(probe: SweepProbe, i: number): boolean {
    const origin = this.origin;
    origin[0] = this.previous[i * 3];
    origin[1] = this.previous[i * 3 + 1];
    origin[2] = this.previous[i * 3 + 2];
    return this.segmentHitsSolid(probe, this.current[i * 3], this.current[i * 3 + 1], this.current[i * 3 + 2]);
  }

  /** Ray against the solids from point a's previous position to point b's present one. */
  private crossHitsSolid(probe: SweepProbe, a: number, b: number): boolean {
    const origin = this.origin;
    origin[0] = this.previous[a * 3];
    origin[1] = this.previous[a * 3 + 1];
    origin[2] = this.previous[a * 3 + 2];
    return this.segmentHitsSolid(probe, this.current[b * 3], this.current[b * 3 + 1], this.current[b * 3 + 2]);
  }

  /** True when the segment from `origin` to (x, y, z) crosses a building, landmark or fixture solid. */
  private segmentHitsSolid(probe: SweepProbe, x: number, y: number, z: number): boolean {
    const origin = this.origin;
    const direction = this.direction;
    direction[0] = x - origin[0];
    direction[1] = y - origin[1];
    direction[2] = z - origin[2];
    const length = Math.hypot(direction[0], direction[1], direction[2]);
    if (!(length > 1e-4)) return false;
    return probe.raycast(origin, direction, length, false) !== null;
  }
}
