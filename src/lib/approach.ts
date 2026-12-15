/**
 * Where the aircraft is put when the player picks a place to fly to. The owner's rule: "The
 * plane is placed 3 km out, 600 m above ground, pointed at the target, at a cruise-safe speed."
 * Pure (no DOM, no engine): the main menu, the search / teleport dialog and "fly to friend" all
 * call `planApproach` and hand the result to `engine.spawn({ ...approach, mode: 'air' })`
 * (the engine supplies the cruise-safe speed and measures the height from the ground it loads).
 *
 * A landmark with a suggested view (src/data/landmarks.ts `suggestedView`, chosen by looking at
 * each place) is approached the way that view looks at it: from its direction, and at its
 * distance and height where those make a better first look, kept within 1.5-4 km and 300-900 m
 * above the ground (LANDMARK_APPROACH_LIMITS). Everything else keeps 3 km and 600 m.
 *
 * The direction the aircraft arrives from, in order of preference:
 *   1. the target's own suggested heading (a landmark's `suggestedView.headingDeg`: chosen by
 *      looking at the place, so it shows the landmark best);
 *   2. the way the player is already going: the geodesic from the current position to the
 *      target, continued, so a teleport keeps the "direction of travel" across the globe;
 *   3. from the south (flying north), when neither is known or the player is already there.
 */
import { geodesicDirect, geodesicInverse } from '@/lib/geo/geodesic';
import { wrap360 } from '@/lib/geo/wgs84';
import { formatAltitude, formatDistance, type UnitSystem } from '@/lib/units';

/** Distance from the spawn point to the target, metres. */
export const APPROACH_DISTANCE_M = 3_000;
/** Height above the ground at the spawn, metres. */
export const APPROACH_AGL_M = 600;
/**
 * The range a landmark's suggested distance and height are kept in (a closer or lower start
 * leaves too little room to turn before the landmark; a further or higher one shows too little).
 */
export const LANDMARK_APPROACH_LIMITS = { minDistanceM: 1_500, maxDistanceM: 4_000, minAglM: 300, maxAglM: 900 } as const;
/**
 * Below this distance between the current position and the target the bearing between them
 * is too unstable to mean anything (GPS-like jitter, or the player is circling the target).
 */
export const MIN_BEARING_DISTANCE_M = 200;

export interface ApproachTarget {
  latDeg: number;
  lonDeg: number;
  /** A heading chosen for this place (e.g. a landmark's suggestedView.headingDeg), degrees true. */
  suggestedHeadingDeg?: number;
  /** A start distance chosen for this place (a landmark's suggestedView.distanceM), metres; kept within 1.5-4 km. */
  suggestedDistanceM?: number;
  /** A start height above the ground chosen for this place (a landmark's suggestedView.aglM), metres; kept within 300-900 m. */
  suggestedAglM?: number;
}

function clampOr(value: number | undefined, min: number, max: number, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
}

/** How far from the target the aircraft starts, metres: the place's suggestion kept within limits, else 3 km. */
export function approachDistanceM(target: Pick<ApproachTarget, 'suggestedDistanceM'>): number {
  const { minDistanceM, maxDistanceM } = LANDMARK_APPROACH_LIMITS;
  return clampOr(target.suggestedDistanceM, minDistanceM, maxDistanceM, APPROACH_DISTANCE_M);
}

/** How high above the ground the aircraft starts, metres: the place's suggestion kept within limits, else 600 m. */
export function approachAglM(target: Pick<ApproachTarget, 'suggestedAglM'>): number {
  const { minAglM, maxAglM } = LANDMARK_APPROACH_LIMITS;
  return clampOr(target.suggestedAglM, minAglM, maxAglM, APPROACH_AGL_M);
}

export interface GeoPoint {
  latDeg: number;
  lonDeg: number;
}

/** Why the approach comes from the direction it does. */
export type ApproachBasis = 'suggested-heading' | 'current-position' | 'south';

export interface Approach {
  /** Spawn point, degrees. */
  latDeg: number;
  lonDeg: number;
  /** True heading at the spawn point that points straight at the target, degrees [0, 360). */
  headingDeg: number;
  /** Height above the ground at the spawn, metres (APPROACH_AGL_M unless the place suggests one). */
  aglM: number;
  /** Distance from the spawn point to the target, metres. */
  distanceM: number;
  basis: ApproachBasis;
}

/**
 * The course the aircraft should be on when it reaches the target (degrees true) and why.
 * @param from where the player is now, or null when not flying yet.
 */
export function approachCourse(target: ApproachTarget, from: GeoPoint | null): { courseDeg: number; basis: ApproachBasis } {
  const suggested = target.suggestedHeadingDeg;
  if (suggested !== undefined && Number.isFinite(suggested)) {
    return { courseDeg: wrap360(suggested), basis: 'suggested-heading' };
  }
  if (from !== null && Number.isFinite(from.latDeg) && Number.isFinite(from.lonDeg)) {
    const path = geodesicInverse(from.latDeg, from.lonDeg, target.latDeg, target.lonDeg);
    if (path.distanceM >= MIN_BEARING_DISTANCE_M && Number.isFinite(path.finalBearingDeg)) {
      return { courseDeg: path.finalBearingDeg, basis: 'current-position' };
    }
  }
  return { courseDeg: 0, basis: 'south' };
}

/**
 * Spawn point and heading for flying to `target`: APPROACH_DISTANCE_M (or the place's suggested
 * distance) short of it along the approach course, pointed exactly at it.
 * @param from where the player is now, or null when not flying yet.
 */
export function planApproach(target: ApproachTarget, from: GeoPoint | null): Approach {
  const { courseDeg, basis } = approachCourse(target, from);
  const start = geodesicDirect(target.latDeg, target.lonDeg, wrap360(courseDeg + 180), approachDistanceM(target));
  // The bearing from the spawn point to the target (not the reverse course plus 180, which
  // differs slightly on an ellipsoid away from the equator).
  const toTarget = geodesicInverse(start.latDeg, start.lonDeg, target.latDeg, target.lonDeg);
  return {
    latDeg: start.latDeg,
    lonDeg: start.lonDeg,
    headingDeg: toTarget.initialBearingDeg,
    aglM: approachAglM(target),
    distanceM: toTarget.distanceM,
    basis,
  };
}

/**
 * The approach distance and height in the player's units, for text such as "You start
 * 1.6 nm out, 1,969 ft above the ground". Each number is joined to its unit by a no-break space.
 * @param target the place, when known (a landmark's suggested distance and height); the
 *        default 3 km and 600 m otherwise.
 */
export function describeApproach(
  units: UnitSystem,
  target: Pick<ApproachTarget, 'suggestedDistanceM' | 'suggestedAglM'> = {},
): { distance: string; height: string } {
  const keepTogether = (text: string) => text.replace(/ /g, '\u00a0');
  return {
    distance: keepTogether(formatDistance(approachDistanceM(target), units)),
    height: keepTogether(formatAltitude(approachAglM(target), units)),
  };
}
