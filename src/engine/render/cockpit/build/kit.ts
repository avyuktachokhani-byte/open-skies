/**
 * MeshKit: accumulates flat-shaded, vertex-coloured triangles into one BufferGeometry, so a
 * whole cockpit shell is a single draw call. Primitives are positioned through a transform
 * stack. Works in Node (no DOM): the layouts' geometry is unit-tested.
 *
 * Colours are given as 0xRRGGBB in sRGB and stored linear (three.js colour management).
 */
import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Vector3 } from 'three';
import type { Facet, P3 } from '../layouts/types';
import { facetNormal, facetPoint } from '../layouts/types';

const scratchColor = new Color();

export class MeshKit {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private matrix = new Matrix4();
  private normalMatrix = new Matrix3();
  private readonly stack: Matrix4[] = [];
  private readonly va = new Vector3();
  private readonly vb = new Vector3();
  private readonly vc = new Vector3();
  private readonly vn = new Vector3();
  private readonly e1 = new Vector3();
  private readonly e2 = new Vector3();
  private r = 1;
  private g = 1;
  private b = 1;

  /** Number of triangles so far. */
  get triangles(): number {
    return this.positions.length / 9;
  }

  /** Sets the colour of the primitives that follow. */
  color(hex: number): this {
    scratchColor.setHex(hex);
    this.r = scratchColor.r;
    this.g = scratchColor.g;
    this.b = scratchColor.b;
    return this;
  }

  /** Runs `body` with an extra transform applied to everything it adds. */
  with(transform: Matrix4, body: () => void): void {
    this.stack.push(this.matrix);
    this.matrix = this.matrix.clone().multiply(transform);
    this.normalMatrix = new Matrix3().getNormalMatrix(this.matrix);
    try {
      body();
    } finally {
      this.matrix = this.stack.pop() ?? new Matrix4();
      this.normalMatrix = new Matrix3().getNormalMatrix(this.matrix);
    }
  }

  /** Runs `body` translated to `origin`. */
  at(origin: P3, body: () => void): void {
    this.with(new Matrix4().makeTranslation(origin[0], origin[1], origin[2]), body);
  }

  /** Runs `body` in a facet's frame: x along `right`, y along `up`, z out of the facet, origin at (u, v, w). */
  onFacet(facet: Facet, u: number, v: number, w: number, body: () => void): void {
    const n = facetNormal(facet);
    const p = facetPoint(facet, u, v, w);
    const m = new Matrix4().makeBasis(
      new Vector3(...facet.right),
      new Vector3(...facet.up),
      new Vector3(n[0], n[1], n[2]),
    );
    m.setPosition(p[0], p[1], p[2]);
    this.with(m, body);
  }

  // --- raw triangles --------------------------------------------------------------------------

  /** One triangle with its face normal. */
  tri(a: P3, b: P3, c: P3): this {
    const va = this.va.set(a[0], a[1], a[2]).applyMatrix4(this.matrix);
    const vb = this.vb.set(b[0], b[1], b[2]).applyMatrix4(this.matrix);
    const vc = this.vc.set(c[0], c[1], c[2]).applyMatrix4(this.matrix);
    this.e1.subVectors(vb, va);
    this.e2.subVectors(vc, va);
    const n = this.vn.crossVectors(this.e1, this.e2);
    if (n.lengthSq() < 1e-16) {
      return this;
    }
    n.normalize();
    this.push(va, n);
    this.push(vb, n);
    this.push(vc, n);
    return this;
  }

  /** A quad a-b-c-d (two triangles). */
  quad(a: P3, b: P3, c: P3, d: P3): this {
    this.tri(a, b, c);
    this.tri(a, c, d);
    return this;
  }

  /** A triangle with explicit per-vertex normals (already in the local frame). */
  smoothTri(a: P3, b: P3, c: P3, na: P3, nb: P3, nc: P3): this {
    const pts = [a, b, c];
    const ns = [na, nb, nc];
    for (let i = 0; i < 3; i += 1) {
      const p = this.va.set(pts[i][0], pts[i][1], pts[i][2]).applyMatrix4(this.matrix);
      const n = this.vn.set(ns[i][0], ns[i][1], ns[i][2]).applyMatrix3(this.normalMatrix).normalize();
      this.push(p, n);
    }
    return this;
  }

  // --- solids ---------------------------------------------------------------------------------

