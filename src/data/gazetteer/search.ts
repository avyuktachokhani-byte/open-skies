/**
 * Place search over our gazetteer: the same ranking for the browser's type-ahead (client data)
 * and for GET /api/geocode (server data). Pure; no I/O.
 *
 * A query is folded (./normalize.ts) and may carry a qualifier after a comma ("Paris, Texas",
 * "Springfield, IL", "Cambridge, United Kingdom"), which keeps only places whose country, country
 * code, region or town starts with it. Scores, highest first:
 *   airport code (IATA "CDG" / ICAO "LFPG", exact)       1200
 *   whole name                                             850
 *   start of the name                                      700
 *   start of a later word of the name ("york")             500
 *   every typed word starts a word of the name             400
 * A whole name beats the start of a longer one only by a little, so that "pari" still offers
 * Paris before a small town called Pari. An alternative name scores 100 less than the main one
 * when it matches whole and 250 less otherwise (alternative names are many and loose: Warsaw is
 * also "Paris of the North"). Then importance is added: landmarks
 * +250; cities by population (+60 per factor of ten above 1 000), capitals +60, seats of
 * government +20, city districts -80; large airports +150, medium +60.
 */
import { parseCoordinates } from '../../lib/geo/parseCoordinates';
import { foldName } from './normalize';
import type { GazetteerAirport, GazetteerCity, GazetteerLandmark, GazetteerPlace } from './types';

export type SearchResultKind = 'coordinates' | 'landmark' | 'city' | 'airport' | 'address';
export type SearchSource = 'coordinates' | 'gazetteer' | 'nominatim';

/** One search result, as the API returns it and the search box shows it. */
export interface SearchResult {
  /** Stable within its source ("g2988507", "aLFPG", "eiffel-tower", "osm:way:123", "coords:48.8584,2.2945"). */
  id: string;
  kind: SearchResultKind;
  name: string;
  /** Second line: region and country, codes, or what kind of place it is. */
  detail: string;
  latDeg: number;
  lonDeg: number;
  source: SearchSource;
  /** Heading chosen for the approach (landmarks with a suggested view), degrees true. */
  suggestedHeadingDeg?: number;
}

export type MatchKind = 'code' | 'exact' | 'prefix' | 'word' | 'words';

export interface SearchHit {
  place: GazetteerPlace;
  score: number;
  match: MatchKind;
  /** True when an alternative name matched rather than the main one. */
  alternative: boolean;
}

const MATCH_SCORE: Record<MatchKind, number> = { code: 1200, exact: 850, prefix: 700, word: 500, words: 400 };
const ALTERNATIVE_PENALTY = { exact: 100, partial: 250 };

/** Longest query looked at (characters); longer input is cut. */
export const MAX_QUERY_LENGTH = 120;

interface Entry {
  place: GazetteerPlace;
  /** Folded names; index 0 is the main name. */
  keys: string[];
  /** Folded country, country code, region and town, for the qualifier. */
  qualifiers: string[];
  /** Upper-case IATA / ICAO codes. */
  codes: string[];
  importance: number;
}

function cityImportance(city: GazetteerCity): number {
  const magnitude = Math.log10(Math.max(city.population, 1_000) / 1_000);
  const rank = city.rank === 'capital' ? 60 : city.rank === 'admin' ? 20 : city.rank === 'section' ? -80 : 0;
  return 60 * magnitude + rank;
}

function entryFor(place: GazetteerPlace): Entry {
  switch (place.kind) {
    case 'city':
      return {
        place,
        keys: [place.name, ...place.altNames].map(foldName),
        qualifiers: [place.country, place.countryCode, place.region].filter((q) => q !== '').map(foldName),
        codes: [],
        importance: cityImportance(place),
      };
    case 'airport':
      return {
        place,
        keys: [place.name, ...(place.municipality !== '' ? [`${place.municipality} airport`] : [])].map(foldName),
        qualifiers: [place.country, place.countryCode, place.municipality].filter((q) => q !== '').map(foldName),
        codes: [place.iata, place.icao].filter((code) => code !== ''),
        importance: place.size === 'large' ? 150 : 60,
      };
    case 'landmark':
      return {
        place,
        keys: [place.name, ...place.altNames].map(foldName),
        qualifiers: place.country
          .split('/')
          .map((country) => foldName(country))
          .filter((q) => q !== ''),
        codes: [],
        importance: 250,
      };
  }
}

/** How a folded key matches a folded query (null: not at all). */
export function matchKey(key: string, query: string, queryWords: readonly string[]): MatchKind | null {
  if (key === query) return 'exact';
  if (key.startsWith(query)) return 'prefix';
  if (key.includes(` ${query}`)) return 'word';
  if (queryWords.length > 1) {
    const words = key.split(' ');
    if (queryWords.every((q) => words.some((word) => word.startsWith(q)))) {
      return 'words';
    }
  }
  return null;
}

export interface ParsedQuery {
  /** Folded name part. */
  name: string;
  words: string[];
  /** Folded text after the first comma, or '' when none. */
  qualifier: string;
  /** Upper-case, when the query could be an airport code (3 or 4 letters). */
  code: string | null;
}

export function parseQuery(raw: string): ParsedQuery {
  const text = raw.slice(0, MAX_QUERY_LENGTH);
  const comma = text.indexOf(',');
  const name = foldName(comma >= 0 ? text.slice(0, comma) : text);
  const qualifier = comma >= 0 ? foldName(text.slice(comma + 1)) : '';
  const compact = text.trim().toUpperCase();
  return {
    name,
    words: name.split(' ').filter((word) => word !== ''),
    qualifier,
    code: /^[A-Z]{3,4}$/.test(compact) ? compact : null,
  };
}

