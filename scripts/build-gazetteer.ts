/**
 * Builds our gazetteer and world-map data from open sources (brief, Architecture 8):
 *
 *   GeoNames cities5000 / cities15000, countryInfo, admin1CodesASCII   CC BY 4.0
 *   OurAirports airports.csv (large and medium airports)               public domain
 *   Natural Earth 1:50m land, lakes, borders, populated places,
 *   country label points                                               public domain
 *
 * Writes
 *   src/data/gazetteer/serverData.ts   cities5000 + airports, gzip + base64, bundled with /api/geocode
 *   public/data/gazetteer.txt          cities15000 + airports, lazy-loaded by the browser
 *   public/data/world-map.json         Natural Earth layers for the minimap and the world map
 *   src/data/gazetteer/generated.ts    sizes, counts, dates and content hashes of the above
 *
 * Usage: npm run build:gazetteer [-- --refresh] [-- --cache <dir>]
 * Downloads are cached (default node_modules/.cache/open-skies-gazetteer); --refresh fetches
 * them again. Node's fetch honours HTTPS_PROXY only with NODE_USE_ENV_PROXY=1 (set by the npm
 * script).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync, inflateRawSync } from 'node:zlib';
import { encodeLine, WORLD_MAP_VERSION, type MapCityRecord, type MapCountryRecord, type WorldMapFile } from '../src/components/map/mapDataFormat';
import { encodeGazetteer } from '../src/data/gazetteer/format';
import { foldName, isLatinName } from '../src/data/gazetteer/normalize';
import type { CityRank, GazetteerAirport, GazetteerCity } from '../src/data/gazetteer/types';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const USER_AGENT = 'OpenSkies/0.1 (open-source flight simulator)';

const GEONAMES = 'https://download.geonames.org/export/dump';
const OURAIRPORTS = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';

/** Alternative names are kept for cities at least this big (server, client). */
const ALT_NAME_MIN_POPULATION = { server: 100_000, client: 300_000 };
/** Feature codes left out: historical, abandoned, destroyed places and "religious populated places". */
const SKIPPED_FEATURE_CODES = new Set(['PPLH', 'PPLQ', 'PPLW', 'PPLCH', 'PPLR']);
/** Map geometry precision: 1/100 degree (about 1.1 km), finer than the 1:50m source. */
const MAP_SCALE = 100;

interface Args {
  refresh: boolean;
  cacheDir: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { refresh: false, cacheDir: join(ROOT, 'node_modules/.cache/open-skies-gazetteer') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--refresh') {
      args.refresh = true;
    } else if (argv[i] === '--cache' && argv[i + 1]) {
      args.cacheDir = resolve(argv[++i]);
    } else {
      throw new Error(`unknown argument ${argv[i]}`);
    }
  }
  return args;
}

async function download(url: string, args: Args): Promise<Buffer> {
  mkdirSync(args.cacheDir, { recursive: true });
  const file = join(args.cacheDir, url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9.-]+/g, '_'));
  if (!args.refresh && existsSync(file)) {
    return readFileSync(file);
  }
  process.stdout.write(`download ${url} ... `);
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  writeFileSync(file, body);
  process.stdout.write(`${(body.length / 1e6).toFixed(1)} MB\n`);
  return body;
}

/** Reads one entry of a zip archive (stored or deflated), through the central directory. */
function unzipEntry(zip: Buffer, name: string): Buffer {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('zip: no end of central directory');
  }
  const entries = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) {
      throw new Error('zip: bad central directory');
    }
    const method = zip.readUInt16LE(at + 10);
    const compressedSize = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const localHeader = zip.readUInt32LE(at + 42);
    const entryName = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (entryName === name) {
      const localNameLength = zip.readUInt16LE(localHeader + 26);
      const localExtraLength = zip.readUInt16LE(localHeader + 28);
      const start = localHeader + 30 + localNameLength + localExtraLength;
      const data = zip.subarray(start, start + compressedSize);
      if (method === 0) {
        return Buffer.from(data);
      }
      if (method === 8) {
        return inflateRawSync(data);
      }
      throw new Error(`zip: unsupported method ${method}`);
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`zip: no entry ${name}`);
}

