/**
 * Collision shapes of landmark models, in the model's own frame. Pure: no imports, no Cesium,
 * no DOM. Used by the model generator (scripts/build-models/landmarks), the generated manifest
 * (src/data/landmarkModels.ts), the runtime collision source and the unit tests.
 *
 * Model frame (the glTF frame of the landmark's GLB): right-handed, metres, +Y up, +Z toward
 * the landmark's `headingDeg`, +X 90 degrees to the LEFT of +Z (with heading 0: +Z north,
 * +X west). Origin on the ground at the landmark's anchor.
 *
 * Shapes are SOLIDS. Five kinds are enough for towers, domes, pyramids and bridges:
 *   box         oriented box (any orientation: beams, cables, inclined legs, deck segments)
 *   cylinder    vertical cylinder (masts, round towers, piers)
 *   frustum     vertical round cone or frustum (spires, antennae, domes as a stack of frustums)
 *   prism       vertical extrusion of a CONVEX polygon, optionally tapered (topScale) towards a
 *               centre: square pyramids (topScale 0 or a small truncated top), obelisks, leg
 *               segments whose top is smaller and shifted (taperCentre outside the polygon)
 *   heightfield a grid of heights over an axis-aligned rectangle, solid down to `bottom`
 *               (rock formations, mounds, irregular roofs)
 * A non-convex footprint is several prisms. A bridge is deck boxes plus towers: the space
 * under the deck is empty, so a ray or an aircraft passes beneath it.
 *
 * Queries (all in model-frame metres):
 *   shapeChord(shape, x, z)          vertical extent [bottom, top] of the solid at (x, z)
 *   shapeRayEntry(shape, o, d, max)  distance along the ray to where it enters the solid
 *                                    (0 when it starts inside), or null
 *   ShapeSet.heightAt(x, z, maxY)    highest TOP surface at (x, z) that is not above maxY
 *                                    (every shape here has one top surface per vertical line)
 *   ShapeSet.raycast(o, d, max)      nearest entry over all shapes
 */

/** [x, y, z] in the model frame, metres. */
export type ShapeVec3 = readonly [number, number, number];
/** [x, z]: a point on the horizontal plane of the model frame, metres. */
export type ShapeVec2 = readonly [number, number];

interface ShapeBase {
  /**
   * Name of the top-level model node this shape belongs to, when that node is placed on the
   * ground separately (see LandmarkPlacement.parts); the shape moves with the node.
   */
  part?: string;
}

export interface BoxShape extends ShapeBase {
  kind: 'box';
  centre: ShapeVec3;
  /** Full size along the box's own x, y and z axes. */
  size: ShapeVec3;
  /**
   * The box's own x, y and z axes as orthonormal unit vectors in the model frame (right-handed).
   * Omitted: axis-aligned.
   */
  axes?: readonly [ShapeVec3, ShapeVec3, ShapeVec3];
}

export interface CylinderShape extends ShapeBase {
  kind: 'cylinder';
  /** Centre of the bottom face. */
  base: ShapeVec3;
  radius: number;
  height: number;
}

export interface FrustumShape extends ShapeBase {
  kind: 'frustum';
  /** Centre of the bottom face. */
  base: ShapeVec3;
  height: number;
  radiusBottom: number;
  /** 0 for a cone. */
  radiusTop: number;
}

export interface PrismShape extends ShapeBase {
  kind: 'prism';
  /** Convex outline, either winding, not closed, at least three points. */
  outline: readonly ShapeVec2[];
  bottom: number;
  top: number;
  /**
   * The top outline is the base outline scaled by this factor about `taperCentre`
   * (1 = straight prism, 0 = pyramid with its apex at taperCentre). Default 1.
   */
  topScale?: number;
  /** Centre of the taper. Default: the mean of the outline points. */
  taperCentre?: ShapeVec2;
}

