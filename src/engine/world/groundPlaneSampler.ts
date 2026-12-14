/**
 * Turns point height samples into the locally planar ground approximation physics uses for
 * gear contact, while keeping the number of height samples small.
 * Pure (no Cesium, no DOM): the height source and the clock are injected, so it is unit-tested.
 *
 * Why a cache: one height sample is a CPU ray test against every triangle of the tile under the
 * point (Cesium has no acceleration structure for this). Measured on the e2e fixture (12 800
 * triangles) under software rendering that is about 7 ms per sample, and the world layer wants a
 * ground plane ~20 times a second. Sampling fresh points around a moving aircraft every time
 * would cost more than the frame budget.
 *
 * How it works: heights are sampled only at the nodes of a fixed lattice on the ellipsoid
 * (spacing = the requested radius) and remembered for a short time. A query bilinearly
 * interpolates the four nodes of the lattice cell that contains the point, which gives a height
 * that is continuous as the aircraft moves (no steps at cell borders) and exact on planar
 * ground. An aircraft that stays in one cell costs no samples at all; crossing into the next
 * cell costs two. Nodes expire so that level-of-detail changes in the scenery are picked up.
 */
import type { GroundPlane } from '@/sim/types';

const WGS84_A = 6378137;
const WGS84_E2 = 6.69437999014e-3;
/** Mean meridional radius: fixes the north-south lattice step in radians for every latitude. */
const LATTICE_RADIUS_M = 6367449;
/** Lattice rows per longitude band; within a band every row uses the same east-west step. */
const ROWS_PER_BAND = 64;

/** How long a sampled height is trusted, seconds. Spread per node so refreshes do not coincide. */
const NODE_TTL_S = 0.75;
const NODE_TTL_SPREAD_S = 0.5;
/** "No geometry here yet" is retried sooner: tiles may arrive at any moment. */
const UNKNOWN_TTL_S = 0.15;
const MAX_CACHED_NODES = 4096;

interface CachedNode {
  height: number | undefined;
  expiresAt: number;
}

export type HeightSource = (latRad: number, lonRad: number) => number | undefined;

export class GroundPlaneSampler {
  private readonly nodes = new Map<string, CachedNode>();
  private samples = 0;

  /**
   * @param sampleHeight returns the surface height at a point, or undefined when unknown.
   * @param nowSeconds monotonic clock in seconds.
   */
  constructor(
    private readonly sampleHeight: HeightSource,
    private readonly nowSeconds: () => number,
  ) {}

  /** Number of calls made to the height source so far (for tests and diagnostics). */
  get sampleCount(): number {
    return this.samples;
  }

  /** Forgets every remembered height. Call when the scenery itself changes (world mode switch). */
  invalidate(): void {
    this.nodes.clear();
  }

  /**
   * Ground plane at a point from the four surrounding lattice nodes.
   * @param cellSizeM lattice spacing in metres; also the horizontal scale over which slopes are measured.
   * @returns null when none of the four nodes has a known height. With three known nodes the
   *          plane through them is used; with one or two, a level plane at their mean height.
   */
  plane(latRad: number, lonRad: number, cellSizeM: number): GroundPlane | null {
    const size = Math.max(cellSizeM, 0.5);
    const latStep = size / LATTICE_RADIUS_M;
    const row = Math.floor(latRad / latStep);
    const band = Math.floor(row / ROWS_PER_BAND);
    const bandLat = (band + 0.5) * ROWS_PER_BAND * latStep;
    const lonStep = size / parallelRadius(bandLat);
    const column = Math.floor(lonRad / lonStep);

    const fy = latRad / latStep - row;
    const fx = lonRad / lonStep - column;

    const prefix = `${Math.round(size * 1000)}|${band}|`;
    const h00 = this.node(prefix, row, column, latStep, lonStep);
    const h10 = this.node(prefix, row, column + 1, latStep, lonStep);
    const h01 = this.node(prefix, row + 1, column, latStep, lonStep);
    const h11 = this.node(prefix, row + 1, column + 1, latStep, lonStep);

    // True cell dimensions in metres at this latitude, for slopes in metres per metre.
    const cellNorth = latStep * meridionalRadius(latRad);
    const cellEast = lonStep * parallelRadius(latRad);

    if (h00 !== undefined && h10 !== undefined && h01 !== undefined && h11 !== undefined) {
      return {
        lat: latRad,
        lon: lonRad,
        height: h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy,
        slopeEast: ((h10 - h00) * (1 - fy) + (h11 - h01) * fy) / cellEast,
        slopeNorth: ((h01 - h00) * (1 - fx) + (h11 - h10) * fx) / cellNorth,
      };
    }

    const known: { x: number; y: number; h: number }[] = [];
    for (const [x, y, h] of [
      [0, 0, h00],
      [1, 0, h10],
      [0, 1, h01],
      [1, 1, h11],
    ] as const) {
      if (h !== undefined) {
        known.push({ x, y, h });
      }
    }
    if (known.length === 0) {
      return null;
    }
    if (known.length === 3) {
      // Three corners of a unit square are never collinear: solve h = a + b*x + c*y exactly.
      const [p, q, r] = known;
      const det = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y);
      const b = ((q.h - p.h) * (r.y - p.y) - (r.h - p.h) * (q.y - p.y)) / det;
      const c = ((q.x - p.x) * (r.h - p.h) - (r.x - p.x) * (q.h - p.h)) / det;
      return {
        lat: latRad,
        lon: lonRad,
        height: p.h + b * (fx - p.x) + c * (fy - p.y),
        slopeEast: b / cellEast,
        slopeNorth: c / cellNorth,
      };
    }
    const mean = known.reduce((sum, corner) => sum + corner.h, 0) / known.length;
    return { lat: latRad, lon: lonRad, height: mean, slopeEast: 0, slopeNorth: 0 };
  }

  private node(prefix: string, row: number, column: number, latStep: number, lonStep: number): number | undefined {
    const key = `${prefix}${row}|${column}`;
    const now = this.nowSeconds();
    const cached = this.nodes.get(key);
    if (cached !== undefined && now < cached.expiresAt) {
      return cached.height;
    }

    const height = this.sampleHeight(row * latStep, column * lonStep);
    this.samples += 1;
    const usable = height !== undefined && Number.isFinite(height) ? height : undefined;
    // Deterministic per-node spread (0..1) so neighbouring nodes do not all expire together.
    const spread = (((row * 73856093) ^ (column * 19349663)) >>> 0) / 4294967296;
    const ttl = usable === undefined ? UNKNOWN_TTL_S : NODE_TTL_S + NODE_TTL_SPREAD_S * spread;

    if (this.nodes.size >= MAX_CACHED_NODES && cached === undefined) {
      this.nodes.clear();
    }
    this.nodes.set(key, { height: usable, expiresAt: now + ttl });
    return usable;
  }
}

function meridionalRadius(latRad: number): number {
  const sinLat = Math.sin(latRad);
  const w = Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  return (WGS84_A * (1 - WGS84_E2)) / (w * w * w);
}

/** Radius of the circle of latitude: metres per radian of longitude. */
function parallelRadius(latRad: number): number {
  const sinLat = Math.sin(latRad);
  const w = Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  return Math.max((WGS84_A / w) * Math.cos(latRad), 1);
}