/** RFC 4180 CSV (quoted fields, doubled quotes, commas and newlines inside quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function countryNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || line.trim() === '') {
      continue;
    }
    const f = line.split('\t');
    names.set(f[0], f[4]);
  }
  // OurAirports' code for Kosovo.
  names.set('XK', names.get('XK') ?? 'Kosovo');
  return names;
}

function regionNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of text.split('\n')) {
    const f = line.split('\t');
    if (f.length >= 2) {
      names.set(f[0], f[1]);
    }
  }
  return names;
}

function cityRank(featureCode: string): CityRank {
  if (featureCode === 'PPLC') return 'capital';
  if (featureCode === 'PPLA' || featureCode === 'PPLA2') return 'admin';
  if (featureCode === 'PPLX') return 'section';
  return 'town';
}

/**
 * Latin-script alternative names worth matching on: exonyms such as "Cologne" for Köln or
 * "Lisbon" for Lisboa. Left out: codes, romanisations written in lower case ("ba li"), and
 * spellings that begin like the name itself ("Parigi", "Parijs"), which typing the name's first
 * letters finds anyway.
 */
function alternativeNames(name: string, asciiName: string, alternates: string, withAlternates: boolean): string[] {
  const main = foldName(name);
  const seen = new Set([main]);
  const out: string[] = [];
  const consider = (candidate: string, checkPrefix: boolean) => {
    const folded = foldName(candidate);
    if (folded.length < 3 || seen.has(folded) || (checkPrefix && folded.slice(0, 4) === main.slice(0, 4))) {
      return;
    }
    seen.add(folded);
    out.push(candidate);
  };
  consider(asciiName, false);
  if (withAlternates) {
    for (const candidate of alternates.split(',')) {
      if (
        candidate.length < 4 ||
        candidate.length > 40 ||
        !/^[A-ZÀ-Þ]/.test(candidate) ||
        !isLatinName(candidate) ||
        candidate.startsWith('Lungsod ng')
      ) {
        continue;
      }
      consider(candidate, true);
    }
  }
  return out;
}

function parseCities(
  text: string,
  countries: Map<string, string>,
  regions: Map<string, string>,
  altNameMinPopulation: number,
): GazetteerCity[] {
  const cities: GazetteerCity[] = [];
  for (const line of text.split('\n')) {
    const f = line.split('\t');
    if (f.length < 15 || SKIPPED_FEATURE_CODES.has(f[7])) {
      continue;
    }
    const population = Number(f[14]) || 0;
    const latDeg = Number(f[4]);
    const lonDeg = Number(f[5]);
    if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) {
      continue;
    }
    const region = regions.get(`${f[8]}.${f[10]}`) ?? '';
    cities.push({
      kind: 'city',
      id: `g${f[0]}`,
      name: f[1],
      altNames: alternativeNames(f[1], f[2], f[3], population >= altNameMinPopulation),
      countryCode: f[8],
      country: countries.get(f[8]) ?? f[8],
      region: foldName(region) === foldName(f[1]) ? '' : region,
      latDeg,
      lonDeg,
      population,
      rank: cityRank(f[7]),
    });
  }
  // Biggest first: ties in search ranking and the HUD's nearest place prefer the bigger place.
  cities.sort((a, b) => b.population - a.population || a.id.localeCompare(b.id));
  return cities;
}

