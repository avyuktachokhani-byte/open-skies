import { describe, expect, it } from 'vitest';
import { decodeGazetteer, encodeGazetteer } from '@/data/gazetteer/format';
import { LANDMARK_PLACES, nameParts } from '@/data/gazetteer/landmarkPlaces';
import { foldName } from '@/data/gazetteer/normalize';
import {
  coordinateResult,
  GazetteerIndex,
  looksLikeAddress,
  matchKey,
  parseQuery,
  placeDetail,
  searchPlaces,
} from '@/data/gazetteer/search';
import type { GazetteerAirport, GazetteerCity } from '@/data/gazetteer/types';
import { LANDMARKS } from '@/data/landmarks';
import { decodeServerGazetteer, buildIndex } from '@/server/geocode/serverGazetteer';

function city(id: number, name: string, population: number, extra: Partial<GazetteerCity> = {}): GazetteerCity {
  return {
    kind: 'city',
    id: `g${id}`,
    name,
    altNames: [],
    countryCode: 'FR',
    country: 'France',
    region: '',
    latDeg: 48.85,
    lonDeg: 2.35,
    population,
    rank: 'town',
    ...extra,
  };
}

function airport(ident: string, name: string, extra: Partial<GazetteerAirport> = {}): GazetteerAirport {
  return {
    kind: 'airport',
    id: `a${ident}`,
    name,
    icao: ident,
    iata: '',
    municipality: '',
    countryCode: 'FR',
    country: 'France',
    latDeg: 49,
    lonDeg: 2.5,
    size: 'large',
    ...extra,
  };
}

describe('foldName', () => {
  it('removes accents, case and punctuation', () => {
    expect(foldName('São Paulo')).toBe('sao paulo');
    expect(foldName('Köln')).toBe('koln');
    expect(foldName('St. Peter’s Basilica')).toBe('st peters basilica');
    expect(foldName('Chichén Itzá')).toBe('chichen itza');
    expect(foldName('Straße  des 17.  Juni')).toBe('strasse des 17 juni');
    expect(foldName('Łódź')).toBe('lodz');
    expect(foldName('  Mont-Saint-Michel ')).toBe('mont saint michel');
  });

  it('keeps non-Latin letters', () => {
    expect(foldName('東京')).toBe('東京');
  });
});

describe('gazetteer format', () => {
  it('round-trips cities, regions, countries and airports', () => {
    const cities = [
      city(2988507, 'Paris', 2_138_551, { region: 'Île-de-France', rank: 'capital', altNames: ['Lutetia'] }),
      city(4717560, 'Paris', 24_782, { countryCode: 'US', country: 'United States', region: 'Texas', latDeg: 33.66094, lonDeg: -95.55551 }),
    ];
    const airports = [airport('LFPG', 'Charles de Gaulle International Airport', { iata: 'CDG', municipality: 'Paris' })];
    const text = encodeGazetteer({
      generated: '2026-12-15',
      countries: new Map([
        ['FR', 'France'],
        ['US', 'United States'],
      ]),
      cities,
      airports,
    });
    const data = decodeGazetteer(text);
    expect(data.generated).toBe('2026-12-15');
    expect(data.cities).toHaveLength(2);
    expect(data.cities[0]).toMatchObject({ id: 'g2988507', name: 'Paris', region: 'Île-de-France', rank: 'capital', country: 'France' });
    expect(data.cities[0].altNames).toEqual(['Lutetia']);
    expect(data.cities[1].latDeg).toBeCloseTo(33.6609, 4);
    expect(data.cities[1].lonDeg).toBeCloseTo(-95.5555, 4);
    expect(data.airports[0]).toMatchObject({ id: 'aLFPG', icao: 'LFPG', iata: 'CDG', municipality: 'Paris', size: 'large' });
  });

  it('refuses files that are not gazetteers or are malformed', () => {
    expect(() => decodeGazetteer('hello')).toThrow(/not a gazetteer/);
    expect(() => decodeGazetteer('OSG1\t2026\nP\t1\tX\t\tFR\t\t999999999\t0\t1\tt\n')).toThrow(/out of range/);
    expect(() => decodeGazetteer('OSG1\t2026\nZ\tfoo\n')).toThrow(/unknown record/);
  });
});

