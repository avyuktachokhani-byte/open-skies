/**
 * Collision against the buildings: the same extruded footprints that are drawn, as prisms
 * (footprint polygon with holes, from an underside height to a flat roof), indexed per tile
 * in a uniform grid. Pure.
 *
 * `TileCollision` answers in its tile frame; `BuildingsCollisionSource` is the
 * `CollisionSource` ('buildings') over every loaded tile, in radians / ECEF.
 *
 * Heights: a frame point (x, y, z) has the ellipsoidal height z + (x² + y²) / 2R to well under
 * a centimetre within a tile (R = mean Earth radius). Within one prism the correction is taken
 * at the prism's centre (it varies by about 2 cm across a 100 m building), which makes every
 * prism a straight prism in the frame and the ray test exact linear algebra.
 */
import type { Vec3 } from '@/sim/types';
import type { CollisionSource, RaycastHit } from '../collision';
import type { TileCollisionData } from './build';
import {
  BUILDING_ZOOM,
  CURVATURE_RADIUS_M,
  buildingTileKey,
  frameEastNorth,
  latToTileY,
  lonToTileX,
  type TileFrame,
} from './tiles';

const EPSILON = 1e-12;

/** The ray interval `clip` narrows (module scratch: the queries are synchronous). */
let clipT0 = 0;
let clipT1 = 0;

/** Narrows [clipT0, clipT1] to where o + t * d lies in [low, high]; false when it becomes empty. */
function clip(o: number, d: number, low: number, high: number): boolean {
  if (Math.abs(d) < EPSILON) {
    return o >= low && o <= high;
  }
  const a = (low - o) / d;
  const b = (high - o) / d;
  clipT0 = Math.max(clipT0, Math.min(a, b));
  clipT1 = Math.min(clipT1, Math.max(a, b));
  return clipT0 <= clipT1;
}

/** The prisms of one tile. */
export class TileCollision {
  /** Bounding sphere of every prism, ECEF centre and radius (for skipping the tile). */
  readonly centre: Vec3;
  readonly radius: number;
  private readonly zMin: number;
  private readonly zMax: number;
  private readonly maxX: number;
  private readonly maxY: number;
  /** Per prism: the height correction at its centre (see the file header). */
  private readonly curvature: Float32Array;
  /** Per prism: the query that last visited it (dedupe across grid cells). */
  private readonly stamps: Uint32Array;
  private stamp = 0;

  constructor(
    readonly frame: TileFrame,
    readonly data: TileCollisionData,
  ) {
    const { prismCount, boxes, bottoms, tops, grid } = data;
    this.curvature = new Float32Array(prismCount);
    this.stamps = new Uint32Array(prismCount);
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let p = 0; p < prismCount; p += 1) {
      const cx = (boxes[p * 4] + boxes[p * 4 + 2]) / 2;
      const cy = (boxes[p * 4 + 1] + boxes[p * 4 + 3]) / 2;
      const correction = (cx * cx + cy * cy) / (2 * CURVATURE_RADIUS_M);
      this.curvature[p] = correction;
      zMin = Math.min(zMin, bottoms[p] - correction);
      zMax = Math.max(zMax, tops[p] - correction);
    }
    this.zMin = prismCount > 0 ? zMin : 0;
    this.zMax = prismCount > 0 ? zMax : 0;
    this.maxX = grid.minX + grid.cols * grid.cellSize;
    this.maxY = grid.minY + grid.rows * grid.cellSize;