function parseAirports(text: string, countries: Map<string, string>): GazetteerAirport[] {
  const rows = parseCsv(text);
  const header = rows[0];
  const col = (name: string) => {
    const index = header.indexOf(name);
    if (index < 0) {
      throw new Error(`airports.csv: no column ${name}`);
    }
    return index;
  };
  const c = {
    ident: col('ident'),
    type: col('type'),
    name: col('name'),
    lat: col('latitude_deg'),
    lon: col('longitude_deg'),
    country: col('iso_country'),
    municipality: col('municipality'),
    icao: col('icao_code'),
    iata: col('iata_code'),
    gps: col('gps_code'),
  };
  const airports: GazetteerAirport[] = [];
  for (const row of rows.slice(1)) {
    const type = row[c.type];
    if (type !== 'large_airport' && type !== 'medium_airport') {
      continue;
    }
    const four = (value: string | undefined) => (value && /^[A-Z]{4}$/.test(value) ? value : '');
    const icao = four(row[c.icao]) || four(row[c.gps]) || four(row[c.ident]);
    const iata = /^[A-Z]{3}$/.test(row[c.iata] ?? '') ? row[c.iata] : '';
    const latDeg = Number(row[c.lat]);
    const lonDeg = Number(row[c.lon]);
    if ((!icao && !iata) || !Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) {
      continue;
    }
    airports.push({
      kind: 'airport',
      id: `a${row[c.ident]}`,
      name: row[c.name],
      icao,
      iata,
      municipality: row[c.municipality] ?? '',
      countryCode: row[c.country],
      country: countries.get(row[c.country]) ?? row[c.country],
      latDeg,
      lonDeg,
      size: type === 'large_airport' ? 'large' : 'medium',
    });
  }
  airports.sort((a, b) => (a.size === b.size ? a.id.localeCompare(b.id) : a.size === 'large' ? -1 : 1));
  return airports;
}

interface GeoJson {
  features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } | null }[];
}

/** The rings (polygons) or lines (line strings) of a GeoJSON layer. */
function geometryLines(json: GeoJson): number[][][] {
  const out: number[][][] = [];
  for (const feature of json.features) {
    const geometry = feature.geometry;
    if (geometry === null) {
      continue;
    }
    const coords = geometry.coordinates as number[][][] & number[][][][];
    switch (geometry.type) {
      case 'Polygon':
        out.push(...(coords as number[][][]));
        break;
      case 'MultiPolygon':
        for (const polygon of coords as unknown as number[][][][]) {
          out.push(...polygon);
        }
        break;
      case 'LineString':
        out.push(coords as unknown as number[][]);
        break;
      case 'MultiLineString':
        out.push(...(coords as number[][][]));
        break;
      default:
        throw new Error(`unexpected geometry ${geometry.type}`);
    }
  }
  return out;
}

function encodeLayer(json: GeoJson, minPoints: number): number[][] {
  return geometryLines(json)
    .map((line) => encodeLine(line, MAP_SCALE, minPoints))
    .filter((line): line is number[] => line !== null);
}

async function buildWorldMap(args: Args, generated: string): Promise<WorldMapFile> {
  const layer = async (name: string) => JSON.parse((await download(`${NATURAL_EARTH}/${name}.geojson`, args)).toString('utf8')) as GeoJson;
  const places = await layer('ne_50m_populated_places_simple');
  const countries = await layer('ne_50m_admin_0_countries');
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const cities: MapCityRecord[] = places.features
    .map((feature): MapCityRecord => {
      const p = feature.properties;
      return [
        String(p.nameascii ?? p.name),
        round(Number(p.latitude)),
        round(Number(p.longitude)),
        Number(p.scalerank),
        Number(p.adm0cap) === 1 ? 1 : 0,
      ];
    })
    .sort((a, b) => a[3] - b[3] || b[4] - a[4] || a[0].localeCompare(b[0]));
  const countryLabels: MapCountryRecord[] = countries.features
    .map((feature): MapCountryRecord => {
      const p = feature.properties;
      return [String(p.NAME_EN ?? p.NAME), round(Number(p.LABEL_Y)), round(Number(p.LABEL_X)), Number(p.MIN_LABEL)];
    })
    .sort((a, b) => a[3] - b[3] || a[0].localeCompare(b[0]));
  return {
    v: WORLD_MAP_VERSION,
    generated,
    scale: MAP_SCALE,
    land: encodeLayer(await layer('ne_50m_land'), 4),
    lakes: encodeLayer(await layer('ne_50m_lakes'), 4),
    borders: encodeLayer(await layer('ne_50m_admin_0_boundary_lines_land'), 2),
    cities,
    countries: countryLabels,
  };
}

