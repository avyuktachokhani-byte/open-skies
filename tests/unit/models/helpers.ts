/** Test helpers: load a GLB with @gltf-transform/core and flatten it to world-space triangles. */

import { readFile } from 'node:fs/promises';
import { NodeIO, type Node } from '@gltf-transform/core';

export interface LoadedNode {
  name: string;
  /** World translation of the node origin. */
  origin: [number, number, number];
  rotation: number[];
  scale: number[];
  /** World-space triangle vertices of this node's own mesh, xyz per corner. */
  triangles: Float32Array;
  children: string[];
}

export interface LoadedModel {
  bytes: number;
  nodes: Map<string, LoadedNode>;
  /** All triangles of the model in world space. */
  triangles: Float32Array;
  triangleCount: number;
  materials: string[];
}

export async function loadModel(path: string): Promise<LoadedModel> {
  const bytes = (await readFile(path)).byteLength;
  const document = await new NodeIO().read(path);
  const root = document.getRoot();
  const nodes = new Map<string, LoadedNode>();
  const all: number[] = [];
  const visit = (node: Node, parentOrigin: [number, number, number]): void => {
    const t = node.getTranslation();
    const origin: [number, number, number] = [parentOrigin[0] + t[0], parentOrigin[1] + t[1], parentOrigin[2] + t[2]];
    const own: number[] = [];
    const mesh = node.getMesh();
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const position = prim.getAttribute('POSITION');
        const indices = prim.getIndices();
        if (!position || !indices) throw new Error(`${node.getName()}: primitive without POSITION / indices`);
        const p = position.getArray();
        const idx = indices.getArray();
        if (!p || !idx) throw new Error(`${node.getName()}: empty accessor`);
        for (let i = 0; i < idx.length; i++) {
          const v = idx[i] * 3;
          own.push(p[v] + origin[0], p[v + 1] + origin[1], p[v + 2] + origin[2]);
        }
      }
    }
    for (const v of own) all.push(v);
    nodes.set(node.getName(), {
      name: node.getName(),
      origin,
      rotation: [...node.getRotation()],
      scale: [...node.getScale()],
      triangles: new Float32Array(own),
      children: node.listChildren().map((c) => c.getName()),
    });
    for (const c of node.listChildren()) visit(c, origin);
  };
  for (const scene of root.listScenes()) for (const n of scene.listChildren()) visit(n, [0, 0, 0]);
  return {
    bytes,
    nodes,
    triangles: new Float32Array(all),
    triangleCount: all.length / 9,
    materials: root.listMaterials().map((m) => m.getName()),
  };
}

/** Triangles of a node and all its descendants. */
export function subtree(model: LoadedModel, name: string): Float32Array {
  const out: number[] = [];
  const visit = (n: string): void => {
    const node = model.nodes.get(n);
    if (!node) throw new Error(`no node ${n}`);
    for (const v of node.triangles) out.push(v);
    node.children.forEach(visit);
  };
  visit(name);
  return new Float32Array(out);
}

export function bounds(tris: Float32Array): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (tris[i + k] < min[k]) min[k] = tris[i + k];
      if (tris[i + k] > max[k]) max[k] = tris[i + k];
    }
  }
  return { min, max };
}

/**
 * Orientation audit. For a sample of triangles, cast a ray from just above the triangle
 * along its face normal and count how many other triangles it crosses. On a correctly
 * oriented model the ray leaves through open air (an even number of crossings, usually 0);
 * an inside-out triangle shoots INTO its own body and exits once (odd). Triangles buried
 * inside another body (a wing root inside the fuselage) are legitimately odd, so the caller
 * asserts on the fraction. Returns the fraction of sampled triangles with an even count.
 */
