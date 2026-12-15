/**
 * Terrain overrides: places where the elevation data is wrong for the game and is replaced by a
 * surface we define. Applied by the TerrainStore to every tile as it arrives (and to cached
 * tiles when the zones change), so the drawn terrain and the collision heights, which both
 * read the store's tiles, agree by construction.
 *
 * Why: the global 30 m data is a surface model in places. It holds the Giza pyramids as
 * displaced sand-cone mounds that poke through our pyramid models, and it predates land
 * reclaimed since 2000 (Palm Jumeirah), which the open-water clamp then holds at sea level.
 *
 * A zone is an outline (polygon or circle, geodetic degrees), a height in metres above mean sea
 * level (EGM96) and a mode:
 *   'flatten'  inside the outline the surface is exactly that height (mounds removed, hollows
 *              filled): a building's levelled platform;
 *   'raise'    inside the outline terrain below that height is raised to it and higher terrain
 *              is kept: land the data is missing.
 * Outside the outline the override fades out over `blendM` metres (smoothstep of the distance
 * to the outline), so the surface joins the data without a step; 0 gives a sharp edge.
 * Zones apply in order; a later zone sees the result of the earlier ones.
 *
 * Geometry: each zone works in a local plane around its own reference point (east and north
 * metres, from the WGS84 radii of curvature there), which is exact to well under a metre over
 * the few kilometres a zone spans. Heights are converted to ellipsoidal with the geoid
 * undulation at that reference point, the same correction the tiles get.
 *
 * Pure (no DOM, no Cesium): unit-tested in Node.
 */
import { geoidUndulation } from '../../../lib/geo/geoid';
import { meridianRadius, primeVerticalRadius } from '../../../lib/geo/wgs84';
import { TILE_SIZE, pixelXToLon, pixelYToLat } from './tileMath';

export interface GeoVertex {
  latDeg: number;
  lonDeg: number;
}

export type TerrainOverrideShape =
  | { kind: 'polygon'; points: readonly GeoVertex[] }
  | { kind: 'circle'; centre: GeoVertex; radiusM: number };

export type TerrainOverrideMode = 'flatten' | 'raise';

export interface TerrainOverrideZone {
  /** Where the override is complete. A polygon is simple (not self-intersecting), either winding. */
  shape: TerrainOverrideShape;
  mode: TerrainOverrideMode;
  /** Height of the surface inside, metres above mean sea level. */
  heightMslM: number;
  /** Width of the band outside the outline over which the override fades out, metres (>= 0). */
  blendM: number;
}

const DEG = Math.PI / 180;
/** The edge index of a polygon has at most this many cells along its longer side. */
const MAX_GRID_CELLS = 512;

/** A zone prepared for fast application to tiles. Build with `compileTerrainOverrides`. */
export interface CompiledTerrainZone {
  readonly zone: TerrainOverrideZone;
  /** Reference point of the local plane, radians. */
  readonly lat0: number;
  readonly lon0: number;
  /** Metres per radian of latitude and of longitude at the reference point. */
  readonly mLat: number;
  readonly mLon: number;
  /** Ellipsoidal target height, metres. */
  readonly targetM: number;
  /** Local bounds of the outline grown by the blend band, metres (x east, y north). */
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  /** Polygon vertices in the local plane (x east, y north); empty for a circle. */
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  /** Circle radius in metres (0 for a polygon); the circle is centred on the reference point. */
  readonly radiusM: number;
  /** Polygon edges by grid cell (compressed rows): cell c holds edges cellEdges[cellStart[c] .. cellStart[c + 1]). */
  readonly grid: EdgeGrid | null;
}

interface EdgeGrid {
  readonly cellM: number;
  readonly originX: number;
  readonly originY: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellStart: Int32Array;
  readonly cellEdges: Int32Array;
}