function hash(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 12);
}

function write(relativePath: string, content: string): number {
  const file = join(ROOT, relativePath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return Buffer.byteLength(content);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const generated = new Date().toISOString().slice(0, 10);

  const countries = countryNames((await download(`${GEONAMES}/countryInfo.txt`, args)).toString('utf8'));
  const regions = regionNames((await download(`${GEONAMES}/admin1CodesASCII.txt`, args)).toString('utf8'));
  const airports = parseAirports((await download(OURAIRPORTS, args)).toString('utf8'), countries);
  const citiesText = async (name: string) => unzipEntry(await download(`${GEONAMES}/${name}.zip`, args), `${name}.txt`).toString('utf8');
  const serverCities = parseCities(await citiesText('cities5000'), countries, regions, ALT_NAME_MIN_POPULATION.server);
  const clientCities = parseCities(await citiesText('cities15000'), countries, regions, ALT_NAME_MIN_POPULATION.client);

  const serverText = encodeGazetteer({ generated, countries, cities: serverCities, airports });
  const clientText = encodeGazetteer({ generated, countries, cities: clientCities, airports });
  const serverGzip = gzipSync(serverText, { level: 9 });
  const serverModule = [
    '/**',
    ' * GENERATED by scripts/build-gazetteer.ts; do not edit. The server gazetteer (GeoNames cities5000,',
    ' * CC BY 4.0, and OurAirports large and medium airports, public domain) in the text format of',
    ' * ./format.ts, gzip-compressed and base64-encoded. Decoded once by src/server/geocode/serverGazetteer.ts.',
    ' */',
    `export const SERVER_GAZETTEER_GZIP_BASE64 =\n  '${serverGzip.toString('base64')}';`,
    '',
  ].join('\n');
  const serverModuleBytes = write('src/data/gazetteer/serverData.ts', serverModule);
  const clientBytes = write('public/data/gazetteer.txt', clientText);

  const worldMap = await buildWorldMap(args, generated);
  const worldMapJson = JSON.stringify(worldMap);
  const worldMapBytes = write('public/data/world-map.json', worldMapJson);
  const gzipBytes = (content: string) => gzipSync(content, { level: 9 }).length;
  const points = (layer: number[][]) => layer.reduce((sum, line) => sum + line.length / 2, 0);

  const meta = {
    generated,
    server: {
      cities: serverCities.length,
      airports: airports.length,
      textBytes: Buffer.byteLength(serverText),
      gzipBytes: serverGzip.length,
      moduleBytes: serverModuleBytes,
    },
    client: {
      url: `/data/gazetteer.txt?v=${hash(clientText)}`,
      cities: clientCities.length,
      airports: airports.length,
      bytes: clientBytes,
      gzipBytes: gzipBytes(clientText),
    },
    worldMap: {
      url: `/data/world-map.json?v=${hash(worldMapJson)}`,
      bytes: worldMapBytes,
      gzipBytes: gzipBytes(worldMapJson),
      landPoints: points(worldMap.land),
      lakePoints: points(worldMap.lakes),
      borderPoints: points(worldMap.borders),
      cities: worldMap.cities.length,
      countries: worldMap.countries.length,
    },
  };
  write(
    'src/data/gazetteer/generated.ts',
    [
      '/** GENERATED by scripts/build-gazetteer.ts; do not edit. What the data files hold and where the browser loads them from. */',
      `export const GAZETTEER_BUILD = ${JSON.stringify(meta, null, 2)} as const;`,
      '',
    ].join('\n'),
  );
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