describe('ranking', () => {
  const index = new GazetteerIndex([
    city(1, 'Paris', 2_138_551, { rank: 'capital' }),
    city(2, 'Paris', 24_782, { countryCode: 'US', country: 'United States', region: 'Texas' }),
    city(3, 'Parma', 175_000, { countryCode: 'IT', country: 'Italy' }),
    city(4, 'Köln', 1_024_621, { countryCode: 'DE', country: 'Germany', altNames: ['Koeln', 'Cologne'] }),
    city(5, 'New York City', 8_804_190, { countryCode: 'US', country: 'United States', region: 'New York' }),
    city(6, 'York', 153_717, { countryCode: 'GB', country: 'United Kingdom', region: 'England' }),
    city(7, 'Golden', 20_000, { countryCode: 'US', country: 'United States', region: 'Colorado' }),
    city(8, 'Montmartre', 30_000, { rank: 'section' }),
    airport('LFPG', 'Charles de Gaulle International Airport', { iata: 'CDG', municipality: 'Paris' }),
    airport('LFPO', 'Paris-Orly Airport', { iata: 'ORY', municipality: 'Paris', size: 'medium' }),
    ...LANDMARK_PLACES,
  ]);
  const names = (query: string, limit = 5) => index.search(query, limit).map((hit) => hit.place.name);

  it('puts the bigger, more important place first for a shared name', () => {
    expect(names('paris', 2)).toEqual(['Paris', 'Paris']);
    const [first, second] = index.search('paris', 2);
    expect(first.place.id).toBe('g1');
    expect(second.place.id).toBe('g2');
  });

  it('finds by the start of a name as you type', () => {
    expect(names('par')[0]).toBe('Paris');
    expect(names('parm')[0]).toBe('Parma');
  });

  it('offers a big city before a small town whose whole name is what was typed so far', () => {
    const small = new GazetteerIndex([city(1, 'Paris', 2_138_551, { rank: 'capital' }), city(9, 'Pari', 20_000)]);
    expect(small.search('pari', 2).map((hit) => hit.place.id)).toEqual(['g1', 'g9']);
  });

  it('finds by the start of a later word, and by all typed words', () => {
    expect(names('york')).toEqual(expect.arrayContaining(['York', 'New York City']));
    expect(names('york')[0]).toBe('York');
    expect(names('gaulle charles')[0]).toBe('Charles de Gaulle International Airport');
  });

  it('matches alternative names and folded spellings', () => {
    expect(names('cologne')[0]).toBe('Köln');
    expect(names('koln')[0]).toBe('Köln');
    const hit = index.search('cologne', 1)[0];
    expect(hit.alternative).toBe(true);
  });

  it('finds airports by IATA and ICAO code, ahead of names', () => {
    expect(names('CDG')[0]).toBe('Charles de Gaulle International Airport');
    expect(names('lfpo')[0]).toBe('Paris-Orly Airport');
    expect(index.search('cdg', 1)[0].match).toBe('code');
  });

  it('finds landmarks by name, part of a name and alias', () => {
    expect(names('eiffel')[0]).toBe('Eiffel Tower');
    expect(names('golden gate')[0]).toBe('Golden Gate Bridge');
    expect(names('big ben')[0]).toBe('Big Ben / Westminster');
    expect(names('ayers rock')[0]).toBe('Uluru');
    expect(names('pyramids')[0]).toBe('Pyramids of Giza');
    // A landmark beats a small town that has exactly the typed name.
    expect(names('golden')[0]).toBe('Golden Gate Bridge');
    expect(names('golden')).toContain('Golden');
  });

  it('narrows with a qualifier after a comma', () => {
    const hits = index.search('paris, texas', 5);
    expect(hits.map((hit) => hit.place.id)).toEqual(['g2']);
    expect(index.search('paris, us', 5).map((hit) => hit.place.id)).toEqual(['g2']);
    expect(index.search('paris, fr', 5)[0].place.id).toBe('g1');
  });

  it('ranks city districts below towns of the same name match', () => {
    const hit = index.search('montmartre', 1)[0];
    expect(hit.place.name).toBe('Montmartre');
    expect(hit.score).toBeLessThan(850 + 60 * Math.log10(30));
  });

  it('returns nothing for nonsense and for empty input', () => {
    expect(index.search('qwxzzv', 5)).toEqual([]);
    expect(index.search('   ', 5)).toEqual([]);
    expect(index.search(',', 5)).toEqual([]);
  });

  it('respects the limit', () => {
    expect(index.search('p', 3)).toHaveLength(3);
  });
});

describe('matchKey and parseQuery', () => {
  it('classifies matches', () => {
    expect(matchKey('paris', 'paris', ['paris'])).toBe('exact');
    expect(matchKey('paris orly airport', 'paris', ['paris'])).toBe('prefix');
    expect(matchKey('new york city', 'york', ['york'])).toBe('word');
    expect(matchKey('charles de gaulle airport', 'gaulle char', ['gaulle', 'char'])).toBe('words');
    expect(matchKey('lyon', 'paris', ['paris'])).toBeNull();
  });

  it('splits a qualifier and spots airport codes', () => {
    expect(parseQuery('Springfield, IL')).toMatchObject({ name: 'springfield', qualifier: 'il', code: null });
    expect(parseQuery(' egll ')).toMatchObject({ code: 'EGLL' });
    expect(parseQuery('London Heathrow').code).toBeNull();
  });
});

