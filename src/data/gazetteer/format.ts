/**
 * The gazetteer's file format: UTF-8 text, one record per line, fields separated by tabs.
 * Compact (about 40 bytes a city), streams and diffs as text, and parses in one pass without
 * a JSON tree. Written by scripts/build-gazetteer.ts, read by the geocode route (server) and by
 * the browser (type-ahead, HUD place name).
 *
 *   OSG1  <generated ISO date>
 *   C     <country code>  <country name>
 *   R     <region index>  <country code>  <region name>
 *   P     <geonameid>  <name>  <alt names joined by "|">  <country code>  <region index or "">
 *         <lat x 1e4>  <lon x 1e4>  <population>  <rank: c|a|t|s>
 *   A     <ident>  <icao>  <iata>  <name>  <municipality>  <country code>  <lat x 1e4>
 *         <lon x 1e4>  <size: L|M>
 *
 * Coordinates are integers of 1/10 000 degree (about 11 m), which is finer than either source.
 */
import type { CityRank, GazetteerAirport, GazetteerCity, GazetteerData } from './types';

export const GAZETTEER_MAGIC = 'OSG1';

const RANK_CODE: Record<CityRank, string> = { capital: 'c', admin: 'a', town: 't', section: 's' };
const RANK_BY_CODE: Record<string, CityRank> = { c: 'capital', a: 'admin', t: 'town', s: 'section' };

const COORD_SCALE = 10_000;

/** Removes the characters the format uses as separators. */
export function cleanField(text: string): string {
  return text.replace(/[\t\r\n|]+/g, ' ').trim();
}

function coord(value: number): string {
  return String(Math.round(value * COORD_SCALE));
}

export interface EncodeInput {
  generated: string;
  /** Country code -> name, for every code the records use. */
  countries: ReadonlyMap<string, string>;
  cities: readonly GazetteerCity[];
  airports: readonly GazetteerAirport[];
}

/** Writes a gazetteer file. Regions are numbered in order of first use. */
export function encodeGazetteer(input: EncodeInput): string {
  const lines: string[] = [`${GAZETTEER_MAGIC}\t${cleanField(input.generated)}`];
  const used = new Set<string>([...input.cities.map((c) => c.countryCode), ...input.airports.map((a) => a.countryCode)]);
  for (const code of [...used].sort()) {
    lines.push(`C\t${cleanField(code)}\t${cleanField(input.countries.get(code) ?? code)}`);
  }
  const regionIndex = new Map<string, number>();
  const regionLines: string[] = [];
  const cityLines: string[] = [];
  for (const city of input.cities) {
    let region = '';
    if (city.region !== '') {
      const key = `${city.countryCode}\t${city.region}`;
      let index = regionIndex.get(key);
      if (index === undefined) {
        index = regionIndex.size;
        regionIndex.set(key, index);
        regionLines.push(`R\t${index}\t${cleanField(city.countryCode)}\t${cleanField(city.region)}`);
      }
      region = String(index);
    }
    cityLines.push(
      [
        'P',
        city.id.replace(/^g/, ''),
        cleanField(city.name),
        city.altNames.map(cleanField).filter((name) => name !== '').join('|'),
        cleanField(city.countryCode),
        region,
        coord(city.latDeg),
        coord(city.lonDeg),
        String(Math.max(0, Math.round(city.population))),
        RANK_CODE[city.rank],
      ].join('\t'),
    );
  }
  lines.push(...regionLines, ...cityLines);
  for (const airport of input.airports) {
    lines.push(
      [
        'A',
        cleanField(airport.id.replace(/^a/, '')),
        cleanField(airport.icao),
        cleanField(airport.iata),
        cleanField(airport.name),
        cleanField(airport.municipality),
        cleanField(airport.countryCode),
        coord(airport.latDeg),
        coord(airport.lonDeg),
        airport.size === 'large' ? 'L' : 'M',
      ].join('\t'),
    );
  }
  return `${lines.join('\n')}\n`;
}

function finiteInt(text: string | undefined, line: number): number {
  const value = Number(text);
  if (text === undefined || text === '' || !Number.isInteger(value)) {
    throw new Error(`gazetteer line ${line}: expected an integer, got "${text ?? ''}"`);
  }
  return value;
}

function latLon(latText: string | undefined, lonText: string | undefined, line: number): [number, number] {
  const lat = finiteInt(latText, line) / COORD_SCALE;
  const lon = finiteInt(lonText, line) / COORD_SCALE;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error(`gazetteer line ${line}: coordinates out of range`);
  }
  return [lat, lon];
}

/** Reads a gazetteer file; throws on anything malformed (the files are generated, not typed). */
export function decodeGazetteer(text: string): GazetteerData {
  const lines = text.split('\n');
  const header = lines[0]?.split('\t') ?? [];
  if (header[0] !== GAZETTEER_MAGIC) {
    throw new Error('not a gazetteer file');
  }
  const countries = new Map<string, string>();
  const regions: string[] = [];
  const cities: GazetteerCity[] = [];
  const airports: GazetteerAirport[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') {
      continue;
    }
    const f = line.split('\t');
    switch (f[0]) {
      case 'C':
        countries.set(f[1], f[2] ?? f[1]);
        break;
      case 'R':
        regions[finiteInt(f[1], i + 1)] = f[3] ?? '';
        break;
      case 'P': {
        const [lat, lon] = latLon(f[6], f[7], i + 1);
        const rank = RANK_BY_CODE[f[9]];
        if (rank === undefined || !f[2]) {
          throw new Error(`gazetteer line ${i + 1}: bad place record`);
        }
        cities.push({
          kind: 'city',
          id: `g${f[1]}`,
          name: f[2],
          altNames: f[3] ? f[3].split('|') : [],
          countryCode: f[4],
          country: countries.get(f[4]) ?? f[4],
          region: f[5] ? (regions[finiteInt(f[5], i + 1)] ?? '') : '',
          latDeg: lat,
          lonDeg: lon,
          population: finiteInt(f[8], i + 1),
          rank,
        });
        break;
      }
      case 'A': {
        const [lat, lon] = latLon(f[7], f[8], i + 1);
        if (!f[4]) {
          throw new Error(`gazetteer line ${i + 1}: bad airport record`);
        }
        airports.push({
          kind: 'airport',
          id: `a${f[1]}`,
          icao: f[2] ?? '',
          iata: f[3] ?? '',
          name: f[4],
          municipality: f[5] ?? '',
          countryCode: f[6],
          country: countries.get(f[6]) ?? f[6],
          latDeg: lat,
          lonDeg: lon,
          size: f[9] === 'L' ? 'large' : 'medium',
        });
        break;
      }
      default:
        throw new Error(`gazetteer line ${i + 1}: unknown record type "${f[0]}"`);
    }
  }
  return { generated: header[1] ?? '', cities, airports };
}