/** Why a zone cannot be used (empty when it is valid). */
export function terrainZoneProblems(zone: TerrainOverrideZone): string[] {
  const problems: string[] = [];
  const finitePoint = (p: GeoVertex) => Number.isFinite(p.latDeg) && Number.isFinite(p.lonDeg) && Math.abs(p.latDeg) < 85;
  if (zone.mode !== 'flatten' && zone.mode !== 'raise') problems.push(`unknown mode '${String(zone.mode)}'`);
  if (!Number.isFinite(zone.heightMslM)) problems.push('heightMslM must be finite');
  if (!(zone.blendM >= 0 && Number.isFinite(zone.blendM))) problems.push('blendM must be finite and >= 0');
  const shape = zone.shape;
  if (shape.kind === 'circle') {
    if (!finitePoint(shape.centre)) problems.push('circle centre must be finite (and within the Mercator range)');
    if (!(shape.radiusM > 0 && Number.isFinite(shape.radiusM))) problems.push('circle radiusM must be > 0');
  } else if (shape.kind === 'polygon') {
    if (shape.points.length < 3) problems.push('a polygon needs at least 3 points');
    if (!shape.points.every(finitePoint)) problems.push('polygon points must be finite (and within the Mercator range)');
  } else {
    problems.push('shape must be a polygon or a circle');
  }
  return problems;
}

/** Longitude difference wrapped into [-pi, pi). */
function wrapDelta(d: number): number {
  return d - 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
}

function buildEdgeGrid(xs: Float64Array, ys: Float64Array, blendM: number): EdgeGrid {
  const n = xs.length;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i += 1) {
    minX = Math.min(minX, xs[i]);
    maxX = Math.max(maxX, xs[i]);
    minY = Math.min(minY, ys[i]);
    maxY = Math.max(maxY, ys[i]);
  }
  // Cells at least as large as the blend band: every edge within blendM of a point is then
  // registered in the point's cell or one of its eight neighbours.
  const cellM = Math.max(blendM, Math.max(maxX - minX, maxY - minY) / MAX_GRID_CELLS, 1);
  const cols = Math.floor((maxX - minX) / cellM) + 1;
  const rows = Math.floor((maxY - minY) / cellM) + 1;
  const counts = new Int32Array(cols * rows + 1);
  const span = (i: number) => {
    const j = (i + 1) % n;
    return [
      Math.floor((Math.min(xs[i], xs[j]) - minX) / cellM),
      Math.floor((Math.max(xs[i], xs[j]) - minX) / cellM),
      Math.floor((Math.min(ys[i], ys[j]) - minY) / cellM),
      Math.floor((Math.max(ys[i], ys[j]) - minY) / cellM),
    ];
  };
  for (let i = 0; i < n; i += 1) {
    const [c0, c1, r0, r1] = span(i);
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) counts[r * cols + c + 1] += 1;
  }
  for (let k = 1; k < counts.length; k += 1) counts[k] += counts[k - 1];
  const cellStart = counts.slice();
  const fill = counts.slice(0, cols * rows);
  const cellEdges = new Int32Array(cellStart[cols * rows]);
  for (let i = 0; i < n; i += 1) {
    const [c0, c1, r0, r1] = span(i);
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        cellEdges[fill[r * cols + c]] = i;
        fill[r * cols + c] += 1;
      }
    }
  }
  return { cellM, originX: minX, originY: minY, cols, rows, cellStart, cellEdges };
}

