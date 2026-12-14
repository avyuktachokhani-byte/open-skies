/**
 * Survey of the ground around a spawn point. Pure: the height source is passed in.
 *
 * An airborne spawn must clear everything the aircraft could reach before the pilot has the
 * controls in hand: the ground all around the point (a disc) and along the first stretch of
 * the flight (a corridor ahead on the spawn heading). The spawn height is measured from the
 * HIGHEST surface in that "run-in area", so nobody starts inside a mountain or level with a
 * ridge ahead.
 */
import { meridianRadius, primeVerticalRadius } from '@/lib/geo/wgs84';

export interface SpawnArea {
  /** Radius of the disc around the point, metres. */
  discRadiusM: number;
  /** Length of the corridor ahead of the point, metres (0 = none). */
  corridorLengthM: number;
  /** Half the corridor's width, metres. */
  corridorHalfWidthM: number;
  /** Distance between samples, metres. */
  spacingM: number;
}

export interface SpawnSurvey {
  /** Points examined. */
  total: number;
  /** Points whose height was known. */
  known: number;
  /** Highest known surface in the area (ellipsoidal metres); null when nothing was known. */
  maxHeightM: number | null;
  /** Surface height at the spawn point itself; null when unknown. */
  centreHeightM: number | null;
}

/** Highest surface (ellipsoidal metres) at a point in radians, or undefined when unknown. */
export type HeightSampler = (latRad: number, lonRad: number) => number | undefined;

/** The area an airborne spawn must clear, for an aircraft that will fly at `speedMs`. */
export function airSpawnArea(speedMs: number): SpawnArea {
  const speed = Number.isFinite(speedMs) && speedMs > 0 ? speedMs : 60;
  return {
    // Room for the first turn. Kept modest so that "600 m above the ground" still describes
    // the spawn near an isolated hill or tower (the corridor covers what lies ahead).
    discRadiusM: 500,
    // Twenty seconds of flight straight ahead, between 1.5 and 5 km.
    corridorLengthM: Math.min(Math.max(speed * 20, 1_500), 5_000),
    corridorHalfWidthM: 500,
    spacingM: 60,
  };
}

/** The area a ground spawn looks at: just the spot the aircraft will stand on. */
export const GROUND_SPAWN_AREA: SpawnArea = {
  discRadiusM: 120,
  corridorLengthM: 0,
  corridorHalfWidthM: 0,
  spacingM: 30,
};

/** Radius around the spawn point that contains the whole area, metres. */
export function spawnAreaReachM(area: SpawnArea): number {
  return Math.max(area.discRadiusM, Math.hypot(area.corridorLengthM, area.corridorHalfWidthM));
}

/**
 * Samples the area on a regular grid aligned with the spawn heading.
 * @param headingRad true heading of the spawn, radians clockwise from north.
 */
export function surveySpawnArea(
  sample: HeightSampler,
  latRad: number,
  lonRad: number,
  headingRad: number,
  area: SpawnArea,
): SpawnSurvey {
  const metresPerLat = meridianRadius(latRad);
  const metresPerLon = Math.max(primeVerticalRadius(latRad) * Math.cos(latRad), 1);
  const sinH = Math.sin(headingRad);
  const cosH = Math.cos(headingRad);
  const spacing = Math.max(area.spacingM, 1);
  const { discRadiusM: radius, corridorLengthM: length, corridorHalfWidthM: halfWidth } = area;

  const survey: SpawnSurvey = { total: 0, known: 0, maxHeightM: null, centreHeightM: null };
  const centre = sample(latRad, lonRad);
  survey.centreHeightM = centre ?? null;

  const lateralReach = Math.max(radius, halfWidth);
  const steps = (reach: number) => Math.ceil(reach / spacing);
  // `along` runs on the heading, `across` to its right.
  for (let i = -steps(radius); i <= steps(Math.max(radius, length)); i += 1) {
    const along = i * spacing;
    for (let j = -steps(lateralReach); j <= steps(lateralReach); j += 1) {
      const across = j * spacing;
      const inDisc = along * along + across * across <= radius * radius;
      const inCorridor = along >= 0 && along <= length && Math.abs(across) <= halfWidth;
      if (!inDisc && !inCorridor) {
        continue;
      }
      const north = along * cosH - across * sinH;
      const east = along * sinH + across * cosH;
      const height = sample(latRad + north / metresPerLat, lonRad + east / metresPerLon);
      survey.total += 1;
      if (height !== undefined) {
        survey.known += 1;
        if (survey.maxHeightM === null || height > survey.maxHeightM) {
          survey.maxHeightM = height;
        }
      }
    }
  }
  return survey;
}