export function outwardFraction(tris: Float32Array, samples: number): number {
  const count = tris.length / 9;
  const step = Math.max(1, Math.floor(count / samples));
  let even = 0;
  let total = 0;
  for (let t = Math.floor(step / 2); t < count; t += step) {
    const a = [tris[t * 9], tris[t * 9 + 1], tris[t * 9 + 2]];
    const b = [tris[t * 9 + 3], tris[t * 9 + 4], tris[t * 9 + 5]];
    const c = [tris[t * 9 + 6], tris[t * 9 + 7], tris[t * 9 + 8]];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) continue;
    // Tilt the ray slightly so it does not run exactly along grid-aligned edges.
    const d = [n[0] / len + 0.0137, n[1] / len + 0.0071, n[2] / len - 0.0113];
    const o = [
      (a[0] + b[0] + c[0]) / 3 + (n[0] / len) * 1e-3,
      (a[1] + b[1] + c[1]) / 3 + (n[1] / len) * 1e-3,
      (a[2] + b[2] + c[2]) / 3 + (n[2] / len) * 1e-3,
    ];
    let hits = 0;
    for (let u = 0; u < count; u++) {
      if (u === t) continue;
      const i = u * 9;
      const ax = tris[i];
      const ay = tris[i + 1];
      const az = tris[i + 2];
      const f1x = tris[i + 3] - ax;
      const f1y = tris[i + 4] - ay;
      const f1z = tris[i + 5] - az;
      const f2x = tris[i + 6] - ax;
      const f2y = tris[i + 7] - ay;
      const f2z = tris[i + 8] - az;
      const px = d[1] * f2z - d[2] * f2y;
      const py = d[2] * f2x - d[0] * f2z;
      const pz = d[0] * f2y - d[1] * f2x;
      const det = f1x * px + f1y * py + f1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const tx = o[0] - ax;
      const ty = o[1] - ay;
      const tz = o[2] - az;
      const uu = (tx * px + ty * py + tz * pz) * inv;
      if (uu < 0 || uu > 1) continue;
      const qx = ty * f1z - tz * f1y;
      const qy = tz * f1x - tx * f1z;
      const qz = tx * f1y - ty * f1x;
      const vv = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (vv < 0 || uu + vv > 1) continue;
      const dist = (f2x * qx + f2y * qy + f2z * qz) * inv;
      if (dist > 1e-6) hits++;
    }
    total++;
    if (hits % 2 === 0) even++;
  }
  return even / total;
}

export interface OrientationAudit {
  /** Edges shared by exactly two triangles that both traverse it the same way (a flipped neighbour). */
  inconsistentEdges: number;
  /** Edge-connected, watertight pieces and how many of them enclose a NEGATIVE volume (inside out). */
  closedComponents: number;
  insideOutComponents: number;
  /** Triangles that belong to a watertight piece. */
  closedTriangles: number;
  /** Open sheets (paint patches, windows): triangles facing toward the reference axis instead of away from it. */
  openTriangles: number;
  openTrianglesFacingInward: number;
}

/**
 * Winding audit on welded geometry. Triangles are linked across edges that exactly two
 * triangles share (coincident double walls, e.g. a flap face against its cut-out, have four
 * and stay separate). Linked neighbours must run the shared edge in opposite directions; a
 * watertight piece must enclose a positive volume; an open sheet (a window or paint patch
 * lying on the fuselage) must face away from the fuselage axis (the line x = 0, y = 0).
 */