export interface HeightfieldShape extends ShapeBase {
  kind: 'heightfield';
  /** (x, z) of the grid point heights[0]. */
  origin: ShapeVec2;
  /** Distance between grid points along x and z, metres. */
  cellSize: number;
  /** Grid points along x (>= 2). */
  columns: number;
  /** Grid points along z (>= 2). */
  rows: number;
  /**
   * Top surface heights (model y), row-major: heights[row * columns + column] is the height at
   * (origin.x + column * cellSize, origin.z + row * cellSize). Each cell is two triangles split
   * along the diagonal from (column, row) to (column + 1, row + 1).
   */
  heights: readonly number[];
  /** Model y of the solid's flat underside. */
  bottom: number;
}

export type CollisionShape = BoxShape | CylinderShape | FrustumShape | PrismShape | HeightfieldShape;

export type CollisionShapeKind = CollisionShape['kind'];

// -----------------------------------------------------------------------------------------
// Validation
// -----------------------------------------------------------------------------------------

const finite = (...values: number[]) => values.every((value) => Number.isFinite(value));

/** Signed area of a polygon in (x, z). */
function signedArea(points: readonly ShapeVec2[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % points.length];
    area += x0 * z1 - x1 * z0;
  }
  return area / 2;
}

/** True when the polygon is convex (collinear points allowed) and not degenerate. */
export function isConvexPolygon(points: readonly ShapeVec2[]): boolean {
  if (points.length < 3 || Math.abs(signedArea(points)) < 1e-9) {
    return false;
  }
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [ax, az] = points[i];
    const [bx, bz] = points[(i + 1) % points.length];
    const [cx, cz] = points[(i + 2) % points.length];
    const cross = (bx - ax) * (cz - bz) - (bz - az) * (cx - bx);
    if (Math.abs(cross) < 1e-9) {
      continue;
    }
    const s = Math.sign(cross);
    if (sign === 0) {
      sign = s;
    } else if (s !== sign) {
      return false;
    }
  }
  return true;
}

