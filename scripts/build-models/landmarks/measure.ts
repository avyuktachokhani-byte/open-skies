/**
 * Measurements of a landmark GLB: triangle and node counts, model-frame bounds of the whole
 * model and of every node's subtree, and the published-dimension checks of a definition.
 * Used by the CLI (index.ts) right after building and by the unit tests on the files in
 * public/models/landmarks, so both judge the same bytes the game loads.
 */
import { NodeIO, type Document, type Node as GltfNode } from '@gltf-transform/core';
import type { Axis, DimensionMeasure, PublishedDimension } from './types';

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export interface GlbSummary {
  triangles: number;
  /** Number of nodes in the default scene. */
  nodes: number;
  /** Names of the scene root's children (the top-level parts), in file order. */
  topLevel: string[];
  /** Bounds of the whole model. */
  bounds: Bounds;
  /** Bounds of every named node's subtree (the node's mesh and all its descendants'). */
  nodeBounds: Map<string, Bounds>;
  /** Largest distance of any vertex from the origin. */
  boundingRadius: number;
  /** Names of the materials. */
  materials: string[];
}

const AXIS_INDEX: Record<Axis, number> = { x: 0, y: 1, z: 2 };

function emptyBounds(): Bounds {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function grow(target: Bounds, other: Bounds): void {
  for (let k = 0; k < 3; k++) {
    target.min[k] = Math.min(target.min[k], other.min[k]);
    target.max[k] = Math.max(target.max[k], other.max[k]);
  }
}

export async function readGlb(bytes: Uint8Array): Promise<Document> {
  return new NodeIO().readBinary(bytes);
}

/** Measure a GLB document in the model frame (node world matrices applied to every vertex). */
export function summarise(document: Document): GlbSummary {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');
  const nodeBounds = new Map<string, Bounds>();
  let triangles = 0;
  let nodes = 0;
  let boundingRadius = 0;

  const visit = (node: GltfNode): Bounds => {
    nodes++;
    const b = emptyBounds();
    const mesh = node.getMesh();
    if (mesh) {
      const m = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const position = prim.getAttribute('POSITION');
        if (!position) continue;
        const indices = prim.getIndices();
        triangles += (indices ? indices.getCount() : position.getCount()) / 3;
        const p: number[] = [0, 0, 0];
        for (let i = 0; i < position.getCount(); i++) {
          position.getElement(i, p);
          const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
          const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
          const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
          b.min[0] = Math.min(b.min[0], x);
          b.min[1] = Math.min(b.min[1], y);
          b.min[2] = Math.min(b.min[2], z);
          b.max[0] = Math.max(b.max[0], x);
          b.max[1] = Math.max(b.max[1], y);
          b.max[2] = Math.max(b.max[2], z);
          boundingRadius = Math.max(boundingRadius, Math.hypot(x, y, z));
        }
      }
    }
    for (const child of node.listChildren()) grow(b, visit(child));
    const name = node.getName();
    if (name) nodeBounds.set(name, b);
    return b;
  };

  const bounds = emptyBounds();
  const topLevel: string[] = [];
  for (const child of scene.listChildren()) {
    grow(bounds, visit(child));
    // The writer puts one root node (named after the model) under the scene; its children
    // are the top-level parts.
    for (const part of child.listChildren()) topLevel.push(part.getName());
  }
  return {
    triangles,
    nodes,
    topLevel,
    bounds,
    nodeBounds,
    boundingRadius,
    materials: root.listMaterials().map((m) => m.getName()),
  };
}

function boundsOf(summary: GlbSummary, node: string | undefined): Bounds {
  if (node === undefined) return summary.bounds;
  const b = summary.nodeBounds.get(node);
  if (!b) throw new Error(`no node named ${node} in the model`);
  return b;
}

/** The model's value of a dimension measure, metres. */
export function measureDimension(summary: GlbSummary, measure: DimensionMeasure): number {
  switch (measure.kind) {
    case 'extent': {
      const b = boundsOf(summary, measure.node);
      const k = AXIS_INDEX[measure.axis];
      return b.max[k] - b.min[k];
    }
    case 'max':
      return boundsOf(summary, measure.node).max[AXIS_INDEX[measure.axis]];
    case 'min':
      return boundsOf(summary, measure.node).min[AXIS_INDEX[measure.axis]];
    case 'distance': {
      const centre = (b: Bounds) => b.min.map((v, k) => (v + b.max[k]) / 2);
      const a = centre(boundsOf(summary, measure.nodes[0]));
      const b = centre(boundsOf(summary, measure.nodes[1]));
      if (measure.axis !== undefined) {
        const k = AXIS_INDEX[measure.axis];
        return Math.abs(a[k] - b[k]);
      }
      return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }
  }
}

export interface DimensionCheck {
  what: string;
  expected: number;
  actual: number;
  toleranceM: number;
  ok: boolean;
}

export function checkDimensions(dimensions: readonly PublishedDimension[], summary: GlbSummary): DimensionCheck[] {
  return dimensions.map((d) => {
    const actual = measureDimension(summary, d.measure);
    return {
      what: d.what,
      expected: d.valueM,
      actual,
      toleranceM: d.toleranceM,
      ok: Math.abs(actual - d.valueM) <= d.toleranceM,
    };
  });
}
