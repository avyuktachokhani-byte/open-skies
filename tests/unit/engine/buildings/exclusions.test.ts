import { describe, expect, it, vi } from 'vitest';
import {
  ExclusionRegistry,
  excluded,
  validateZones,
  zoneContains,
  zoneTouches,
  type ExclusionZone,
} from '@/engine/world/buildings/exclusions';

const DEG = Math.PI / 180;
/** Metres per radian of latitude (the zones use a mean Earth radius). */
const M_PER_RAD = 6_371_000;

const eiffel = { latRad: 48.8584 * DEG, lonRad: 2.2945 * DEG };

describe('zoneContains', () => {
  const circle: ExclusionZone = { kind: 'circle', ...eiffel, radiusM: 100 };

  it('contains points within the radius of a circle and not beyond it', () => {
    expect(zoneContains(circle, eiffel.latRad + 90 / M_PER_RAD, eiffel.lonRad)).toBe(true);
    expect(zoneContains(circle, eiffel.latRad + 110 / M_PER_RAD, eiffel.lonRad)).toBe(false);
    const east = 90 / (M_PER_RAD * Math.cos(eiffel.latRad));
    expect(zoneContains(circle, eiffel.latRad, eiffel.lonRad + east)).toBe(true);
    expect(zoneContains(circle, eiffel.latRad, eiffel.lonRad + east * 1.3)).toBe(false);
  });

  it('contains points inside a polygon of either winding', () => {
    const square = [
      { latRad: 0.1, lonRad: 0.2 },
      { latRad: 0.1, lonRad: 0.201 },
      { latRad: 0.101, lonRad: 0.201 },
      { latRad: 0.101, lonRad: 0.2 },
    ];
    for (const vertices of [square, [...square].reverse()]) {
      const zone: ExclusionZone = { kind: 'polygon', vertices };
      expect(zoneContains(zone, 0.1005, 0.2005)).toBe(true);
      expect(zoneContains(zone, 0.1015, 0.2005)).toBe(false);
      expect(zoneContains(zone, 0.1005, 0.2015)).toBe(false);
    }
  });

  it('handles a polygon across the antimeridian', () => {
    const zone: ExclusionZone = {
      kind: 'polygon',
      vertices: [
        { latRad: -0.3, lonRad: Math.PI - 0.001 },
        { latRad: -0.3, lonRad: -Math.PI + 0.001 },
        { latRad: -0.299, lonRad: -Math.PI + 0.001 },
        { latRad: -0.299, lonRad: Math.PI - 0.001 },
      ],
    };
    expect(zoneContains(zone, -0.2995, Math.PI)).toBe(true);
    expect(zoneContains(zone, -0.2995, -Math.PI + 0.0005)).toBe(true);
    expect(zoneContains(zone, -0.2995, 0)).toBe(false);
  });

  it('excludes a point when any zone contains it', () => {
    const far: ExclusionZone = { kind: 'circle', latRad: 0, lonRad: 0, radiusM: 10 };
    expect(excluded([far, circle], eiffel.latRad, eiffel.lonRad)).toBe(true);
    expect(excluded([far], eiffel.latRad, eiffel.lonRad)).toBe(false);
    expect(excluded([], eiffel.latRad, eiffel.lonRad)).toBe(false);
  });
});

describe('zoneTouches', () => {
  it('compares the zone bounds with a rectangle', () => {
    const zone: ExclusionZone = { kind: 'circle', latRad: 0.5, lonRad: 0.5, radiusM: 100 };
    const step = 100 / M_PER_RAD;
    expect(zoneTouches(zone, { west: 0.5, east: 0.6, south: 0.5, north: 0.6 })).toBe(true);
    expect(zoneTouches(zone, { west: 0.5 + 3 * step, east: 0.6, south: 0.4, north: 0.6 })).toBe(false);
    expect(zoneTouches(zone, { west: 0.4, east: 0.6, south: 0.5 + 2 * step, north: 0.6 })).toBe(false);
  });
});

describe('validateZones', () => {
  it('rejects zones that cannot be meant', () => {
    expect(() => validateZones([{ kind: 'circle', latRad: Number.NaN, lonRad: 0, radiusM: 5 }])).toThrow();
    expect(() => validateZones([{ kind: 'circle', latRad: 0, lonRad: 0, radiusM: -1 }])).toThrow();
    expect(() => validateZones([{ kind: 'polygon', vertices: [{ latRad: 0, lonRad: 0 }, { latRad: 0, lonRad: 1 }] }])).toThrow();
    expect(() => validateZones([{ kind: 'circle', latRad: 0, lonRad: 0, radiusM: 0 }])).not.toThrow();
  });
});

describe('ExclusionRegistry', () => {
  const a: ExclusionZone = { kind: 'circle', latRad: 0.1, lonRad: 0.1, radiusM: 50 };
  const b: ExclusionZone = { kind: 'circle', latRad: 0.2, lonRad: 0.2, radiusM: 50 };

  it('combines the zones of several owners and tells listeners about every change', () => {
    const registry = new ExclusionRegistry();
    const listener = vi.fn();
    const unsubscribe = registry.subscribe(listener);
    const removeLandmarks = registry.set('landmarks', [a]);
    registry.set('airports', [b]);
    expect(registry.zones).toEqual([a, b]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith([a, b], [a]);
    removeLandmarks();
    expect(registry.zones).toEqual([b]);
    unsubscribe();
    registry.set('airports', []);
    expect(registry.zones).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('keeps its own copy of the zones', () => {
    const registry = new ExclusionRegistry();
    const zone = { kind: 'circle' as const, latRad: 0.1, lonRad: 0.1, radiusM: 50 };
    registry.set('landmarks', [zone]);
    zone.radiusM = 5_000;
    expect(registry.zones[0]).toEqual(a);
  });

  it('does not let an old remover delete zones that replaced them', () => {
    const registry = new ExclusionRegistry();
    const removeOld = registry.set('landmarks', [a]);
    registry.set('landmarks', [b]);
    removeOld();
    expect(registry.zones).toEqual([b]);
  });

  it('rejects invalid zones without changing anything', () => {
    const registry = new ExclusionRegistry();
    registry.set('landmarks', [a]);
    expect(() => registry.set('landmarks', [{ kind: 'circle', latRad: 0, lonRad: 0, radiusM: Number.POSITIVE_INFINITY }])).toThrow();
    expect(registry.zones).toEqual([a]);
  });
});