describe('coordinates come first and are parsed locally', () => {
  const index = new GazetteerIndex(LANDMARK_PLACES);

  it('answers decimal degrees', () => {
    const results = searchPlaces(index, '48.8584, 2.2945');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ kind: 'coordinates', source: 'coordinates', latDeg: 48.8584, lonDeg: 2.2945 });
    expect(results[0].name).toBe('48.8584° N, 2.2945° E');
  });

  it('answers hemisphere letters and degrees-minutes-seconds', () => {
    const south = coordinateResult('22.9519S 43.2105W');
    expect(south?.latDeg).toBeCloseTo(-22.9519, 6);
    expect(south?.lonDeg).toBeCloseTo(-43.2105, 6);
    const dms = coordinateResult('48°51\'30.2"N 2°17\'40.2"E');
    expect(dms?.latDeg).toBeCloseTo(48.85839, 4);
    expect(dms?.lonDeg).toBeCloseTo(2.29450, 4);
  });

  it('leaves place names and out-of-range pairs to the gazetteer', () => {
    expect(coordinateResult('Eiffel Tower')).toBeNull();
    expect(coordinateResult('91, 10')).toBeNull();
    expect(searchPlaces(index, 'eiffel')[0].id).toBe('eiffel-tower');
  });
});

describe('address detection (decides when Nominatim may be asked)', () => {
  it('spots house numbers, street words and multi-part addresses', () => {
    expect(looksLikeAddress('10 Downing Street, London')).toBe(true);
    expect(looksLikeAddress('Rue de Rivoli')).toBe(true);
    expect(looksLikeAddress('Unter den Linden 1, 10117 Berlin')).toBe(true);
    expect(looksLikeAddress('Main, Springfield, Illinois')).toBe(true);
  });

  it('leaves place names alone', () => {
    expect(looksLikeAddress('Paris')).toBe(false);
    expect(looksLikeAddress('St. Peter’s Basilica')).toBe(false);
    expect(looksLikeAddress('Red Square')).toBe(false);
    expect(looksLikeAddress('Paris, Texas')).toBe(false);
  });
});

describe('landmark places', () => {
  it('covers all 50 landmarks with their coordinates', () => {
    expect(LANDMARK_PLACES).toHaveLength(LANDMARKS.length);
    for (const [i, place] of LANDMARK_PLACES.entries()) {
      expect(place.id).toBe(LANDMARKS[i].id);
      expect(place.latDeg).toBe(LANDMARKS[i].latDeg);
      expect(place.lonDeg).toBe(LANDMARKS[i].lonDeg);
    }
  });

  it('splits combined names', () => {
    expect(nameParts('Big Ben / Westminster')).toEqual(['Big Ben', 'Westminster']);
    expect(nameParts('Great Wall (Mutianyu)')).toEqual(['Great Wall', 'Mutianyu']);
    expect(nameParts('Victoria Harbour, Hong Kong')).toEqual(['Victoria Harbour', 'Hong Kong']);
    expect(nameParts('Eiffel Tower')).toEqual([]);
  });

  it('describes places for the result list', () => {
    expect(placeDetail(LANDMARK_PLACES[0])).toBe('Landmark · United States');
    expect(placeDetail(airport('LFPG', 'CDG', { iata: 'CDG', municipality: 'Paris' }))).toBe('LFPG / CDG · Paris, France');
    expect(placeDetail(city(1, 'Paris', 1, { region: 'Île-de-France' }))).toBe('Île-de-France, France');
  });
});

describe('the bundled server gazetteer', () => {
  const data = decodeServerGazetteer();
  const index = buildIndex(data);

  it('holds tens of thousands of cities and thousands of airports', () => {
    expect(data.cities.length).toBeGreaterThan(60_000);
    expect(data.airports.length).toBeGreaterThan(4_000);
  });

  it('answers well-known places with the expected place first', () => {
    const top = (query: string) => index.search(query, 1)[0]?.place;
    expect(top('London')).toMatchObject({ kind: 'city', countryCode: 'GB' });
    expect(top('Paris')).toMatchObject({ kind: 'city', countryCode: 'FR' });
    expect(top('Tokyo')).toMatchObject({ kind: 'city', countryCode: 'JP' });
    expect(top('Sao Paulo')).toMatchObject({ kind: 'city', countryCode: 'BR' });
    expect(top('Cologne')).toMatchObject({ kind: 'city', countryCode: 'DE' });
    expect(top('Munich')).toMatchObject({ kind: 'city', countryCode: 'DE' });
    expect(top('JFK')).toMatchObject({ kind: 'airport', icao: 'KJFK' });
    expect(top('EGLL')).toMatchObject({ kind: 'airport', iata: 'LHR' });
    expect(top('Eiffel Tower')).toMatchObject({ kind: 'landmark', id: 'eiffel-tower' });
  });

  it('places Paris, France within a few km of the Eiffel Tower', () => {
    const paris = index.search('Paris', 1)[0].place;
    expect(Math.abs(paris.latDeg - 48.8566)).toBeLessThan(0.05);
    expect(Math.abs(paris.lonDeg - 2.3522)).toBeLessThan(0.05);
  });
});
