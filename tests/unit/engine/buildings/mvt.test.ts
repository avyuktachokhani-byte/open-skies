import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HEIGHT_M,
  MAX_HEIGHT_M,
  clipRingToSquare,
  decodeBuildingTile,
  featureHeights,
  ringArea,
} from '@/engine/world/buildings/mvt';
import { fixtureBytes, rect, ring } from './helpers';

describe('decodeBuildingTile on a real OpenFreeMap tile (Mont-Saint-Michel, 14/8123/5651)', () => {
  const decoded = decodeBuildingTile(fixtureBytes());

  it('reads the building layer and skips the outlines marked hide_3d', () => {
    expect(decoded.extent).toBe(4096);
    expect(decoded.featureCount).toBe(26);
    expect(decoded.hiddenCount).toBe(2);
    // Merged multipolygon features: every polygon is a building of its own.
    expect(decoded.polygons).toHaveLength(138);
    expect(new Set(decoded.polygons.map((p) => p.featureId)).size).toBe(24);
  });

  it('keeps holes with their outline', () => {
    const withHoles = decoded.polygons.filter((p) => p.rings.length > 1);
    expect(withHoles).toHaveLength(3);
    for (const polygon of withHoles) {
      const outline = Math.abs(ringArea(polygon.rings[0]));
      for (const hole of polygon.rings.slice(1)) {
        expect(Math.abs(ringArea(hole))).toBeLessThan(outline);
        // Opposite winding to the outline.
        expect(Math.sign(ringArea(hole))).toBe(-Math.sign(ringArea(polygon.rings[0])));
      }
    }
  });

  it('reads heights, raised building:parts and colours', () => {
    const heights = decoded.polygons.map((p) => p.heightM);
    expect(Math.max(...heights)).toBe(79);
    // Most of the village has no height in OSM: the schema default.
    expect(heights.filter((h) => h === DEFAULT_HEIGHT_M).length).toBe(106);
    const raised = decoded.polygons.filter((p) => p.minHeightM > 0);
    expect(raised).toHaveLength(12);
    for (const part of raised) {
      expect(part.minHeightM).toBeLessThan(part.heightM);
    }
    expect(new Set(decoded.polygons.map((p) => p.colour))).toEqual(new Set([null, '#b4a995', 'tan']));
  });

  it('gives rings without a closing point, inside the tile square', () => {
    for (const polygon of decoded.polygons) {
      for (const r of polygon.rings) {
        expect(r.length % 2).toBe(0);
        expect(r.length).toBeGreaterThanOrEqual(6);
        const n = r.length / 2;
        expect(r[0] === r[(n - 1) * 2] && r[1] === r[(n - 1) * 2 + 1]).toBe(false);
        for (const value of r) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(4096);
        }
      }
    }
  });

  it('gives nothing for an empty tile', () => {
    expect(decodeBuildingTile(new Uint8Array(0))).toEqual({ extent: 4096, polygons: [], featureCount: 0, hiddenCount: 0 });
  });
});

describe('featureHeights', () => {
  it('uses render_height and render_min_height', () => {
    expect(featureHeights({ render_height: 30, render_min_height: 12 })).toEqual({ height: 30, minHeight: 12 });
  });

  it('falls back to the default height when the height is missing or unusable', () => {
    expect(featureHeights({})).toEqual({ height: DEFAULT_HEIGHT_M, minHeight: 0 });
    expect(featureHeights({ render_height: 'tall' })).toEqual({ height: DEFAULT_HEIGHT_M, minHeight: 0 });
    expect(featureHeights({ render_height: -3 })).toEqual({ height: DEFAULT_HEIGHT_M, minHeight: 0 });
  });

  it('caps absurd heights and drops parts without volume', () => {
    expect(featureHeights({ render_height: 5000 })?.height).toBe(MAX_HEIGHT_M);
    expect(featureHeights({ render_height: 10, render_min_height: 10 })).toBeNull();
    expect(featureHeights({ render_height: 10, render_min_height: 20 })).toBeNull();
  });
});

describe('clipRingToSquare', () => {
  it('returns a ring that lies inside unchanged', () => {
    const inside = rect(10, 10, 20, 20);
    expect(clipRingToSquare(inside, 0, 4096)).toBe(inside);
  });

  it('cuts a ring that crosses the tile edge exactly at the edge', () => {
    const clipped = clipRingToSquare(rect(-100, 100, 200, 300), 0, 4096);
    expect(clipped).not.toBeNull();
    const points = clipped ?? new Float64Array();
    for (let i = 0; i < points.length; i += 2) {
      expect(points[i]).toBeGreaterThanOrEqual(0);
    }
    expect(Math.abs(ringArea(points))).toBeCloseTo(200 * 200, 6);
    // Winding is kept.
    expect(Math.sign(ringArea(points))).toBe(Math.sign(ringArea(rect(-100, 100, 200, 300))));
  });

  it('clips a corner-crossing triangle and drops rings outside', () => {
    const triangle = ring([-50, -50], [100, -50], [-50, 100]);
    const clipped = clipRingToSquare(triangle, 0, 4096);
    // What is left is the triangle (0,0) (50,0) (0,50).
    expect(Math.abs(ringArea(clipped ?? new Float64Array()))).toBeCloseTo(1250, 6);
    expect(clipRingToSquare(rect(5000, 5000, 5100, 5100), 0, 4096)).toBeNull();
  });
});
