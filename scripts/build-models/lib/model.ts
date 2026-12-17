/**
 * Model assembly + GLB writer.
 *
 * A `Model` is a tree of named nodes. Each node has a pivot (its translation; rotation and
 * scale stay identity so the rest pose is the identity pose) and any number of mesh groups.
 * Builders work in ABSOLUTE model coordinates; the writer subtracts the node's pivot, so an
 * animated node rotates about its hinge / hub without the caller doing any bookkeeping.
 *
 *   const model = new Model('tower', LANDMARK_PALETTE);
 *   model.add('root', { concrete: box([-5, 0, -5], [5, 30, 5]) }, 30);
 *   const beacon = model.node('beacon', [0, 31, 0]);           // pivot at the hinge
 *   model.add(beacon, { steel: cylinder([0, 31, 0], [0, 33, 0], 0.2) });
 *   await model.write('public/models/landmarks/tower.glb');
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Document, NodeIO, type Material, type Node as GltfNode } from '@gltf-transform/core';
import { srgbHexToLinear, type Palette } from './materials';
import { Soup, toIndexedGroup } from './soup';
import { add, sub, type V3 } from './vec';

interface MeshGroup {
  parts: [string, Soup][];
  creaseDeg: number;
}

export class ModelNode {
  readonly children: ModelNode[] = [];
  readonly groups: MeshGroup[] = [];
  constructor(
    readonly name: string,
    /** Absolute position of the node's origin (hinge / hub) in model coordinates. */
    readonly pivot: V3,
    readonly parent: ModelNode | null,
  ) {}
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  bytes: number;
  min: V3;
  max: V3;
  /** Largest distance of any vertex from the model origin. */
  boundingRadius: number;
}

/** Parts of one smooth surface, keyed by material name. */
export type Parts = Record<string, Soup> | Map<string, Soup>;

export class Model {
  readonly root: ModelNode;
  private readonly byName = new Map<string, ModelNode>();
  /** Nodes left out of the bounds and bounding radius (an afterburner plume is not airframe). */
  private readonly unbounded = new Set<string>();

  constructor(
    readonly name: string,
    readonly palette: Palette,
    /** Free-text `asset.copyright` written into the file. */
    readonly copyright = 'Open Skies project - procedurally generated original model',
  ) {
    this.root = new ModelNode(name, [0, 0, 0], null);
    this.byName.set('root', this.root);
    this.byName.set(name, this.root);
  }

  /** Leave a node's geometry out of the bounds and bounding radius. */
  excludeFromBounds(name: string): void {
    this.get(name);
    this.unbounded.add(name);
  }

  /** Create a named child node whose origin is at `pivot` (absolute model coordinates). */
  node(name: string, pivot: V3, parent: ModelNode | string = this.root): ModelNode {
    if (this.byName.has(name)) throw new Error(`duplicate node ${name}`);
    const p = typeof parent === 'string' ? this.get(parent) : parent;
    const n = new ModelNode(name, pivot, p);
    p.children.push(n);
    this.byName.set(name, n);
    return n;
  }

