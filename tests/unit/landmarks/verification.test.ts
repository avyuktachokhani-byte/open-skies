import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '@/data/landmarks';
import { LANDMARK_VERIFICATION, LANDMARK_VERIFICATION_DATE, type GeoMatch } from '@/data/landmarkVerification';

const VERDICTS = new Set(['on-landmark', 'viewpoint', 'fixed']);

/** Great-circle distance, metres (the same formula as scripts/verify-landmarks.ts). */
function distanceM(latA: number, lonA: number, latB: number, lonB: number): number {
  const rad = Math.PI / 180;
  const dLat = (latB - latA) * rad;
  const dLon = (lonB - lonA) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(latA * rad) * Math.cos(latB * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}

function expectMatch(match: GeoMatch | null, given: { latDeg: number; lonDeg: number }): void {
  if (match === null) return;
  expect(match.name.length).toBeGreaterThan(0);
  expect(match.what.length).toBeGreaterThan(0);
  expect(Math.abs(match.latDeg)).toBeLessThanOrEqual(90);
  expect(Math.abs(match.lonDeg)).toBeLessThanOrEqual(180);
  // The recorded distance is the distance from the owner's coordinate to the recorded point.
  const d = distanceM(given.latDeg, given.lonDeg, match.latDeg, match.lonDeg);
  expect(Math.abs(d - match.distanceM)).toBeLessThan(Math.max(2, d * 0.01));
}

describe('landmark coordinate verification record', () => {
  it('is dated', () => {
    expect(LANDMARK_VERIFICATION_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('has an entry with a verdict for every landmark, and none for unknown ids', () => {
    const ids = new Set(LANDMARKS.map((l) => l.id));
    for (const landmark of LANDMARKS) {
      const record = LANDMARK_VERIFICATION[landmark.id];
      expect(record, landmark.id).toBeDefined();
      expect(VERDICTS.has(record.verdict), `${landmark.id}: ${record.verdict}`).toBe(true);
      expect(record.looked.length, `${landmark.id} looked`).toBeGreaterThan(10);
      expect(record.note.length, `${landmark.id} note`).toBeGreaterThan(10);
    }
    for (const id of Object.keys(LANDMARK_VERIFICATION)) expect(ids.has(id), id).toBe(true);
  });

  it('records the coordinate in use: the fix when there is one, otherwise the owner’s', () => {
    for (const landmark of LANDMARKS) {
      const record = LANDMARK_VERIFICATION[landmark.id];
      expect(record.fixed !== undefined, `${landmark.id}: fixed iff verdict is 'fixed'`).toBe(record.verdict === 'fixed');
      const used = record.fixed ?? record.given;
      expect(Math.abs(used.latDeg - landmark.latDeg), landmark.id).toBeLessThan(1e-9);
      expect(Math.abs(used.lonDeg - landmark.lonDeg), landmark.id).toBeLessThan(1e-9);
      if (record.fixed !== undefined) {
        // A fix is a correction of the owner's point, not a different place.
        const moved = distanceM(record.given.latDeg, record.given.lonDeg, record.fixed.latDeg, record.fixed.lonDeg);
        expect(moved, landmark.id).toBeGreaterThan(20);
        expect(moved, landmark.id).toBeLessThan(5000);
      }
    }
  });

  it('keeps lookups consistent with the owner’s coordinate, and has at least one per landmark', () => {
    for (const landmark of LANDMARKS) {
      const record = LANDMARK_VERIFICATION[landmark.id];
      expectMatch(record.nominatim, record.given);
      expectMatch(record.photon, record.given);
      expectMatch(record.osm, record.given);
      expect(record.nominatim ?? record.photon ?? record.osm, landmark.id).not.toBeNull();
    }
  });
});