/** Problems with a shape, as sentences; empty when it is valid. */
export function shapeProblems(shape: CollisionShape): string[] {
  const problems: string[] = [];
  switch (shape.kind) {
    case 'box': {
      if (!finite(...shape.centre, ...shape.size) || shape.size.some((s) => s <= 0)) {
        problems.push('box: centre must be finite and every size > 0');
      }
      if (shape.axes !== undefined) {
        const [a, b, c] = shape.axes;
        const dot = (u: ShapeVec3, v: ShapeVec3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
        const unit = [a, b, c].every((axis) => Math.abs(dot(axis, axis) - 1) < 1e-5);
        const orthogonal = Math.abs(dot(a, b)) < 1e-5 && Math.abs(dot(b, c)) < 1e-5 && Math.abs(dot(a, c)) < 1e-5;
        const cross: ShapeVec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        if (!unit || !orthogonal || dot(cross, c) < 0.999) {
          problems.push('box: axes must be orthonormal and right-handed (x cross y = z)');
        }
      }
      break;
    }
    case 'cylinder':
      if (!finite(...shape.base, shape.radius, shape.height) || shape.radius <= 0 || shape.height <= 0) {
        problems.push('cylinder: base must be finite, radius and height > 0');
      }
      break;
    case 'frustum':
      if (
        !finite(...shape.base, shape.height, shape.radiusBottom, shape.radiusTop) ||
        shape.height <= 0 ||
        shape.radiusBottom < 0 ||
        shape.radiusTop < 0 ||
        shape.radiusBottom + shape.radiusTop <= 0
      ) {
        problems.push('frustum: base must be finite, height > 0, radii >= 0 and not both 0');
      }
      break;
    case 'prism': {
      const scale = shape.topScale ?? 1;
      if (!shape.outline.every((point) => finite(point[0], point[1])) || !finite(shape.bottom, shape.top, scale)) {
        problems.push('prism: outline, bottom, top and topScale must be finite');
      } else {
        if (!isConvexPolygon(shape.outline)) {
          problems.push('prism: outline must be a convex polygon with at least three points (split concave outlines)');
        }
        if (shape.top <= shape.bottom) {
          problems.push('prism: top must be above bottom');
        }
        if (scale < 0) {
          problems.push('prism: topScale must be >= 0');
        }
      }
      break;
    }
    case 'heightfield': {
      const { columns, rows } = shape;
      if (
        !Number.isInteger(columns) ||
        !Number.isInteger(rows) ||
        columns < 2 ||
        rows < 2 ||
        shape.heights.length !== columns * rows ||
        !(shape.cellSize > 0) ||
        !finite(...shape.origin, shape.bottom, ...shape.heights)
      ) {
        problems.push('heightfield: needs columns, rows >= 2, heights.length = columns * rows, cellSize > 0, finite values');
      }
      break;
    }
    default: {
      const unknown: never = shape;
      problems.push(`unknown shape kind ${(unknown as { kind: string }).kind}`);
    }
  }
  return problems;
}

// -----------------------------------------------------------------------------------------
// Prepared shapes
// -----------------------------------------------------------------------------------------

/** A plane n . p <= e (a half-space; the solid is the intersection of several). */
interface HalfSpace {
  nx: number;
  ny: number;
  nz: number;
  e: number;
}

interface PreparedBase {
  readonly shape: CollisionShape;
  /** Bounding sphere. */
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly radius: number;
  /** Horizontal bounds. */
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

interface PreparedConvex extends PreparedBase {
  readonly type: 'convex';
  readonly planes: readonly HalfSpace[];
}

interface PreparedRound extends PreparedBase {
  readonly type: 'round';
  readonly ax: number;
  readonly az: number;
  readonly y0: number;
  readonly height: number;
  readonly rBottom: number;
  readonly rTop: number;
}

interface PreparedHeightfield extends PreparedBase {
  readonly type: 'heightfield';
  readonly field: HeightfieldShape;
  readonly maxHeight: number;
}

export type PreparedShape = PreparedConvex | PreparedRound | PreparedHeightfield;

function boundsFromPoints(shape: CollisionShape, points: readonly ShapeVec3[], extra: Partial<PreparedBase> = {}): PreparedBase {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  let radius = 0;
  for (const [x, y, z] of points) {
    radius = Math.max(radius, Math.hypot(x - cx, y - cy, z - cz));
  }
  return { shape, cx, cy, cz, radius: radius + 1e-6, minX, maxX, minZ, maxZ, ...extra };
}

function prepareBox(shape: BoxShape): PreparedConvex {
  const axes = shape.axes ?? [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const [cx, cy, cz] = shape.centre;
  const planes: HalfSpace[] = [];
  const corners: ShapeVec3[] = [];
  for (let k = 0; k < 3; k += 1) {
    const [ax, ay, az] = axes[k];
    const half = shape.size[k] / 2;
    const centre = ax * cx + ay * cy + az * cz;
    planes.push({ nx: ax, ny: ay, nz: az, e: centre + half }, { nx: -ax, ny: -ay, nz: -az, e: -centre + half });
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const hx = (sx * shape.size[0]) / 2;
        const hy = (sy * shape.size[1]) / 2;
        const hz = (sz * shape.size[2]) / 2;
        corners.push([
          cx + axes[0][0] * hx + axes[1][0] * hy + axes[2][0] * hz,
          cy + axes[0][1] * hx + axes[1][1] * hy + axes[2][1] * hz,
          cz + axes[0][2] * hx + axes[1][2] * hy + axes[2][2] * hz,
        ]);
      }
    }
  }
  return { ...boundsFromPoints(shape, corners), type: 'convex', planes };
}

function preparePrism(shape: PrismShape): PreparedConvex {
  const outline = signedArea(shape.outline) >= 0 ? shape.outline : [...shape.outline].reverse();
  const scale = shape.topScale ?? 1;
  let mx = 0;
  let mz = 0;
  for (const [x, z] of outline) {
    mx += x / outline.length;
    mz += z / outline.length;
  }
  const [tx, tz] = shape.taperCentre ?? [mx, mz];
  const height = shape.top - shape.bottom;
  const planes: HalfSpace[] = [
    { nx: 0, ny: -1, nz: 0, e: -shape.bottom },
    { nx: 0, ny: 1, nz: 0, e: shape.top },
  ];
  // Counter-clockwise in (x, z) (positive area): the outward normal of edge a->b is (dz, -dx).
  for (let i = 0; i < outline.length; i += 1) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    let nx = bz - az;
    let nz = -(bx - ax);
    const length = Math.hypot(nx, nz);
    if (length < 1e-12) {
      continue;
    }
    nx /= length;
    nz /= length;
    // n . (p - t) <= d * s(y),  s(y) = 1 + (scale - 1) (y - bottom) / height,  d = n . (a - t).
    const d = nx * (ax - tx) + nz * (az - tz);
    const k = (d * (scale - 1)) / height;
    planes.push({ nx, ny: -k, nz, e: nx * tx + nz * tz + d - k * shape.bottom });
  }
  const corners: ShapeVec3[] = [];
  for (const [x, z] of outline) {
    corners.push([x, shape.bottom, z], [tx + (x - tx) * scale, shape.top, tz + (z - tz) * scale]);
  }
  return { ...boundsFromPoints(shape, corners), type: 'convex', planes };
}

