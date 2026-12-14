import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { LANDMARK_PALETTE } from '../../../scripts/build-models/lib/materials';
import { Model } from '../../../scripts/build-models/lib/model';
import { box, cone, cylinder, ellipsoid, extrude, loft, polygon, revolve } from '../../../scripts/build-models/lib/primitives';
import { Soup, toIndexed } from '../../../scripts/build-models/lib/soup';
import { pchip } from '../../../scripts/build-models/lib/curve';
import { fromBody, type V3 } from '../../../scripts/build-models/lib/vec';

describe('model generator library', () => {
  it('builds outward-facing solids with the right volume', () => {
    expect(box([0, 0, 0], [2, 3, 4]).signedVolume()).toBeCloseTo(24, 6);
    expect(cylinder([0, 0, 0], [0, 5, 0], 1, { segments: 64 }).signedVolume()).toBeCloseTo(Math.PI * 5, 1);
    expect(cylinder([1, 1, 1], [4, 5, -2], 0.5, { segments: 64 }).signedVolume()).toBeGreaterThan(0);
    expect(cone([0, 0, 0], [0, 3, 0], 1, { segments: 64 }).signedVolume()).toBeCloseTo(Math.PI, 1);
    expect(ellipsoid([0, 0, 0], [1, 2, 3], 48, 24).signedVolume()).toBeCloseTo((4 / 3) * Math.PI * 6, 0);
    // Closed profile travelling along +axis: an outward skin.
    const spindle = revolve([[0, 0], [1, 1], [2, 0]], [0, 0, 0], [0, 0, 1], 48);
    expect(spindle.signedVolume()).toBeCloseTo((2 * Math.PI) / 3, 1);
  });

  it('extrudes polygons in either winding, with holes and taper', () => {
    const square: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    expect(extrude(square, 0, 10).signedVolume()).toBeCloseTo(160, 6);
    expect(extrude([...square].reverse(), 0, 10).signedVolume()).toBeCloseTo(160, 6);
    const hole: [number, number][] = [[1, 1], [3, 1], [3, 3], [1, 3]];
    expect(extrude(square, 0, 10, [hole]).signedVolume()).toBeCloseTo(120, 6);
    expect(extrude(square, 0, 9, [], 0).signedVolume()).toBeCloseTo(48, 6); // pyramid: base * h / 3
    // Top faces point up, walls point away from the centre.
    const prism = extrude(square, 0, 10);
    const d = prism.data;
    for (let i = 0; i < d.length; i += 9) {
      const a: V3 = [d[i], d[i + 1], d[i + 2]];
      const b: V3 = [d[i + 3], d[i + 4], d[i + 5]];
      const c: V3 = [d[i + 6], d[i + 7], d[i + 8]];
      const n: V3 = [
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ];
      const centroid: V3 = [(a[0] + b[0] + c[0]) / 3 - 2, (a[1] + b[1] + c[1]) / 3 - 5, (a[2] + b[2] + c[2]) / 3 - 2];
      expect(n[0] * centroid[0] + n[1] * centroid[1] + n[2] * centroid[2]).toBeGreaterThan(0);
    }
  });

  it('lofts rings and orients flat polygons', () => {
    const ring = (y: number, r: number): V3[] => [[r, y, r], [-r, y, r], [-r, y, -r], [r, y, -r]];
    expect(loft([ring(0, 1), ring(2, 1), ring(4, 0.5)], { capStart: true, capEnd: true }).signedVolume()).toBeGreaterThan(8);
    const p = polygon([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, -1, 0]);
    expect(p.triangleCount).toBe(2);
    const d = p.data;
    const ny = (d[5] - d[2]) * (d[6] - d[0]) - (d[3] - d[0]) * (d[8] - d[2]);
    expect(ny).toBeLessThan(0);
  });

  it('mirrors, welds and creases', () => {
    const b = box([1, 0, 0], [2, 1, 1]);
    const m = b.mirrored();
    expect(m.signedVolume()).toBeCloseTo(1, 6);
    expect(m.bounds()?.min[0]).toBeCloseTo(-2, 6);
    // A cube has 8 positions but 24 vertices once its 90-degree edges are creased.
    expect(toIndexed(b, 40).positions.length / 3).toBe(24);
    // With a crease angle above 90 degrees the corners are shared.
    expect(toIndexed(b, 100).positions.length / 3).toBe(8);
    const smooth = toIndexed(ellipsoid([0, 0, 0], [1, 1, 1], 16, 8), 60);
    for (let i = 0; i < smooth.positions.length; i += 3) {
      const dot = smooth.positions[i] * smooth.normals[i] + smooth.positions[i + 1] * smooth.normals[i + 1] + smooth.positions[i + 2] * smooth.normals[i + 2];
      expect(dot).toBeGreaterThan(0.9);
    }
    expect(new Soup().tri([0, 0, 0], [1, 0, 0], [2, 0, 0]).triangleCount).toBe(0);
  });

  it('interpolates monotonically and converts frames', () => {
    const f = pchip([0, 1, 2, 3], [0, 1, 1, 2]);
    expect(f(1)).toBeCloseTo(1, 9);
    expect(f(1.5)).toBeCloseTo(1, 9);
    for (let x = 0; x < 3; x += 0.05) expect(f(x + 0.05)).toBeGreaterThanOrEqual(f(x) - 1e-12);
    // Body (x fwd, y right, z down) -> model (+X left, +Y up, +Z nose).
    expect(fromBody([1, 2, 3])).toEqual([-2, -3, 1]);
  });

  it('writes a GLB with named nodes at their pivots', async () => {
    const model = new Model('demo', LANDMARK_PALETTE);
    model.add('root', { concrete: box([-1, 0, -1], [1, 4, 1]), steel: cylinder([0, 4, 0], [0, 5, 0], 0.2) });
    const arm = model.node('arm', [0, 5, 0]);
    model.add(arm, { internationalOrange: box([0, 4.9, -0.1], [3, 5.1, 0.1]) });
    expect(() => model.add('root', { noSuchMaterial: box([0, 0, 0], [1, 1, 1]) })).toThrow();
    const { glb, stats } = await model.toGlb();
    expect(stats.triangles).toBe(12 + 12 + 16 * 4);
    expect(stats.max[0]).toBeCloseTo(3, 5);
    expect(stats.boundingRadius).toBeCloseTo(Math.hypot(3, 5.1, 0.1), 4);
    const doc = await new NodeIO().readBinary(glb);
    const nodes = doc.getRoot().listNodes();
    expect(nodes.map((n) => n.getName()).sort()).toEqual(['arm', 'demo']);
    const armNode = nodes.find((n) => n.getName() === 'arm');
    expect(armNode?.getTranslation()).toEqual([0, 5, 0]);
    // Geometry is stored relative to the pivot.
    const pos = armNode?.getMesh()?.listPrimitives()[0].getAttribute('POSITION')?.getArray();
    expect(pos && Math.max(...pos)).toBeCloseTo(3, 5);
    expect(pos && Math.min(...pos)).toBeCloseTo(-0.1, 5);
    expect(doc.getRoot().listMaterials().map((m) => m.getName()).sort()).toEqual(['concrete', 'internationalOrange', 'steel']);
  });
});