    const cx = (grid.minX + this.maxX) / 2;
    const cy = (grid.minY + this.maxY) / 2;
    const cz = (this.zMin + this.zMax) / 2;
    const m = frame.enu;
    this.centre = [
      frame.origin[0] + m[0] * cx + m[3] * cy + m[6] * cz,
      frame.origin[1] + m[1] * cx + m[4] * cy + m[7] * cz,
      frame.origin[2] + m[2] * cx + m[5] * cy + m[8] * cz,
    ];
    this.radius = Math.hypot(this.maxX - grid.minX, this.maxY - grid.minY, this.zMax - this.zMin) / 2 + 1;
  }

  get prismCount(): number {
    return this.data.prismCount;
  }

  /**
   * Highest roof at a frame point that is not above maxHeightM; undefined when no footprint
   * contains the point.
   */
  heightAtLocal(x: number, y: number, maxHeightM: number): number | undefined {
    const { grid, tops, boxes } = this.data;
    const col = Math.floor((x - grid.minX) / grid.cellSize);
    const row = Math.floor((y - grid.minY) / grid.cellSize);
    if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) {
      return undefined;
    }
    const cell = row * grid.cols + col;
    let best: number | undefined;
    for (let k = grid.cellStart[cell]; k < grid.cellStart[cell + 1]; k += 1) {
      const p = grid.items[k];
      const top = tops[p];
      if (top > maxHeightM || (best !== undefined && top <= best)) {
        continue;
      }
      if (x < boxes[p * 4] || x > boxes[p * 4 + 2] || y < boxes[p * 4 + 1] || y > boxes[p * 4 + 3]) {
        continue;
      }
      if (this.inside(p, x, y)) {
        best = top;
      }
    }
    return best;
  }

  /**
   * Broadphase in the frame: false when no prism's bounding box comes within r of the frame point
   * (x, y, z), so nothing inside that sphere can hit a prism. Visits only the grid cells the
   * sphere's square covers.
   */
  mayHitSphereLocal(x: number, y: number, z: number, r: number): boolean {
    const { grid, boxes, bottoms, tops } = this.data;
    if (this.data.prismCount === 0) {
      return false;
    }
    if (x + r < grid.minX || x - r > this.maxX || y + r < grid.minY || y - r > this.maxY || z + r < this.zMin || z - r > this.zMax) {
      return false;
    }
    const size = grid.cellSize;
    const col0 = Math.max(0, Math.floor((x - r - grid.minX) / size));
    const col1 = Math.min(grid.cols - 1, Math.floor((x + r - grid.minX) / size));
    const row0 = Math.max(0, Math.floor((y - r - grid.minY) / size));
    const row1 = Math.min(grid.rows - 1, Math.floor((y + r - grid.minY) / size));
    for (let row = row0; row <= row1; row += 1) {
      for (let col = col0; col <= col1; col += 1) {
        const cell = row * grid.cols + col;
        for (let k = grid.cellStart[cell]; k < grid.cellStart[cell + 1]; k += 1) {
          const p = grid.items[k];
          const correction = this.curvature[p];
          if (
            x + r >= boxes[p * 4] &&
            x - r <= boxes[p * 4 + 2] &&
            y + r >= boxes[p * 4 + 1] &&
            y - r <= boxes[p * 4 + 3] &&
            z + r >= bottoms[p] - correction &&
            z - r <= tops[p] - correction
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Nearest distance along a frame ray at which it enters a prism, within [0, maxT]; null when
   * none. The direction need not be a unit vector: t is in units of its length.
   */
  raycastLocal(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number | null {
    const { grid } = this.data;
    if (this.data.prismCount === 0) {
      return null;
    }
    // Clip the ray to the box around all prisms.
    clipT0 = 0;
    clipT1 = maxT;
    if (
      !clip(ox, dx, grid.minX, this.maxX) ||
      !clip(oy, dy, grid.minY, this.maxY) ||
      !clip(oz, dz, this.zMin, this.zMax)
    ) {
      return null;
    }
    const t0 = clipT0;
    const t1 = clipT1;

    this.stamp = (this.stamp + 1) >>> 0;
    if (this.stamp === 0) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    const size = grid.cellSize;
    // Walk the grid cells the ray's ground track crosses, nearest first (Amanatides & Woo).
    const startX = ox + dx * t0;
    const startY = oy + dy * t0;
    let col = Math.min(grid.cols - 1, Math.max(0, Math.floor((startX - grid.minX) / size)));
    let row = Math.min(grid.rows - 1, Math.max(0, Math.floor((startY - grid.minY) / size)));
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const flatX = Math.abs(dx) < EPSILON;
    const flatY = Math.abs(dy) < EPSILON;
    let nextX = flatX ? Infinity : (grid.minX + (col + (stepX > 0 ? 1 : 0)) * size - ox) / dx;
    let nextY = flatY ? Infinity : (grid.minY + (row + (stepY > 0 ? 1 : 0)) * size - oy) / dy;
    const deltaX = flatX ? Infinity : size / Math.abs(dx);
    const deltaY = flatY ? Infinity : size / Math.abs(dy);

    let best = Infinity;
    for (;;) {
      const cellExit = Math.min(nextX, nextY, t1);
      const cell = row * grid.cols + col;
      for (let k = grid.cellStart[cell]; k < grid.cellStart[cell + 1]; k += 1) {
        const p = grid.items[k];
        if (this.stamps[p] === this.stamp) {
          continue;
        }
        this.stamps[p] = this.stamp;
        const hit = this.rayPrism(p, ox, oy, oz, dx, dy, dz, t0, Math.min(t1, best));
        if (hit !== null && hit < best) {
          best = hit;
        }
      }
      if (best <= cellExit || cellExit >= t1) {
        break;
      }
      if (nextX < nextY) {
        col += stepX;
        nextX += deltaX;
      } else {
        row += stepY;
        nextY += deltaY;
      }
      if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) {
        break;
      }
    }
    return best <= t1 ? best : null;
  }

  /** Even-odd test of a frame point against all rings of prism p. */
  private inside(p: number, x: number, y: number): boolean {
    const { prismRings, ringVertices, coords } = this.data;
    let inside = false;
    for (let r = prismRings[p]; r < prismRings[p + 1]; r += 1) {
      const start = ringVertices[r];
      const end = ringVertices[r + 1];
      for (let i = start, j = end - 1; i < end; j = i, i += 1) {
        const yi = coords[i * 2 + 1];
        const yj = coords[j * 2 + 1];
        if (yi > y !== yj > y) {
          const xi = coords[i * 2];
          const xj = coords[j * 2];
          if (x < xi + ((y - yi) / (yj - yi)) * (xj - xi)) {
            inside = !inside;
          }
        }
      }
    }
    return inside;
  }

  /** Where a ray enters prism p within [tMin, tMax], or null. */
  private rayPrism(
    p: number,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    tMin: number,
    tMax: number,
  ): number | null {
    const { boxes, bottoms, tops, prismRings, ringVertices, coords } = this.data;
    const correction = this.curvature[p];
    clipT0 = tMin;
    clipT1 = tMax;
    if (
      !clip(ox, dx, boxes[p * 4], boxes[p * 4 + 2]) ||
      !clip(oy, dy, boxes[p * 4 + 1], boxes[p * 4 + 3]) ||
      !clip(oz, dz, bottoms[p] - correction, tops[p] - correction)
    ) {
      return null;
    }
    const ta = clipT0;
    const tb = clipT1;
    // Inside the footprint where the ray enters the height band: it hits the roof, the
    // underside or (at the ray origin) is inside the solid.
    if (this.inside(p, ox + dx * ta, oy + dy * ta)) {
      return ta;
    }
    // Otherwise it can only enter through a wall: the first footprint edge crossed in [ta, tb].
    let best = Infinity;
    for (let r = prismRings[p]; r < prismRings[p + 1]; r += 1) {
      const start = ringVertices[r];
      const end = ringVertices[r + 1];
      for (let i = start, j = end - 1; i < end; j = i, i += 1) {
        const ax = coords[j * 2];
        const ay = coords[j * 2 + 1];
        const ex = coords[i * 2] - ax;
        const ey = coords[i * 2 + 1] - ay;
        const denominator = dx * ey - dy * ex;
        if (Math.abs(denominator) < EPSILON) {
          continue;
        }
        const qx = ax - ox;
        const qy = ay - oy;
        const t = (qx * ey - qy * ex) / denominator;
        if (t < ta || t > tb || t >= best) {
          continue;
        }
        const s = (qx * dy - qy * dx) / denominator;
        if (s >= 0 && s <= 1) {
          best = t;
        }
      }
    }
    return best <= tb ? best : null;
  }
}

/** What the collision source needs from the layer. */
export interface CollisionTiles {
  /** The loaded tile with this key, if any. */
  get(key: number): TileCollision | undefined;
  /** Every loaded tile. */
  values(): Iterable<TileCollision>;
}

/**
 * The 'buildings' collision source over the tiles a layer has loaded. Pure.
 * heightAt: highest roof containing the point and not above maxHeightM (undefined: no building).
 * raycast: nearest entry into any prism (walls, roofs, undersides; 0 when the origin is inside).
 */
export class BuildingsCollisionSource implements CollisionSource {
  readonly name = 'buildings';
  private readonly scratch = { x: 0, y: 0 };

  constructor(
    private readonly tiles: CollisionTiles,
    private readonly load?: (latRad: number, lonRad: number, radiusM: number) => Promise<boolean>,
  ) {}

  heightAt(latRad: number, lonRad: number, maxHeightM: number = Number.POSITIVE_INFINITY): number | undefined {
    if (!Number.isFinite(latRad) || !Number.isFinite(lonRad)) {
      return undefined;
    }
    const z = BUILDING_ZOOM;
    const x = Math.floor(lonToTileX(lonRad, z));
    const y = Math.floor(latToTileY(latRad, z));
    const tile = this.tiles.get(buildingTileKey(z, x, y));
    if (tile === undefined) {
      return undefined;
    }
    frameEastNorth(tile.frame, latRad, lonRad, this.scratch);
    return tile.heightAtLocal(this.scratch.x, this.scratch.y, maxHeightM);
  }

  mayHitSphere(centreEcef: Vec3, radiusM: number): boolean {
    for (const tile of this.tiles.values()) {
      const cx = centreEcef[0] - tile.centre[0];
      const cy = centreEcef[1] - tile.centre[1];
      const cz = centreEcef[2] - tile.centre[2];
      const reach = tile.radius + radiusM;
      if (cx * cx + cy * cy + cz * cz > reach * reach) {
        continue;
      }
      const m = tile.frame.enu;
      const rx = centreEcef[0] - tile.frame.origin[0];
      const ry = centreEcef[1] - tile.frame.origin[1];
      const rz = centreEcef[2] - tile.frame.origin[2];
      if (tile.mayHitSphereLocal(m[0] * rx + m[1] * ry + m[2] * rz, m[3] * rx + m[4] * ry + m[5] * rz, m[6] * rx + m[7] * ry + m[8] * rz, radiusM)) {
        return true;
      }
    }
    return false;
  }

  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null {
    let best = Infinity;
    for (const tile of this.tiles.values()) {
      // Skip tiles whose bounding sphere the ray segment cannot reach.
      const cx = tile.centre[0] - originEcef[0];
      const cy = tile.centre[1] - originEcef[1];
      const cz = tile.centre[2] - originEcef[2];
      const along = cx * dirEcef[0] + cy * dirEcef[1] + cz * dirEcef[2];
      const reach = Math.min(maxDistM, best);
      if (along < -tile.radius || along > reach + tile.radius) {
        continue;
      }
      const distanceSquared = cx * cx + cy * cy + cz * cz - along * along;
      if (distanceSquared > tile.radius * tile.radius) {
        continue;
      }
      const m = tile.frame.enu;
      const rx = originEcef[0] - tile.frame.origin[0];
      const ry = originEcef[1] - tile.frame.origin[1];
      const rz = originEcef[2] - tile.frame.origin[2];
      const t = tile.raycastLocal(
        m[0] * rx + m[1] * ry + m[2] * rz,
        m[3] * rx + m[4] * ry + m[5] * rz,
        m[6] * rx + m[7] * ry + m[8] * rz,
        m[0] * dirEcef[0] + m[1] * dirEcef[1] + m[2] * dirEcef[2],
        m[3] * dirEcef[0] + m[4] * dirEcef[1] + m[5] * dirEcef[2],
        m[6] * dirEcef[0] + m[7] * dirEcef[1] + m[8] * dirEcef[2],
        reach,
      );
      if (t !== null && t < best) {
        best = t;
      }
    }
    if (!(best <= maxDistM)) {
      return null;
    }
    return {
      distance: best,
      position: [originEcef[0] + dirEcef[0] * best, originEcef[1] + dirEcef[1] * best, originEcef[2] + dirEcef[2] * best],
      source: this.name,
    };
  }

  ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    return this.load === undefined ? Promise.resolve(true) : this.load(latRad, lonRad, radiusM);
  }
}