function prepareRound(shape: CylinderShape | FrustumShape): PreparedRound {
  const [ax, y0, az] = shape.base;
  const rBottom = shape.kind === 'cylinder' ? shape.radius : shape.radiusBottom;
  const rTop = shape.kind === 'cylinder' ? shape.radius : shape.radiusTop;
  const r = Math.max(rBottom, rTop);
  const corners: ShapeVec3[] = [
    [ax - r, y0, az - r],
    [ax + r, y0 + shape.height, az + r],
  ];
  return { ...boundsFromPoints(shape, corners), type: 'round', ax, az, y0, height: shape.height, rBottom, rTop };
}

function prepareHeightfield(shape: HeightfieldShape): PreparedHeightfield {
  const maxHeight = Math.max(shape.bottom, ...shape.heights);
  const [x0, z0] = shape.origin;
  const corners: ShapeVec3[] = [
    [x0, shape.bottom, z0],
    [x0 + (shape.columns - 1) * shape.cellSize, maxHeight, z0 + (shape.rows - 1) * shape.cellSize],
  ];
  return { ...boundsFromPoints(shape, corners), type: 'heightfield', field: shape, maxHeight };
}

/** Validates and precomputes a shape. @throws Error naming the problem. */
export function prepareShape(shape: CollisionShape): PreparedShape {
  const problems = shapeProblems(shape);
  if (problems.length > 0) {
    throw new Error(`Invalid collision shape: ${problems.join('; ')}`);
  }
  switch (shape.kind) {
    case 'box':
      return prepareBox(shape);
    case 'prism':
      return preparePrism(shape);
    case 'cylinder':
    case 'frustum':
      return prepareRound(shape);
    case 'heightfield':
      return prepareHeightfield(shape);
  }
}

// -----------------------------------------------------------------------------------------
// Vertical chords
// -----------------------------------------------------------------------------------------

function convexChord(shape: PreparedConvex, x: number, z: number): [number, number] | null {
  let low = -Infinity;
  let high = Infinity;
  for (const plane of shape.planes) {
    // ny * y <= e - nx x - nz z
    const rest = plane.e - plane.nx * x - plane.nz * z;
    if (Math.abs(plane.ny) < 1e-12) {
      if (rest < 0) {
        return null;
      }
    } else if (plane.ny > 0) {
      high = Math.min(high, rest / plane.ny);
    } else {
      low = Math.max(low, rest / plane.ny);
    }
    if (low > high) {
      return null;
    }
  }
  return Number.isFinite(low) && Number.isFinite(high) ? [low, high] : null;
}