  get(name: string): ModelNode {
    const n = this.byName.get(name);
    if (!n) throw new Error(`unknown node ${name}`);
    return n;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  /**
   * Attach geometry to a node. All soups passed in ONE call are welded and smoothed together
   * (normals are shared across material boundaries); edges sharper than `creaseDeg` stay hard.
   * Material names must exist in the palette.
   */
  add(node: ModelNode | string, parts: Parts, creaseDeg = 40): this {
    const n = typeof node === 'string' ? this.get(node) : node;
    const entries: [string, Soup][] = parts instanceof Map ? [...parts.entries()] : Object.entries(parts);
    const kept = entries.filter(([, s]) => s.triangleCount > 0);
    for (const [material] of kept) {
      if (!(material in this.palette)) throw new Error(`unknown material ${material}`);
    }
    if (kept.length > 0) n.groups.push({ parts: kept, creaseDeg });
    return this;
  }

  /** All triangles in absolute coordinates (for checks and statistics), optionally one node's subtree. */
  soup(from: ModelNode = this.root): Soup {
    const out = new Soup();
    const visit = (n: ModelNode): void => {
      for (const g of n.groups) for (const [, s] of g.parts) out.append(s);
      n.children.forEach(visit);
    };
    visit(from);
    return out;
  }

  /** Build the glTF document. */
  toDocument(): { document: Document; triangles: number; vertices: number; min: V3; max: V3; radius: number } {
    const document = new Document();
    const asset = document.getRoot().getAsset();
    asset.generator = 'Open Skies scripts/build-models';
    asset.copyright = this.copyright;
    const buffer = document.createBuffer();
    const materials = new Map<string, Material>();
    const materialFor = (name: string): Material => {
      let m = materials.get(name);
      if (!m) {
        const def = this.palette[name];
        const [r, g, b] = srgbHexToLinear(def.color);
        m = document
          .createMaterial(name)
          .setBaseColorFactor([r, g, b, def.opacity ?? 1])
          .setMetallicFactor(def.metallic)
          .setRoughnessFactor(def.roughness)
          .setDoubleSided(def.doubleSided ?? false);
        if (def.opacity !== undefined && def.opacity < 1) m.setAlphaMode('BLEND');
        if (def.emissive) m.setEmissiveFactor(srgbHexToLinear(def.emissive));
        materials.set(name, m);
      }
      return m;
    };

    let triangles = 0;
    let vertices = 0;
    let radius = 0;
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];

    const build = (n: ModelNode): GltfNode => {
      const parentPivot: V3 = n.parent ? n.parent.pivot : [0, 0, 0];
      const node = document.createNode(n.name).setTranslation(sub(n.pivot, parentPivot));
      if (n.groups.length > 0) {
        const mesh = document.createMesh(n.name);
        // One primitive per material: merge the indexed pieces of every group.
        const merged = new Map<string, { positions: number[]; normals: number[]; indices: number[] }>();
        for (const g of n.groups) {
          const indexed = toIndexedGroup(
            g.parts.map(([, s]) => s),
            g.creaseDeg,
            n.pivot,
          );
          indexed.forEach((im, i) => {
            const key = g.parts[i][0];
            let m = merged.get(key);
            if (!m) {
              m = { positions: [], normals: [], indices: [] };
              merged.set(key, m);
            }
            const base = m.positions.length / 3;
            for (const v of im.positions) m.positions.push(v);
            for (const v of im.normals) m.normals.push(v);
            for (const v of im.indices) m.indices.push(base + v);
          });
        }
        for (const [key, m] of merged) {
          const count = m.positions.length / 3;
          for (let i = 0; i < (this.unbounded.has(n.name) ? 0 : count); i++) {
            const p = add([m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]], n.pivot);
            for (let k = 0; k < 3; k++) {
              if (p[k] < min[k]) min[k] = p[k];
              if (p[k] > max[k]) max[k] = p[k];
            }
            radius = Math.max(radius, Math.hypot(p[0], p[1], p[2]));
          }
          triangles += m.indices.length / 3;
          vertices += count;
          const position = document
            .createAccessor()
            .setType('VEC3')
            .setArray(new Float32Array(m.positions))
            .setBuffer(buffer);
          const normal = document.createAccessor().setType('VEC3').setArray(new Float32Array(m.normals)).setBuffer(buffer);
          const indexArray = count > 65535 ? new Uint32Array(m.indices) : new Uint16Array(m.indices);
          const index = document.createAccessor().setType('SCALAR').setArray(indexArray).setBuffer(buffer);
          mesh.addPrimitive(
            document
              .createPrimitive()
              .setAttribute('POSITION', position)
              .setAttribute('NORMAL', normal)
              .setIndices(index)
              .setMaterial(materialFor(key)),
          );
        }
        node.setMesh(mesh);
      }
      for (const c of n.children) node.addChild(build(c));
      return node;
    };

    const scene = document.createScene(this.name);
    scene.addChild(build(this.root));
    document.getRoot().setDefaultScene(scene);
    return { document, triangles, vertices, min, max, radius };
  }

  /** Serialise to a GLB byte array. */
  async toGlb(): Promise<{ glb: Uint8Array; stats: ModelStats }> {
    const { document, triangles, vertices, min, max, radius } = this.toDocument();
    const glb = await new NodeIO().writeBinary(document);
    return { glb, stats: { triangles, vertices, bytes: glb.byteLength, min, max, boundingRadius: radius } };
  }

  /** Write the GLB to `path` (directories are created) and return its statistics. */
  async write(path: string): Promise<ModelStats> {
    const { glb, stats } = await this.toGlb();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, glb);
    return stats;
  }
}