  /** Axis-aligned box between two corners (local frame). */
  box(min: P3, max: P3): this {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const p = (x: number, y: number, z: number): P3 => [x, y, z];
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)); // +z
    this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)); // -z
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)); // +x
    this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)); // -x
    this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)); // +y
    this.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)); // -y
    return this;
  }

  /** Box centred on a point with a size. */
  boxAt(centre: P3, size: P3): this {
    const [cx, cy, cz] = centre;
    const [sx, sy, sz] = size;
    return this.box([cx - sx / 2, cy - sy / 2, cz - sz / 2], [cx + sx / 2, cy + sy / 2, cz + sz / 2]);
  }

  /**
   * A prism: a closed polygon in the (a, b) plane extruded along the third axis.
   * @param axis the extrusion axis: 'x' (polygon in y-z), 'y' (polygon in z-x... given as [x, z]) or 'z' (polygon in x-y).
   */
  prism(axis: 'x' | 'y' | 'z', polygon: readonly (readonly [number, number])[], from: number, to: number, caps = true): this {
    const point = (pt: readonly [number, number], t: number): P3 => {
      switch (axis) {
        case 'x':
          return [t, pt[0], pt[1]];
        case 'y':
          return [pt[0], t, pt[1]];
        default:
          return [pt[0], pt[1], t];
      }
    };
    const n = polygon.length;
    for (let i = 0; i < n; i += 1) {
      const a = polygon[i];
      const b = polygon[(i + 1) % n];
      this.quad(point(a, from), point(b, from), point(b, to), point(a, to));
    }
    if (caps) {
      // Fan triangulation: the profiles used are convex or star-shaped from their first point.
      for (let i = 1; i < n - 1; i += 1) {
        this.tri(point(polygon[0], from), point(polygon[i + 1], from), point(polygon[i], from));
        this.tri(point(polygon[0], to), point(polygon[i], to), point(polygon[i + 1], to));
      }
    }
    return this;
  }

  /** Cylinder (or cone) between two points, smooth sides, optional flat caps. */
  cylinder(a: P3, b: P3, radiusA: number, radiusB = radiusA, segments = 12, caps = true): this {
    const axis = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = axis.length();
    if (length < 1e-9) {
      return this;
    }
    axis.divideScalar(length);
    const helper = Math.abs(axis.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const u = new Vector3().crossVectors(axis, helper).normalize();
    const v = new Vector3().crossVectors(axis, u).normalize();
    const slope = (radiusA - radiusB) / length;
    const ring = (centre: P3, r: number, angle: number): P3 => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      return [
        centre[0] + (u.x * c + v.x * s) * r,
        centre[1] + (u.y * c + v.y * s) * r,
        centre[2] + (u.z * c + v.z * s) * r,
      ];
    };
    const normal = (angle: number): P3 => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const n = new Vector3(u.x * c + v.x * s, u.y * c + v.y * s, u.z * c + v.z * s)
        .addScaledVector(axis, slope)
        .normalize();
      return [n.x, n.y, n.z];
    };
    for (let i = 0; i < segments; i += 1) {
      const t0 = (i / segments) * Math.PI * 2;
      const t1 = ((i + 1) / segments) * Math.PI * 2;
      const a0 = ring(a, radiusA, t0);
      const a1 = ring(a, radiusA, t1);
      const b0 = ring(b, radiusB, t0);
      const b1 = ring(b, radiusB, t1);
      const n0 = normal(t0);
      const n1 = normal(t1);
      this.smoothTri(a0, a1, b1, n0, n1, n1);
      this.smoothTri(a0, b1, b0, n0, n1, n0);
      if (caps) {
        if (radiusA > 0) {
          this.tri(a, a1, a0);
        }
        if (radiusB > 0) {
          this.tri(b, b0, b1);
        }
      }
    }
    return this;
  }

  /** Flat disc facing +z in the local frame (use onFacet / with to place it). */
  disc(radius: number, segments = 24, z = 0): this {
    for (let i = 0; i < segments; i += 1) {
      const t0 = (i / segments) * Math.PI * 2;
      const t1 = ((i + 1) / segments) * Math.PI * 2;
      this.tri([0, 0, z], [Math.cos(t0) * radius, Math.sin(t0) * radius, z], [Math.cos(t1) * radius, Math.sin(t1) * radius, z]);
    }
    return this;
  }

  /** Flat ring facing +z in the local frame. */
  ring(inner: number, outer: number, segments = 24, z = 0): this {
    for (let i = 0; i < segments; i += 1) {
      const t0 = (i / segments) * Math.PI * 2;
      const t1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(t0);
      const s0 = Math.sin(t0);
      const c1 = Math.cos(t1);
      const s1 = Math.sin(t1);
      this.quad([c0 * inner, s0 * inner, z], [c0 * outer, s0 * outer, z], [c1 * outer, s1 * outer, z], [c1 * inner, s1 * inner, z]);
    }
    return this;
  }

  /** A bezel around a round dial facing +z: a short tube from z = 0 to `depth` plus a front ring. */
  roundBezel(radius: number, width: number, depth: number, segments = 28): this {
    this.cylinder([0, 0, 0], [0, 0, depth], radius, radius, segments, false);
    this.cylinder([0, 0, 0], [0, 0, depth], radius + width, radius + width, segments, false);
    this.ring(radius, radius + width, segments, depth);
    return this;
  }

  /** A rectangular frame (bezel) facing +z around a w x h opening: `border` wide, `depth` deep. */
  rectBezel(w: number, h: number, border: number, depth: number): this {
    const x0 = -w / 2;
    const x1 = w / 2;
    const y0 = -h / 2;
    const y1 = h / 2;
    this.box([x0 - border, y1, 0], [x1 + border, y1 + border, depth]);
    this.box([x0 - border, y0 - border, 0], [x1 + border, y0, depth]);
    this.box([x0 - border, y0, 0], [x0, y1, depth]);
    this.box([x1, y0, 0], [x1 + border, y1, depth]);
    return this;
  }

  /** Planar polygon (convex or star-shaped from its first vertex), fan-triangulated. */
  polygon(points: readonly P3[]): this {
    for (let i = 1; i < points.length - 1; i += 1) {
      this.tri(points[0], points[i], points[i + 1]);
    }
    return this;
  }

  /** The accumulated triangles as a non-indexed BufferGeometry (position, normal, color). */
  toGeometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.computeBoundingSphere();
    return geometry;
  }

  private push(p: Vector3, n: Vector3): void {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(this.r, this.g, this.b);
  }
}