function roundChord(shape: PreparedRound, x: number, z: number): [number, number] | null {
  const d = Math.hypot(x - shape.ax, z - shape.az);
  const { rBottom, rTop, y0, height } = shape;
  if (d > Math.max(rBottom, rTop)) {
    return null;
  }
  if (Math.abs(rTop - rBottom) < 1e-12) {
    return [y0, y0 + height];
  }
  // Height at which the radius equals d.
  const yAt = y0 + ((d - rBottom) / (rTop - rBottom)) * height;
  return rTop < rBottom ? [y0, Math.min(y0 + height, yAt)] : [Math.max(y0, yAt), y0 + height];
}

/** Height of the heightfield's top surface at (x, z), or undefined outside the grid. */
export function heightfieldSurface(field: HeightfieldShape, x: number, z: number): number | undefined {
  const u = (x - field.origin[0]) / field.cellSize;
  const v = (z - field.origin[1]) / field.cellSize;
  if (!(u >= 0 && v >= 0 && u <= field.columns - 1 && v <= field.rows - 1)) {
    return undefined;
  }
  const c = Math.min(Math.floor(u), field.columns - 2);
  const r = Math.min(Math.floor(v), field.rows - 2);
  const fu = u - c;
  const fv = v - r;
  const h = field.heights;
  const h00 = h[r * field.columns + c];
  const h10 = h[r * field.columns + c + 1];
  const h01 = h[(r + 1) * field.columns + c];
  const h11 = h[(r + 1) * field.columns + c + 1];
  return fu >= fv ? h00 + fu * (h10 - h00) + fv * (h11 - h10) : h00 + fv * (h01 - h00) + fu * (h11 - h01);
}

function heightfieldChord(shape: PreparedHeightfield, x: number, z: number): [number, number] | null {
  const top = heightfieldSurface(shape.field, x, z);
  return top === undefined || top <= shape.field.bottom ? null : [shape.field.bottom, top];
}

/** Vertical extent [bottom, top] of the solid on the vertical line through (x, z), or null. */
export function shapeChord(shape: PreparedShape, x: number, z: number): [number, number] | null {
  if (x < shape.minX - 1e-9 || x > shape.maxX + 1e-9 || z < shape.minZ - 1e-9 || z > shape.maxZ + 1e-9) {
    return null;
  }
  switch (shape.type) {
    case 'convex':
      return convexChord(shape, x, z);
    case 'round':
      return roundChord(shape, x, z);
    case 'heightfield':
      return heightfieldChord(shape, x, z);
  }
}

// -----------------------------------------------------------------------------------------
// Rays
// -----------------------------------------------------------------------------------------

function convexRay(shape: PreparedConvex, o: ShapeVec3, d: ShapeVec3, maxT: number): number | null {
  let enter = 0;
  let exit = maxT;
  for (const plane of shape.planes) {
    const denominator = plane.nx * d[0] + plane.ny * d[1] + plane.nz * d[2];
    const distance = plane.e - (plane.nx * o[0] + plane.ny * o[1] + plane.nz * o[2]);
    if (Math.abs(denominator) < 1e-12) {
      if (distance < 0) {
        return null;
      }
      continue;
    }
    const t = distance / denominator;
    if (denominator < 0) {
      enter = Math.max(enter, t);
    } else {
      exit = Math.min(exit, t);
    }
    if (enter > exit) {
      return null;
    }
  }
  return enter;
}