export function auditOrientation(tris: Float32Array): OrientationAudit {
  const count = tris.length / 9;
  const ids = new Map<string, number>();
  const vertex: number[] = new Array<number>(count * 3);
  for (let c = 0; c < count * 3; c++) {
    const k = `${Math.round(tris[c * 3] * 1e4)},${Math.round(tris[c * 3 + 1] * 1e4)},${Math.round(tris[c * 3 + 2] * 1e4)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = ids.size;
      ids.set(k, id);
    }
    vertex[c] = id;
  }
  const edges = new Map<string, { tri: number; forward: boolean }[]>();
  for (let t = 0; t < count; t++) {
    for (let e = 0; e < 3; e++) {
      const a = vertex[t * 3 + e];
      const b = vertex[t * 3 + ((e + 1) % 3)];
      if (a === b) continue;
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let list = edges.get(key);
      if (!list) {
        list = [];
        edges.set(key, list);
      }
      list.push({ tri: t, forward: a < b });
    }
  }
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    while (parent[i] !== r) {
      const next = parent[i];
      parent[i] = r;
      i = next;
    }
    return r;
  };
  let inconsistentEdges = 0;
  const openTri = new Uint8Array(count);
  for (const list of edges.values()) {
    if (list.length === 2) {
      if (list[0].forward === list[1].forward) inconsistentEdges++;
      parent[find(list[0].tri)] = find(list[1].tri);
    } else if (list.length === 1) {
      openTri[list[0].tri] = 1;
    }
  }
  const volume = new Map<number, number>();
  const size = new Map<number, number>();
  const open = new Set<number>();
  for (let t = 0; t < count; t++) {
    const r = find(t);
    const i = t * 9;
    const v =
      (tris[i] * (tris[i + 4] * tris[i + 8] - tris[i + 5] * tris[i + 7]) -
        tris[i + 1] * (tris[i + 3] * tris[i + 8] - tris[i + 5] * tris[i + 6]) +
        tris[i + 2] * (tris[i + 3] * tris[i + 7] - tris[i + 4] * tris[i + 6])) /
      6;
    volume.set(r, (volume.get(r) ?? 0) + v);
    size.set(r, (size.get(r) ?? 0) + 1);
    if (openTri[t]) open.add(r);
  }
  let closedComponents = 0;
  let insideOutComponents = 0;
  let closedTriangles = 0;
  for (const [r, v] of volume) {
    if (open.has(r)) continue;
    closedComponents++;
    closedTriangles += size.get(r) ?? 0;
    if (v <= 0) insideOutComponents++;
  }
  let openTriangles = 0;
  let openTrianglesFacingInward = 0;
  for (let t = 0; t < count; t++) {
    if (!open.has(find(t))) continue;
    openTriangles++;
    const i = t * 9;
    const e1 = [tris[i + 3] - tris[i], tris[i + 4] - tris[i + 1], tris[i + 5] - tris[i + 2]];
    const e2 = [tris[i + 6] - tris[i], tris[i + 7] - tris[i + 1], tris[i + 8] - tris[i + 2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1];
    const ny = e1[2] * e2[0] - e1[0] * e2[2];
    const cx = (tris[i] + tris[i + 3] + tris[i + 6]) / 3;
    const cy = (tris[i + 1] + tris[i + 4] + tris[i + 7]) / 3;
    if (nx * cx + ny * cy < 0) openTrianglesFacingInward++;
  }
  return { inconsistentEdges, closedComponents, insideOutComponents, closedTriangles, openTriangles, openTrianglesFacingInward };
}

/** Exact distance from a point to the nearest triangle of a mesh. */
export function distanceToMesh(tris: Float32Array, p: readonly [number, number, number]): number {
  let best = Infinity;
  const sub = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let i = 0; i < tris.length; i += 9) {
    const a = [tris[i], tris[i + 1], tris[i + 2]];
    const b = [tris[i + 3], tris[i + 4], tris[i + 5]];
    const c = [tris[i + 6], tris[i + 7], tris[i + 8]];
    // Closest point on a triangle (Ericson, Real-Time Collision Detection, 5.1.5).
    const ab = sub(b, a);
    const ac = sub(c, a);
    const ap = sub([p[0], p[1], p[2]], a);
    const d1 = dot(ab, ap);
    const d2 = dot(ac, ap);
    let q: number[];
    if (d1 <= 0 && d2 <= 0) q = a;
    else {
      const bp = sub([p[0], p[1], p[2]], b);
      const d3 = dot(ab, bp);
      const d4 = dot(ac, bp);
      if (d3 >= 0 && d4 <= d3) q = b;
      else {
        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0 && d1 >= 0 && d3 <= 0) {
          const v = d1 / (d1 - d3);
          q = [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v];
        } else {
          const cp = sub([p[0], p[1], p[2]], c);
          const d5 = dot(ab, cp);
          const d6 = dot(ac, cp);
          if (d6 >= 0 && d5 <= d6) q = c;
          else {
            const vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) {
              const w = d2 / (d2 - d6);
              q = [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w];
            } else {
              const va = d3 * d6 - d5 * d4;
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
                q = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w];
              } else {
                const denom = 1 / (va + vb + vc);
                const v = vb * denom;
                const w = vc * denom;
                q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
              }
            }
          }
        }
      }
    }
    const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (d < best) best = d;
  }
  return best;
}