/** Prepares zones for `applyTerrainOverrides`. Throws on an invalid zone (see terrainZoneProblems). */
export function compileTerrainOverrides(zones: readonly TerrainOverrideZone[]): CompiledTerrainZone[] {
  return zones.map((zone) => {
    const problems = terrainZoneProblems(zone);
    if (problems.length > 0) throw new Error(`Invalid terrain override: ${problems.join('; ')}`);
    const shape = zone.shape;
    let latRef: number;
    let lonRef: number;
    if (shape.kind === 'circle') {
      latRef = shape.centre.latDeg * DEG;
      lonRef = shape.centre.lonDeg * DEG;
    } else {
      // The middle of the outline's extent (longitudes taken relative to the first point, so
      // an outline across the antimeridian is handled).
      const first = shape.points[0].lonDeg * DEG;
      let south = Infinity;
      let north = -Infinity;
      let west = Infinity;
      let east = -Infinity;
      for (const p of shape.points) {
        const dl = wrapDelta(p.lonDeg * DEG - first);
        south = Math.min(south, p.latDeg * DEG);
        north = Math.max(north, p.latDeg * DEG);
        west = Math.min(west, dl);
        east = Math.max(east, dl);
      }
      latRef = (south + north) / 2;
      lonRef = wrapDelta(first + (west + east) / 2);
    }
    const mLat = meridianRadius(latRef);
    const mLon = primeVerticalRadius(latRef) * Math.cos(latRef);
    const targetM = zone.heightMslM + geoidUndulation(latRef / DEG, lonRef / DEG);
    const blend = zone.blendM;
    if (shape.kind === 'circle') {
      const r = shape.radiusM + blend;
      return {
        zone,
        lat0: latRef,
        lon0: lonRef,
        mLat,
        mLon,
        targetM,
        minX: -r,
        maxX: r,
        minY: -r,
        maxY: r,
        xs: new Float64Array(0),
        ys: new Float64Array(0),
        radiusM: shape.radiusM,
        grid: null,
      };
    }
    const n = shape.points.length;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    shape.points.forEach((p, i) => {
      xs[i] = wrapDelta(p.lonDeg * DEG - lonRef) * mLon;
      ys[i] = (p.latDeg * DEG - latRef) * mLat;
      minX = Math.min(minX, xs[i]);
      maxX = Math.max(maxX, xs[i]);
      minY = Math.min(minY, ys[i]);
      maxY = Math.max(maxY, ys[i]);
    });
    return {
      zone,
      lat0: latRef,
      lon0: lonRef,
      mLat,
      mLon,
      targetM,
      minX: minX - blend,
      maxX: maxX + blend,
      minY: minY - blend,
      maxY: maxY + blend,
      xs,
      ys,
      radiusM: 0,
      grid: blend > 0 ? buildEdgeGrid(xs, ys, blend) : null,
    };
  });
}

