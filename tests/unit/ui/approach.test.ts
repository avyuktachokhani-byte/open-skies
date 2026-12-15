import { describe, expect, it } from 'vitest';
import {
  APPROACH_AGL_M,
  APPROACH_DISTANCE_M,
  MIN_BEARING_DISTANCE_M,
  approachCourse,
  describeApproach,
  planApproach,
} from '@/lib/approach';
import { DEFAULT_SPAWN_AGL_M } from '@/engine/flight/FlightSystem';
import { geodesicDirect, geodesicInverse } from '@/lib/geo/geodesic';
import { LANDMARKS } from '@/data/landmarks';

/** Smallest difference between two headings, degrees (0..180). */
function headingError(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
}

const EIFFEL = { latDeg: 48.8584, lonDeg: 2.2945 };
const NEW_YORK = { latDeg: 40.6892, lonDeg: -74.0445 };

describe('approach course', () => {
  it('comes from the south when nothing else is known', () => {
    expect(approachCourse(EIFFEL, null)).toEqual({ courseDeg: 0, basis: 'south' });
  });

  it("prefers the target's suggested heading over the current position", () => {
    expect(approachCourse({ ...EIFFEL, suggestedHeadingDeg: 250 }, NEW_YORK)).toEqual({
      courseDeg: 250,
      basis: 'suggested-heading',
    });
    expect(approachCourse({ ...EIFFEL, suggestedHeadingDeg: -30 }, null).courseDeg).toBeCloseTo(330, 9);
  });

  it('continues the geodesic from the current position to the target', () => {
    const { courseDeg, basis } = approachCourse(EIFFEL, NEW_YORK);
    expect(basis).toBe('current-position');
    // The great-circle route New York -> Paris arrives heading roughly east-south-east.
    const arrival = geodesicInverse(NEW_YORK.latDeg, NEW_YORK.lonDeg, EIFFEL.latDeg, EIFFEL.lonDeg).finalBearingDeg;
    expect(courseDeg).toBeCloseTo(arrival, 9);
    expect(courseDeg).toBeGreaterThan(90);
    expect(courseDeg).toBeLessThan(130);
  });

  it('falls back to the south when the player is already at the target', () => {
    const near = geodesicDirect(EIFFEL.latDeg, EIFFEL.lonDeg, 45, MIN_BEARING_DISTANCE_M / 2);
    expect(approachCourse(EIFFEL, near).basis).toBe('south');
    const far = geodesicDirect(EIFFEL.latDeg, EIFFEL.lonDeg, 45, MIN_BEARING_DISTANCE_M * 2);
    expect(approachCourse(EIFFEL, far).basis).toBe('current-position');
  });

  it('ignores a non-finite suggestion or position', () => {
    expect(approachCourse({ ...EIFFEL, suggestedHeadingDeg: Number.NaN }, null).basis).toBe('south');
    expect(approachCourse(EIFFEL, { latDeg: Number.NaN, lonDeg: 0 }).basis).toBe('south');
  });
});

describe('planApproach', () => {
  it('puts the aircraft 3 km south of the target, 600 m up, heading north, by default', () => {
    const approach = planApproach(EIFFEL, null);
    expect(approach.aglM).toBe(APPROACH_AGL_M);
    expect(approach.basis).toBe('south');
    expect(approach.distanceM).toBeCloseTo(APPROACH_DISTANCE_M, 3);
    expect(approach.lonDeg).toBeCloseTo(EIFFEL.lonDeg, 9);
    expect(approach.latDeg).toBeLessThan(EIFFEL.latDeg);
    // 3 km of latitude is about 0.027 degrees.
    expect(EIFFEL.latDeg - approach.latDeg).toBeCloseTo(0.027, 3);
    expect(headingError(approach.headingDeg, 0)).toBeLessThan(1e-6);
  });

  it('points exactly at the target from 3 km whatever the course', () => {
    for (const target of LANDMARKS) {
      for (const suggestedHeadingDeg of [0, 37, 90, 181, 300]) {
        const approach = planApproach({ latDeg: target.latDeg, lonDeg: target.lonDeg, suggestedHeadingDeg }, null);
        const back = geodesicInverse(approach.latDeg, approach.lonDeg, target.latDeg, target.lonDeg);
        expect(back.distanceM).toBeCloseTo(APPROACH_DISTANCE_M, 2);
        expect(headingError(approach.headingDeg, back.initialBearingDeg)).toBeLessThan(1e-6);
        // Arriving on the requested course (the ellipsoid bends it by far less than a degree in 3 km).
        expect(headingError(back.finalBearingDeg, suggestedHeadingDeg)).toBeLessThan(1e-6);
      }
    }
  });

  it('lines up with the route from the current position', () => {
    const approach = planApproach(EIFFEL, NEW_YORK);
    expect(approach.basis).toBe('current-position');
    // The spawn lies on the route: closer to New York than the target is, by 3 km.
    const fromStart = geodesicInverse(NEW_YORK.latDeg, NEW_YORK.lonDeg, approach.latDeg, approach.lonDeg).distanceM;
    const fromTarget = geodesicInverse(NEW_YORK.latDeg, NEW_YORK.lonDeg, EIFFEL.latDeg, EIFFEL.lonDeg).distanceM;
    expect(fromTarget - fromStart).toBeCloseTo(APPROACH_DISTANCE_M, 0);
    // And the aircraft is heading the same way it would have been on the route.
    const routeHeadingThere = geodesicInverse(approach.latDeg, approach.lonDeg, EIFFEL.latDeg, EIFFEL.lonDeg).initialBearingDeg;
    expect(headingError(approach.headingDeg, routeHeadingThere)).toBeLessThan(1e-6);
  });

  it('works across the antimeridian and near the poles', () => {
    const fiji = { latDeg: -17.7, lonDeg: 179.99 };
    const approach = planApproach({ ...fiji, suggestedHeadingDeg: 270 }, null);
    // Arriving westbound means starting east of the target, across the date line.
    expect(approach.lonDeg).toBeLessThan(-179.9);
    expect(headingError(approach.headingDeg, 270)).toBeLessThan(0.1);

    const svalbard = { latDeg: 89.9, lonDeg: 15 };
    const polar = planApproach(svalbard, null);
    const back = geodesicInverse(polar.latDeg, polar.lonDeg, svalbard.latDeg, svalbard.lonDeg);
    expect(back.distanceM).toBeCloseTo(APPROACH_DISTANCE_M, 1);
    expect(headingError(polar.headingDeg, back.initialBearingDeg)).toBeLessThan(1e-6);
  });
});

describe('describeApproach', () => {
  it('states the distance and height in the chosen units, each kept on one line', () => {
    expect(describeApproach('metric')).toEqual({ distance: '3.0\u00a0km', height: '600\u00a0m' });
    expect(describeApproach('aviation')).toEqual({ distance: '1.6\u00a0nm', height: '1,969\u00a0ft' });
    expect(describeApproach('imperial')).toEqual({ distance: '1.9\u00a0mi', height: '1,969\u00a0ft' });
  });

  it("uses the engine's respawn height, which the crash card quotes as the approach height", () => {
    expect(APPROACH_AGL_M).toBe(DEFAULT_SPAWN_AGL_M);
  });
});