function roundRay(shape: PreparedRound, o: ShapeVec3, d: ShapeVec3, maxT: number): number | null {
  // Slab y0 <= y <= y0 + height.
  let low = 0;
  let high = maxT;
  const s0 = o[1] - shape.y0;
  if (Math.abs(d[1]) < 1e-12) {
    if (s0 < 0 || s0 > shape.height) {
      return null;
    }
  } else {
    const t1 = -s0 / d[1];
    const t2 = (shape.height - s0) / d[1];
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
  }
  if (low > high) {
    return null;
  }
  // Inside where f(t) = |q(t)|^2 - r(s(t))^2 <= 0 (r >= 0 everywhere in the slab).
  const k = (shape.rTop - shape.rBottom) / shape.height;
  const qx = o[0] - shape.ax;
  const qz = o[2] - shape.az;
  const r0 = shape.rBottom + k * s0;
  const kd = k * d[1];
  const a = d[0] * d[0] + d[2] * d[2] - kd * kd;
  const b = 2 * (qx * d[0] + qz * d[2] - r0 * kd);
  const c = qx * qx + qz * qz - r0 * r0;
  const f = (t: number) => (a * t + b) * t + c;
  if (f(low) <= 0) {
    return low;
  }
  // The first root after `low` is where the ray enters.
  let roots: number[];
  if (Math.abs(a) < 1e-12) {
    roots = Math.abs(b) < 1e-12 ? [] : [-c / b];
  } else {
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) {
      return null;
    }
    const sq = Math.sqrt(discriminant);
    // Numerically stable pair of roots.
    const qq = -0.5 * (b + Math.sign(b || 1) * sq);
    roots = [qq / a, Math.abs(qq) < 1e-300 ? -b / (2 * a) : c / qq].sort((p, q) => p - q);
  }
  for (const root of roots) {
    if (root > low && root <= high) {
      return root;
    }
  }
  return null;
}

function heightfieldRay(shape: PreparedHeightfield, o: ShapeVec3, d: ShapeVec3, maxT: number): number | null {
  const field = shape.field;
  const [x0, z0] = field.origin;
  const x1 = x0 + (field.columns - 1) * field.cellSize;
  const z1 = z0 + (field.rows - 1) * field.cellSize;
  // Clip to the bounding box.
  let low = 0;
  let high = maxT;
  const slabs: [number, number, number, number][] = [
    [o[0], d[0], x0, x1],
    [o[1], d[1], field.bottom, shape.maxHeight],
    [o[2], d[2], z0, z1],
  ];
  for (const [p, v, min, max] of slabs) {
    if (Math.abs(v) < 1e-12) {
      if (p < min || p > max) {
        return null;
      }
      continue;
    }
    const t1 = (min - p) / v;
    const t2 = (max - p) / v;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
    if (low > high) {
      return null;
    }
  }
  // Breakpoints: where the horizontal projection crosses grid lines or cell diagonals. Between
  // two of them the surface under the ray is one plane, so the clearance is linear.
  const cell = field.cellSize;
  const breaks: number[] = [low, high];
  const addCrossings = (p0: number, dp: number, origin: number, count: number) => {
    if (Math.abs(dp) < 1e-12) {
      return;
    }
    const a = (p0 + dp * low - origin) / cell;
    const b = (p0 + dp * high - origin) / cell;
    for (let i = Math.ceil(Math.min(a, b)); i <= Math.floor(Math.max(a, b)) && i <= count; i += 1) {
      const t = (origin + i * cell - p0) / dp;
      if (t > low && t < high) {
        breaks.push(t);
      }
    }
  };
  addCrossings(o[0], d[0], x0, field.columns);
  addCrossings(o[2], d[2], z0, field.rows);
  // Cell diagonals: u - v = integer, with u = (x - x0) / cell and v = (z - z0) / cell.
  addCrossings(o[0] - o[2] + (z0 - x0), d[0] - d[2], 0, field.columns);
  // Where the ray crosses the underside.
  if (Math.abs(d[1]) > 1e-12) {
    const t = (field.bottom - o[1]) / d[1];
    if (t > low && t < high) {
      breaks.push(t);
    }
  }
  breaks.sort((p, q) => p - q);

  const clearance = (t: number) => {
    const x = Math.min(Math.max(o[0] + d[0] * t, x0), x1);
    const z = Math.min(Math.max(o[2] + d[2] * t, z0), z1);
    return (heightfieldSurface(field, x, z) ?? field.bottom) - (o[1] + d[1] * t);
  };
  const above = (t: number) => o[1] + d[1] * t - field.bottom;
  // Earliest t in [t0, t1] with g(t) >= 0 for a linear g given at both ends; null if none.
  const earliest = (t0: number, t1: number, g0: number, g1: number): [number, number] | null => {
    if (g0 >= 0 && g1 >= 0) {
      return [t0, t1];
    }
    if (g0 < 0 && g1 < 0) {
      return null;
    }
    const t = t0 + ((t1 - t0) * g0) / (g0 - g1);
    return g0 >= 0 ? [t0, t] : [t, t1];
  };
  for (let i = 0; i + 1 < breaks.length; i += 1) {
    const t0 = breaks[i];
    const t1 = breaks[i + 1];
    if (t1 - t0 < 1e-12) {
      continue;
    }
    const surface = earliest(t0, t1, clearance(t0), clearance(t1));
    const floor = earliest(t0, t1, above(t0), above(t1));
    if (surface === null || floor === null) {
      continue;
    }
    const start = Math.max(surface[0], floor[0]);
    if (start <= Math.min(surface[1], floor[1]) + 1e-9) {
      return start;
    }
  }
  return null;
}