/** A searchable set of places. Building it folds every name once (tens of milliseconds for ~40 000 places). */
export class GazetteerIndex {
  private readonly entries: Entry[];

  constructor(places: Iterable<GazetteerPlace>) {
    this.entries = [];
    for (const place of places) {
      this.entries.push(entryFor(place));
    }
  }

  get size(): number {
    return this.entries.length;
  }

  /** The best matches for `raw`, best first, at most `limit`. */
  search(raw: string, limit = 8): SearchHit[] {
    const query = parseQuery(raw);
    if (query.name === '' && query.code === null) {
      return [];
    }
    const hits: SearchHit[] = [];
    for (const entry of this.entries) {
      if (query.qualifier !== '' && !entry.qualifiers.some((q) => q.startsWith(query.qualifier) || query.qualifier.startsWith(q))) {
        continue;
      }
      let best: { match: MatchKind; alternative: boolean; score: number } | null = null;
      if (query.code !== null && entry.codes.includes(query.code)) {
        best = { match: 'code', alternative: false, score: MATCH_SCORE.code };
      }
      if (query.name !== '') {
        for (let k = 0; k < entry.keys.length; k++) {
          const match = matchKey(entry.keys[k], query.name, query.words);
          if (match === null) {
            continue;
          }
          const penalty = k === 0 ? 0 : match === 'exact' ? ALTERNATIVE_PENALTY.exact : ALTERNATIVE_PENALTY.partial;
          const score = MATCH_SCORE[match] - penalty;
          if (best === null || score > best.score) {
            best = { match, alternative: k > 0, score };
          }
        }
      }
      if (best !== null) {
        hits.push({ place: entry.place, match: best.match, alternative: best.alternative, score: best.score + entry.importance });
      }
    }
    hits.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
    return hits.slice(0, limit);
  }
}

/** "LFPG / CDG". */
export function airportCodes(airport: GazetteerAirport): string {
  return [airport.icao, airport.iata].filter((code) => code !== '').join(' / ');
}

/** The second line shown for a place. */
export function placeDetail(place: GazetteerPlace): string {
  switch (place.kind) {
    case 'city':
      return [place.region, place.country].filter((part) => part !== '').join(', ');
    case 'airport': {
      const where = [place.municipality, place.country].filter((part) => part !== '').join(', ');
      return `${airportCodes(place)} · ${where}`;
    }
    case 'landmark':
      return `Landmark · ${place.country}`;
  }
}

export function toSearchResult(place: GazetteerPlace): SearchResult {
  const landmark = place.kind === 'landmark' ? (place as GazetteerLandmark) : null;
  return {
    id: place.id,
    kind: place.kind,
    name: place.name,
    detail: placeDetail(place),
    latDeg: place.latDeg,
    lonDeg: place.lonDeg,
    source: 'gazetteer',
    ...(landmark?.suggestedHeadingDeg !== undefined ? { suggestedHeadingDeg: landmark.suggestedHeadingDeg } : {}),
  };
}

/** "48.8584° N, 2.2945° E". */
export function formatLatLon(latDeg: number, lonDeg: number, decimals = 4): string {
  const lat = `${Math.abs(latDeg).toFixed(decimals)}° ${latDeg >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(lonDeg).toFixed(decimals)}° ${lonDeg >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}

/** The query as a coordinate pair (src/lib/geo/parseCoordinates.ts), or null. */
export function coordinateResult(raw: string): SearchResult | null {
  const parsed = parseCoordinates(raw.slice(0, MAX_QUERY_LENGTH));
  if (parsed === null) {
    return null;
  }
  return {
    id: `coords:${parsed.latDeg.toFixed(5)},${parsed.lonDeg.toFixed(5)}`,
    kind: 'coordinates',
    name: formatLatLon(parsed.latDeg, parsed.lonDeg),
    detail: 'Coordinates',
    latDeg: parsed.latDeg,
    lonDeg: parsed.lonDeg,
    source: 'coordinates',
  };
}

/**
 * The type-ahead / first-pass answer: a coordinate pair when the query is one, otherwise the
 * best gazetteer matches.
 */
export function searchPlaces(index: GazetteerIndex, raw: string, limit = 8): SearchResult[] {
  const coordinates = coordinateResult(raw);
  if (coordinates !== null) {
    return [coordinates];
  }
  return index.search(raw, limit).map((hit) => toSearchResult(hit.place));
}

/**
 * Whether a query reads like a street address rather than a place name: a house number or
 * postcode next to words, a street word, or several comma-separated parts. Only such queries
 * (and queries our gazetteer cannot answer) go to the address search (Nominatim).
 */
export function looksLikeAddress(raw: string): boolean {
  const text = raw.slice(0, MAX_QUERY_LENGTH);
  const folded = foldName(text);
  if (/\p{L}/u.test(folded) && /\d/.test(folded)) {
    return true;
  }
  if ((text.match(/,/g) ?? []).length >= 2) {
    return true;
  }
  // Street words; not "st" (Saint), "square" or "place", which name many places as well.
  return /\b(street|road|rd|avenue|ave|boulevard|blvd|lane|drive|highway|hwy|strasse|str|gasse|weg|platz|rue|chemin|via|viale|calle|avenida|rua|ulitsa)\b/.test(folded);
}
