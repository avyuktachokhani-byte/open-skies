/**
 * What the HUD calls the place under the aircraft (brief, Architecture 8: the nearest gazetteer
 * place, no network). Pure: the caller passes the indexes and the position.
 *
 *  1. A landmark, while within its radius (wider for natural landmarks, at least its model's
 *     bounding radius plus a kilometre): "Eiffel Tower" / "France".
 *  2. An airport within 3 km: "Paris Charles de Gaulle Airport" / "LFPG · France".
 *  3. A city the aircraft is over (radius grows with population, 2 to 25 km); the biggest one
 *     wins, so central Paris is "Paris", not one of its arrondissements: "Paris" / "France".
 *  4. Otherwise the nearest city, with where the aircraft is from it: "Reims" / "12 km NE · France".
 */
import type { GazetteerAirport, GazetteerCity } from '@/data/gazetteer/types';
import type { Landmark, LandmarkKind } from '@/data/landmarks';
import { compassPoint, type PlaceIndex } from '@/engine/world/places';
import { greatCircleDistance, greatCircleInitialBearingDeg } from '@/lib/geo/geodesic';
import { formatDistance, type UnitSystem } from '@/lib/units';

export interface PlaceName {
  /** What the place is called. */
  name: string;
  /** Country, or distance and direction and country. */
  detail: string;
  kind: 'landmark' | 'airport' | 'city' | 'near';
  /** Id of the landmark or gazetteer place. */
  id: string;
}

export interface PlaceNameSources {
  landmarks: readonly Landmark[];
  /** Model bounding radius by landmark id, metres (from the landmark model manifest). */
  landmarkRadiusM: (id: string) => number | undefined;
  cities: PlaceIndex<GazetteerCity> | null;
  airports: PlaceIndex<GazetteerAirport> | null;
}

const LANDMARK_RADIUS_M: Record<LandmarkKind, number> = { structure: 2_000, mixed: 4_000, natural: 10_000 };
const AIRPORT_RADIUS_M = 3_000;
/** The largest city radius, and so how far to look for a city the aircraft is over. */
const MAX_CITY_RADIUS_M = 25_000;
/** Beyond this from any place (mid-ocean) there is no name. */
const MAX_NEAR_DISTANCE_M = 1_000_000;

/** How far out a landmark's name is shown. */
export function landmarkRadiusM(kind: LandmarkKind, modelRadiusM: number | undefined): number {
  return Math.max(LANDMARK_RADIUS_M[kind], modelRadiusM === undefined ? 0 : modelRadiusM + 1_000);
}

/** How far from its centre a city counts as "over it": 1.5 km + 6 m per sqrt(inhabitant), 2 to 25 km. */
export function cityRadiusM(population: number): number {
  return Math.min(MAX_CITY_RADIUS_M, Math.max(2_000, 1_500 + 6 * Math.sqrt(Math.max(0, population))));
}

function airportDetail(airport: GazetteerAirport): string {
  const code = airport.icao || airport.iata;
  return code === '' ? airport.country : `${code} · ${airport.country}`;
}

export function placeNameAt(sources: PlaceNameSources, latDeg: number, lonDeg: number, units: UnitSystem): PlaceName | null {
  if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) {
    return null;
  }

  let landmark: { item: Landmark; distanceM: number } | null = null;
  for (const item of sources.landmarks) {
    const distanceM = greatCircleDistance(latDeg, lonDeg, item.latDeg, item.lonDeg);
    if (distanceM <= landmarkRadiusM(item.kind, sources.landmarkRadiusM(item.id)) && (landmark === null || distanceM < landmark.distanceM)) {
      landmark = { item, distanceM };
    }
  }
  if (landmark !== null) {
    return { name: landmark.item.name, detail: landmark.item.country, kind: 'landmark', id: landmark.item.id };
  }

  const airport = sources.airports?.nearest(latDeg, lonDeg, undefined, AIRPORT_RADIUS_M) ?? null;
  if (airport !== null) {
    return { name: airport.item.name, detail: airportDetail(airport.item), kind: 'airport', id: airport.item.id };
  }

  if (sources.cities === null) {
    return null;
  }
  let over: GazetteerCity | null = null;
  for (const hit of sources.cities.within(latDeg, lonDeg, MAX_CITY_RADIUS_M)) {
    if (hit.distanceM <= cityRadiusM(hit.item.population) && (over === null || hit.item.population > over.population)) {
      over = hit.item;
    }
  }
  if (over !== null) {
    return { name: over.name, detail: over.country, kind: 'city', id: over.id };
  }

  const near = sources.cities.nearest(latDeg, lonDeg, undefined, MAX_NEAR_DISTANCE_M);
  if (near === null) {
    return null;
  }
  const bearing = greatCircleInitialBearingDeg(near.item.latDeg, near.item.lonDeg, latDeg, lonDeg);
  return {
    name: near.item.name,
    detail: `${formatDistance(near.distanceM, units)} ${compassPoint(bearing)} · ${near.item.country}`,
    kind: 'near',
    id: near.item.id,
  };
}