/**
 * Distance along the ray `o + t d` (d a unit vector) at which it enters the solid, 0 when it
 * starts inside; null when it does not reach the solid within maxT.
 */
export function shapeRayEntry(shape: PreparedShape, o: ShapeVec3, d: ShapeVec3, maxT: number): number | null {
  // Bounding sphere rejection.
  const rx = shape.cx - o[0];
  const ry = shape.cy - o[1];
  const rz = shape.cz - o[2];
  const along = rx * d[0] + ry * d[1] + rz * d[2];
  const squared = rx * rx + ry * ry + rz * rz;
  const radius2 = shape.radius * shape.radius;
  if (squared > radius2) {
    if (along < 0 || squared - along * along > radius2 || along - shape.radius > maxT) {
      return null;
    }
  }
  switch (shape.type) {
    case 'convex':
      return convexRay(shape, o, d, maxT);
    case 'round':
      return roundRay(shape, o, d, maxT);
    case 'heightfield':
      return heightfieldRay(shape, o, d, maxT);
  }
}

/** The same shape moved up by dy metres (a part of the model placed on its own ground). */
export function shiftShape(shape: CollisionShape, dy: number): CollisionShape {
  if (dy === 0) {
    return shape;
  }
  switch (shape.kind) {
    case 'box':
      return { ...shape, centre: [shape.centre[0], shape.centre[1] + dy, shape.centre[2]] };
    case 'cylinder':
    case 'frustum':
      return { ...shape, base: [shape.base[0], shape.base[1] + dy, shape.base[2]] };
    case 'prism':
      return { ...shape, bottom: shape.bottom + dy, top: shape.top + dy };
    case 'heightfield':
      return { ...shape, bottom: shape.bottom + dy, heights: shape.heights.map((h) => h + dy) };
  }
}

// -----------------------------------------------------------------------------------------
// Shape lists
// -----------------------------------------------------------------------------------------

/**
 * Highest top surface over a list of shapes at (x, z) that is not above maxY, or undefined.
 * Every shape kind has exactly one top surface per vertical line (they are convex along the
 * vertical), so a shape whose top is above maxY contributes nothing: the aircraft is under it
 * or inside it, and the next surface down belongs to another shape (or to the terrain).
 */
