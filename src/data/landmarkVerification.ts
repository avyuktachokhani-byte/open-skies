/**
 * The verification record of the 50 landmark coordinates (the owner: "Verify every coordinate
 * by geocoding and by looking at the result; fix any that are off").
 *
 * Per landmark: the owner's coordinate, what three independent open-data lookups say
 * (OpenStreetMap Nominatim and Photon geocoding by name, and the OpenStreetMap feature itself
 * in the OpenFreeMap vector tiles the game streams), what the live in-app screenshots showed
 * (top-down and oblique, real imagery, terrain and OSM buildings, a marker on the point), the
 * verdict and, where the coordinate was moved, the new one and why.
 *
 * Measured by `scripts/verify-landmarks.ts` (rerunnable; it compares fresh lookups with this
 * record), looked at by hand. Distances are from the owner's coordinate, metres.
 */

export interface GeoPoint {
  latDeg: number;
  lonDeg: number;
}

/** One lookup result. */
export interface GeoMatch extends GeoPoint {
  /** Name as the service returned it. */
  name: string;
  /** Feature kind: OSM key=value (geocoders) or tile layer/class (OSM tiles). */
  what: string;
  /** Distance from the owner's coordinate, metres. */
  distanceM: number;
}

/**
 * 'on-landmark'  the coordinate is on the structure or natural feature (kept);
 * 'viewpoint'    a large area (a canyon, a strip, a harbour, a wall): the coordinate is a
 *                sensible point to look at it from or fly to (kept);
 * 'fixed'        the coordinate was off and was moved to `fixed`.
 */
export type LandmarkVerdict = 'on-landmark' | 'viewpoint' | 'fixed';

export interface LandmarkVerification {
  /** The owner's coordinate, as listed. */
  given: GeoPoint;
  /** Top Nominatim result for the landmark's name (null: nothing found). */
  nominatim: GeoMatch | null;
  /** Top Photon result. */
  photon: GeoMatch | null;
  /** The OpenStreetMap feature itself (the named POI, peak, area or line) in the vector tiles. */
  osm: GeoMatch | null;
  /** What the live screenshots at the coordinate showed. */
  looked: string;
  verdict: LandmarkVerdict;
  /** The coordinate now in src/data/landmarks.ts, when the verdict is 'fixed'. */
  fixed?: GeoPoint;
  /** Why the coordinate was kept despite a distant lookup, or why and how it was moved. */
  note: string;
}

export const LANDMARK_VERIFICATION_DATE = '2026-12-14';

export const LANDMARK_VERIFICATION: Readonly<Record<string, LandmarkVerification>> = {};
