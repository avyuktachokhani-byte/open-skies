/**
 * Triangle soup + welding / normal generation.
 *
 * Builders emit plain triangles (counter-clockwise seen from OUTSIDE). `toIndexed` then welds
 * coincident corners and computes smooth vertex normals, splitting a vertex wherever the
 * adjacent faces meet at more than the crease angle (wing trailing edges, end caps, wheel rims).
 */

import { add, cross, dot, length, normalize, scale, sub, type V3 } from './vec';

export interface IndexedMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export class Soup {
  /** Flat xyz triples, three vertices per triangle. */
  readonly data: number[] = [];

  get triangleCount(): number {
    return this.data.length / 9;
  }

  /** Add one triangle (dropped when degenerate). */
  tri(a: V3, b: V3, c: V3): this {
    const n = cross(sub(b, a), sub(c, a));
    if (length(n) < 1e-10) return this;
    this.data.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    return this;
  }

  /** Quad a-b-c-d, counter-clockwise seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3): this {
    return this.tri(a, b, c).tri(a, c, d);
  }

  /**
   * Surface through a grid of points. Rows advance along i, columns along j; the outside is
   * the side from which (row i -> i+1) x (column j -> j+1) points toward the viewer.
   */
  grid(points: readonly (readonly V3[])[], closeColumns = false): this {
    for (let i = 0; i + 1 < points.length; i++) {
      const r0 = points[i];
      const r1 = points[i + 1];
      const cols = r0.length;
      const last = closeColumns ? cols : cols - 1;
      for (let j = 0; j < last; j++) {
        const k = (j + 1) % cols;
        this.quad(r0[j], r1[j], r1[k], r0[k]);
      }
    }
    return this;
  }

  /** Triangle fan around `centre`; the outside sees `ring` going counter-clockwise. */
  fan(centre: V3, ring: readonly V3[], closed = true): this {
    const last = closed ? ring.length : ring.length - 1;
    for (let j = 0; j < last; j++) this.tri(centre, ring[j], ring[(j + 1) % ring.length]);
    return this;
  }

  append(other: Soup): this {
    for (const v of other.data) this.data.push(v);
    return this;
  }

  /** Apply a point transform in place. */
  map(fn: (p: V3) => V3): this {
    const d = this.data;
    for (let i = 0; i < d.length; i += 3) {
      const p = fn([d[i], d[i + 1], d[i + 2]]);
      d[i] = p[0];
      d[i + 1] = p[1];
      d[i + 2] = p[2];
    }
    return this;
  }

  /** Reverse the winding of every triangle. */
  flip(): this {
    const d = this.data;
    for (let i = 0; i < d.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        const t = d[i + 3 + k];
        d[i + 3 + k] = d[i + 6 + k];
        d[i + 6 + k] = t;
      }
    }
    return this;
  }

  clone(): Soup {
    const s = new Soup();
    for (const v of this.data) s.data.push(v);
    return s;
  }

  /** Copy mirrored across the aircraft's plane of symmetry (x -> -x), winding corrected. */
  mirrored(): Soup {
    return this.clone()
      .map((p) => [-p[0], p[1], p[2]])
      .flip();
  }

  centroid(): V3 {
    let c: V3 = [0, 0, 0];
    const d = this.data;
    for (let i = 0; i < d.length; i += 3) c = add(c, [d[i], d[i + 1], d[i + 2]]);
    return scale(c, d.length > 0 ? 3 / d.length : 0);
  }

  /** Signed volume enclosed (positive when triangles face outward). */
  signedVolume(): number {
    const o = this.centroid();
    const d = this.data;
    let v = 0;
    for (let i = 0; i < d.length; i += 9) {
      const a = sub([d[i], d[i + 1], d[i + 2]], o);
      const b = sub([d[i + 3], d[i + 4], d[i + 5]], o);
      const c = sub([d[i + 6], d[i + 7], d[i + 8]], o);
      v += dot(a, cross(b, c)) / 6;
    }
    return v;
  }

  /** For a closed body: make every triangle face outward. */
  orientOutward(): this {
    if (this.signedVolume() < 0) this.flip();
    return this;
  }

  /** For an open patch: make the triangles face along `direction` on average. */
  orientToward(direction: V3): this {
    const d = this.data;
    let sum: V3 = [0, 0, 0];
    for (let i = 0; i < d.length; i += 9) {
      const a: V3 = [d[i], d[i + 1], d[i + 2]];
      const b: V3 = [d[i + 3], d[i + 4], d[i + 5]];
      const c: V3 = [d[i + 6], d[i + 7], d[i + 8]];
      sum = add(sum, cross(sub(b, a), sub(c, a)));
    }
    if (dot(sum, direction) < 0) this.flip();
    return this;
  }
}

function key(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
}

/**
 * Weld the soup into an indexed mesh with smooth normals. Faces meeting at a welded position
 * share a normal only when their face normals differ by less than `creaseDeg`.
 */
export function toIndexed(soup: Soup, creaseDeg: number, origin: V3 = [0, 0, 0]): IndexedMesh {
  const d = soup.data;
  const triCount = d.length / 9;
  const faceNormal: V3[] = [];
  const cornerWeight: number[] = [];
  const positionId: number[] = [];
  const idOf = new Map<string, number>();
  const facesAt: number[][] = [];

  for (let t = 0; t < triCount; t++) {
    const p: V3[] = [];
    for (let c = 0; c < 3; c++) p.push([d[t * 9 + c * 3], d[t * 9 + c * 3 + 1], d[t * 9 + c * 3 + 2]]);
    faceNormal.push(normalize(cross(sub(p[1], p[0]), sub(p[2], p[0]))));
    for (let c = 0; c < 3; c++) {
      const e1 = normalize(sub(p[(c + 1) % 3], p[c]));
      const e2 = normalize(sub(p[(c + 2) % 3], p[c]));
      cornerWeight.push(Math.acos(Math.min(1, Math.max(-1, dot(e1, e2)))));
      const k = key(p[c][0], p[c][1], p[c][2]);
      let id = idOf.get(k);
      if (id === undefined) {
        id = facesAt.length;
        idOf.set(k, id);
        facesAt.push([]);
      }
      positionId.push(id);
      facesAt[id].push(t * 3 + c);
    }
  }

  const cosCrease = Math.cos((creaseDeg * Math.PI) / 180);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices = new Uint32Array(triCount * 3);
  const vertexOf = new Map<string, number>();

  for (let corner = 0; corner < triCount * 3; corner++) {
    const t = Math.floor(corner / 3);
    const fn = faceNormal[t];
    let n: V3 = [0, 0, 0];
    for (const other of facesAt[positionId[corner]]) {
      const on = faceNormal[Math.floor(other / 3)];
      if (dot(on, fn) >= cosCrease) n = add(n, scale(on, cornerWeight[other]));
    }
    n = normalize(n);
    if (length(n) === 0) n = fn;
    const vk = `${positionId[corner]}|${Math.round(n[0] * 50)},${Math.round(n[1] * 50)},${Math.round(n[2] * 50)}`;
    let v = vertexOf.get(vk);
    if (v === undefined) {
      v = positions.length / 3;
      vertexOf.set(vk, v);
      positions.push(d[corner * 3] - origin[0], d[corner * 3 + 1] - origin[1], d[corner * 3 + 2] - origin[2]);
      normals.push(n[0], n[1], n[2]);
    }
    indices[corner] = v;
  }

  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices };
}