export function shapesHeightAt(shapes: readonly PreparedShape[], x: number, z: number, maxY = Infinity): number | undefined {
  let best: number | undefined;
  for (const shape of shapes) {
    const chord = shapeChord(shape, x, z);
    if (chord !== null && chord[1] <= maxY && (best === undefined || chord[1] > best)) {
      best = chord[1];
    }
  }
  return best;
}

export interface ShapeHit {
  distance: number;
  /** Index of the shape in the list. */
  index: number;
}

/** Nearest ray entry over a list of shapes (d a unit vector), or null. */
export function shapesRaycast(shapes: readonly PreparedShape[], o: ShapeVec3, d: ShapeVec3, maxDist: number): ShapeHit | null {
  let best: ShapeHit | null = null;
  for (let index = 0; index < shapes.length; index += 1) {
    const t = shapeRayEntry(shapes[index], o, d, best === null ? maxDist : best.distance);
    if (t !== null && (best === null || t < best.distance)) {
      best = { distance: t, index };
    }
  }
  return best;
}

/** Edge of a ShapeSet grid cell, metres. */
const GRID_CELL_M = 40;

/**
 * A landmark's prepared shapes with a horizontal grid index, so that `heightAt` only looks at
 * the few shapes over a point (a bridge has a hundred). `raycast` relies on the shapes'
 * bounding spheres.
 */
export class ShapeSet {
  readonly shapes: readonly PreparedShape[];
  /** Largest distance of any shape from the model origin. */
  readonly radius: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: number[][];

  constructor(shapes: readonly CollisionShape[]) {
    this.shapes = shapes.map(prepareShape);
    let radius = 0;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const shape of this.shapes) {
      radius = Math.max(radius, Math.hypot(shape.cx, shape.cy, shape.cz) + shape.radius);
      minX = Math.min(minX, shape.minX);
      minZ = Math.min(minZ, shape.minZ);
      maxX = Math.max(maxX, shape.maxX);
      maxZ = Math.max(maxZ, shape.maxZ);
    }
    this.radius = radius;
    if (this.shapes.length === 0) {
      this.minX = 0;
      this.minZ = 0;
      this.columns = 0;
      this.rows = 0;
      this.cells = [];
      return;
    }
    this.minX = minX;
    this.minZ = minZ;
    this.columns = Math.max(1, Math.ceil((maxX - minX) / GRID_CELL_M) + 1);
    this.rows = Math.max(1, Math.ceil((maxZ - minZ) / GRID_CELL_M) + 1);
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
    this.shapes.forEach((shape, index) => {
      const c0 = Math.floor((shape.minX - minX) / GRID_CELL_M);
      const c1 = Math.floor((shape.maxX - minX) / GRID_CELL_M);
      const r0 = Math.floor((shape.minZ - minZ) / GRID_CELL_M);
      const r1 = Math.floor((shape.maxZ - minZ) / GRID_CELL_M);
      for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) {
          this.cells[r * this.columns + c].push(index);
        }
      }
    });
  }

  /** See `shapesHeightAt`. */
  heightAt(x: number, z: number, maxY = Infinity): number | undefined {
    const c = Math.floor((x - this.minX) / GRID_CELL_M);
    const r = Math.floor((z - this.minZ) / GRID_CELL_M);
    if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) {
      return undefined;
    }
    let best: number | undefined;
    for (const index of this.cells[r * this.columns + c]) {
      const chord = shapeChord(this.shapes[index], x, z);
      if (chord !== null && chord[1] <= maxY && (best === undefined || chord[1] > best)) {
        best = chord[1];
      }
    }
    return best;
  }

  /** See `shapesRaycast`. */
  raycast(o: ShapeVec3, d: ShapeVec3, maxDist: number): ShapeHit | null {
    return shapesRaycast(this.shapes, o, d, maxDist);
  }
}