/** Distance from a local point to the nearest polygon edge registered around it; Infinity when none is within a cell. */
function distanceToOutline(zone: CompiledTerrainZone, px: number, py: number): number {
  const grid = zone.grid;
  if (grid === null) return Infinity;
  const c = Math.floor((px - grid.originX) / grid.cellM);
  const r = Math.floor((py - grid.originY) / grid.cellM);
  const { xs, ys } = zone;
  const n = xs.length;
  let best = Infinity;
  for (let rr = Math.max(r - 1, 0); rr <= Math.min(r + 1, grid.rows - 1); rr += 1) {
    for (let cc = Math.max(c - 1, 0); cc <= Math.min(c + 1, grid.cols - 1); cc += 1) {
      const cell = rr * grid.cols + cc;
      for (let k = grid.cellStart[cell]; k < grid.cellStart[cell + 1]; k += 1) {
        const i = grid.cellEdges[k];
        const j = i + 1 === n ? 0 : i + 1;
        const ax = xs[i];
        const ay = ys[i];
        const dx = xs[j] - ax;
        const dy = ys[j] - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / len2, 0), 1) : 0;
        const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

/** Weight of a zone at distance d outside its outline: 1 on the outline, 0 at blendM and beyond. */
export function blendWeight(distanceM: number, blendM: number): number {
  if (distanceM <= 0) return 1;
  if (!(blendM > 0) || distanceM >= blendM) return 0;
  const t = 1 - distanceM / blendM;
  return t * t * (3 - 2 * t);
}

/** The surface a zone makes of a data height `h` with weight `w`. */
export function overrideHeight(zone: CompiledTerrainZone, h: number, w: number): number {
  if (w <= 0) return h;
  const goal = zone.zone.mode === 'flatten' ? zone.targetM : Math.max(h, zone.targetM);
  return h + (goal - h) * w;
}

/** Bounds of tile (z, x, y) in radians. */
function tileBounds(z: number, x: number, y: number): { west: number; east: number; north: number; south: number } {
  return {
    west: pixelXToLon(x * TILE_SIZE, z),
    east: pixelXToLon((x + 1) * TILE_SIZE, z),
    north: pixelYToLat(y * TILE_SIZE, z),
    south: pixelYToLat((y + 1) * TILE_SIZE, z),
  };
}

/** True when a zone (with its blend band) may change some sample of tile (z, x, y). */
export function zoneTouchesTile(zone: CompiledTerrainZone, z: number, x: number, y: number): boolean {
  const b = tileBounds(z, x, y);
  const south = (b.south - zone.lat0) * zone.mLat;
  const north = (b.north - zone.lat0) * zone.mLat;
  if (north < zone.minY || south > zone.maxY) return false;
  // Longitudes relative to the reference point; the tile is at most 360 degrees wide (zoom 0).
  const width = b.east - b.west;
  if (width >= 2 * Math.PI - 1e-12) return true;
  const west = wrapDelta(b.west - zone.lon0) * zone.mLon;
  const east = west + width * zone.mLon;
  return east >= zone.minX && west <= zone.maxX;
}

/**
 * Applies zones to one tile's heights in place: 256 x 256 ellipsoidal heights at pixel
 * centres, row-major from the north-west corner (the TerrainStore's layout).
 * @returns the number of samples that changed.
 */
export function applyTerrainOverrides(
  heights: Float32Array,
  z: number,
  x: number,
  y: number,
  zones: readonly CompiledTerrainZone[],
): number {
  let changed = 0;
  const lons = new Float64Array(TILE_SIZE);
  for (let i = 0; i < TILE_SIZE; i += 1) lons[i] = pixelXToLon(x * TILE_SIZE + i + 0.5, z);
  const local = new Float64Array(TILE_SIZE);
  const crossings: number[] = [];
  for (const zone of zones) {
    if (!zoneTouchesTile(zone, z, x, y)) continue;
    const { xs, ys, mLat, mLon } = zone;
    const n = xs.length;
    const blend = zone.zone.blendM;
    for (let i = 0; i < TILE_SIZE; i += 1) local[i] = wrapDelta(lons[i] - zone.lon0) * mLon;
    for (let j = 0; j < TILE_SIZE; j += 1) {
      const py = (pixelYToLat(y * TILE_SIZE + j + 0.5, z) - zone.lat0) * mLat;
      if (py < zone.minY || py > zone.maxY) continue;
      // Polygon: where this row crosses the outline, sorted west to east.
      crossings.length = 0;
      for (let e = 0; e < n; e += 1) {
        const f = e + 1 === n ? 0 : e + 1;
        const ya = ys[e];
        const yb = ys[f];
        if (ya > py !== yb > py) crossings.push(xs[e] + ((py - ya) * (xs[f] - xs[e])) / (yb - ya));
      }
      crossings.sort((a, b) => a - b);
      let k = 0;
      const base = j * TILE_SIZE;
      for (let i = 0; i < TILE_SIZE; i += 1) {
        const px = local[i];
        if (px < zone.minX || px > zone.maxX) continue;
        let w: number;
        if (n === 0) {
          w = blendWeight(Math.hypot(px, py) - zone.radiusM, blend);
        } else {
          // Columns are visited west to east (local x increases with i within a tile).
          while (k < crossings.length && crossings[k] <= px) k += 1;
          w = k % 2 === 1 ? 1 : blendWeight(distanceToOutline(zone, px, py), blend);
        }
        if (w <= 0) continue;
        const before = heights[base + i];
        const after = overrideHeight(zone, before, w);
        if (after !== before) {
          heights[base + i] = after;
          changed += 1;
        }
      }
    }
  }
  return changed;
}

/**
 * The override surface at one point (radians) over a data height: what applying the zones to a
 * sample there gives. Used by tests and tools; tiles use `applyTerrainOverrides`.
 */
export function overrideAt(zones: readonly CompiledTerrainZone[], latRad: number, lonRad: number, dataHeightM: number): number {
  let h = dataHeightM;
  for (const zone of zones) {
    const px = wrapDelta(lonRad - zone.lon0) * zone.mLon;
    const py = (latRad - zone.lat0) * zone.mLat;
    if (px < zone.minX || px > zone.maxX || py < zone.minY || py > zone.maxY) continue;
    let w: number;
    if (zone.xs.length === 0) {
      w = blendWeight(Math.hypot(px, py) - zone.radiusM, zone.zone.blendM);
    } else {
      let inside = false;
      const { xs, ys } = zone;
      for (let i = 0, j = xs.length - 1; i < xs.length; j = i, i += 1) {
        if (ys[i] > py !== ys[j] > py && px < xs[i] + ((py - ys[i]) * (xs[j] - xs[i])) / (ys[j] - ys[i])) inside = !inside;
      }
      w = inside ? 1 : blendWeight(distanceToOutline(zone, px, py), zone.zone.blendM);
    }
    h = overrideHeight(zone, h, w);
  }
  return h;
}
