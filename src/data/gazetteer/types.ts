/**
 * Our own gazetteer (brief, Architecture 8): the places the search box finds and the HUD names.
 *
 * Sources (licences in ./credits.ts):
 *   - GeoNames "cities" dumps (CC BY 4.0): cities, towns and city districts, with population;
 *   - OurAirports (public domain): large and medium airports with ICAO / IATA codes;
 *   - our 50 landmarks (src/data/landmarks.ts).
 * scripts/build-gazetteer.ts downloads the first two and writes them in the text format of
 * ./format.ts: the bigger set for the server (/api/geocode, bundled with the route), the smaller
 * one for the browser (type-ahead and the HUD place name, lazy-loaded from public/data/).
 */

export type PlaceKind = 'city' | 'airport' | 'landmark';

/** What a populated place is, from its GeoNames feature code. */
export type CityRank =
  /** Capital of a country (PPLC). */
  | 'capital'
  /** Seat of a first- or second-level administrative division (PPLA, PPLA2). */
  | 'admin'
  /** Any other city, town or village. */
  | 'town'
  /** A section of a city (PPLX): a district or neighbourhood. */
  | 'section';

export interface GazetteerCity {
  kind: 'city';
  /** "g<geonameid>". */
  id: string;
  name: string;
  /** Other names people type for it (Latin script only, e.g. "Cologne" for Köln). */
  altNames: readonly string[];
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
  country: string;
  /** First-level division (state, region), or '' when unknown. */
  region: string;
  latDeg: number;
  lonDeg: number;
  population: number;
  rank: CityRank;
}

export interface GazetteerAirport {
  kind: 'airport';
  /** "a<ident>". */
  id: string;
  name: string;
  /** ICAO location indicator (4 letters), or '' when it has none. */
  icao: string;
  /** IATA code (3 letters), or ''. */
  iata: string;
  /** The town it serves, or ''. */
  municipality: string;
  countryCode: string;
  country: string;
  latDeg: number;
  lonDeg: number;
  size: 'large' | 'medium';
}

export interface GazetteerLandmark {
  kind: 'landmark';
  /** The landmark id from src/data/landmarks.ts. */
  id: string;
  name: string;
  /** Shorter names people type ("Eiffel", "Big Ben", "Giza"). */
  altNames: readonly string[];
  country: string;
  latDeg: number;
  lonDeg: number;
  description: string;
  /** Heading chosen for the approach (the landmark's suggestedView), degrees true. */
  suggestedHeadingDeg?: number;
}

export type GazetteerPlace = GazetteerCity | GazetteerAirport | GazetteerLandmark;

/** A parsed gazetteer file. */
export interface GazetteerData {
  /** When the file was generated (ISO 8601). */
  generated: string;
  cities: GazetteerCity[];
  airports: GazetteerAirport[];
}
