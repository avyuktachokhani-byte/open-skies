/**
 * Checks the 50 landmark coordinates against independent open data (rerunnable).
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/verify-landmarks.ts [id ...] [--json <file>]
 *
 * For every landmark (or the ids named) it
 *   1. geocodes the landmark by name with OpenStreetMap Nominatim and with Photon (komoot),
 *      one request per second at most, with the project's User-Agent, every answer cached on
 *      disk, so a rerun makes no request at all;
 *   2. finds the OpenStreetMap feature itself in the OpenFreeMap vector tiles (zoom 14, the
 *      tiles the game streams): named points (poi, mountain_peak, place, water_name,
 *      transportation_name) and named areas (park, landuse, landcover), matched by name;
 *   3. reports the distance from the coordinate in src/data/landmarks.ts to each of them, and
 *      whether the coordinate lies on an OpenStreetMap building;
 *   4. compares the result with the verification record (src/data/landmarkVerification.ts):
 *      a landmark whose record is missing, whose recorded coordinate is not the one in use, or
 *      whose fresh measurements moved by more than 50 m from the recorded ones is reported, and
 *      the exit code is 1.
 *
 * The cache lives in $OPEN_SKIES_VERIFY_CACHE (default: <os tmpdir>/open-skies-verify). Node's
 * fetch needs NODE_USE_ENV_PROXY=1 behind an HTTPS proxy. `--json <file>` also writes every
 * measurement as JSON (the raw evidence behind the record).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { LANDMARKS, type Landmark } from '../src/data/landmarks';
import { LANDMARK_VERIFICATION, type GeoMatch } from '../src/data/landmarkVerification';
import { OPENFREEMAP_TILEJSON_URL, parseTileJson } from '../src/engine/world/buildings/tileSource';

const USER_AGENT = 'OpenSkies/0.1 (open-source flight simulator)';
const CACHE = process.env.OPEN_SKIES_VERIFY_CACHE ?? join(tmpdir(), 'open-skies-verify');
const MIN_REQUEST_INTERVAL_MS = 1100;
const ZOOM = 14;
const TILES = 2 ** ZOOM;
const RAD = Math.PI / 180;
/** Fresh measurements further than this from the recorded ones are reported, metres. */
const DRIFT_M = 50;

/**
 * What to ask the geocoders, and how the OpenStreetMap feature is named in the tiles. The
 * owner's names ("Manhattan / Empire State Building") are written for people; these are the
 * names the map data uses.
 */
const SEARCH: Record<string, { query: string; osmName: RegExp; radiusM?: number }> = {
  'empire-state-building': { query: 'Empire State Building, New York', osmName: /^Empire State Building$/i },
  'statue-of-liberty': { query: 'Statue of Liberty, New York', osmName: /^Statue of Liberty/i },
  'golden-gate-bridge': { query: 'Golden Gate Bridge, San Francisco', osmName: /^Golden Gate Bridge$/i },
  'grand-canyon': { query: 'Grand Canyon, Arizona', osmName: /^Grand Canyon/i, radiusM: 6000 },
  'hollywood-sign': { query: 'Hollywood Sign, Los Angeles', osmName: /^Hollywood Sign$/i },
  'las-vegas-strip': { query: 'Las Vegas Strip', osmName: /^Las Vegas (Strip|Boulevard)/i, radiusM: 2500 },
  'niagara-falls': { query: 'Horseshoe Falls, Niagara', osmName: /(Horseshoe Falls|American Falls|Niagara Falls)/i, radiusM: 2000 },
  'cn-tower': { query: 'CN Tower, Toronto', osmName: /^CN Tower/i },
  'chichen-itza': { query: 'Chichén Itzá', osmName: /(Castillo|Kukulk|Chich[eé]n)/i },
  'christ-the-redeemer': { query: 'Christ the Redeemer, Rio de Janeiro', osmName: /(Cristo Redentor|Christ the Redeemer)/i },
  'machu-picchu': { query: 'Machu Picchu', osmName: /Machu Picchu/i, radiusM: 2000 },
  'iguazu-falls': { query: 'Garganta del Diablo, Iguazú', osmName: /(Garganta del Diablo|Devil|Iguaz)/i, radiusM: 3000 },
  'eiffel-tower': { query: 'Tour Eiffel, Paris', osmName: /^(Tour Eiffel|Eiffel Tower)$/i },
  'big-ben-westminster': { query: 'Elizabeth Tower, London', osmName: /(Big Ben|Elizabeth Tower)/i },
  'tower-bridge': { query: 'Tower Bridge, London', osmName: /^Tower Bridge$/i },
  stonehenge: { query: 'Stonehenge, Wiltshire', osmName: /^Stonehenge$/i },
  'mont-saint-michel': { query: 'Mont-Saint-Michel abbey', osmName: /(Abbaye du Mont-Saint-Michel|^Mont-Saint-Michel$|^Le Mont-Saint-Michel$)/i },
  colosseum: { query: 'Colosseo, Roma', osmName: /^(Colosseo|Colosseum)/i },
  'st-peters-basilica': { query: 'Basilica di San Pietro, Vatican', osmName: /(Basilica (Papale )?di San Pietro|St\.? Peter's Basilica)/i },
  'leaning-tower-of-pisa': { query: 'Torre di Pisa', osmName: /(Torre (pendente )?di Pisa|Leaning Tower|Campanile)/i },
  'venice-st-marks': { query: 'Piazza San Marco, Venezia', osmName: /(Piazza San Marco|Basilica di San Marco|Campanile di San Marco)/i },
  'sagrada-familia': { query: 'Sagrada Família, Barcelona', osmName: /Sagrada Fam/i },
  acropolis: { query: 'Acropolis of Athens', osmName: /(Ακρόπολη|Acropolis|Parthenon|Παρθεν)/i },
  'santorini-oia': { query: 'Oia, Santorini', osmName: /^(Oia|Οία)$/i, radiusM: 2000 },
  'brandenburg-gate': { query: 'Brandenburger Tor, Berlin', osmName: /^(Brandenburger Tor|Brandenburg Gate)$/i },
  'neuschwanstein-castle': { query: 'Schloss Neuschwanstein', osmName: /Neuschwanstein/i },
  matterhorn: { query: 'Matterhorn', osmName: /^(Matterhorn|Monte Cervino|Mont Cervin)/i },
  'st-basils-red-square': { query: "Saint Basil's Cathedral, Moscow", osmName: /(Покровский собор|Saint Basil|St\.? Basil|Храм Василия Блаженного)/i },
  'hagia-sophia': { query: 'Hagia Sophia, Istanbul', osmName: /(Ayasofya|Hagia Sophia)/i },
  'pyramids-of-giza': { query: 'Great Pyramid of Giza', osmName: /(Khufu|Great Pyramid|هرم خوفو|Cheops)/i },
  petra: { query: 'Al-Khazneh, Petra', osmName: /(Khazneh|Treasury|الخزنة|Petra|البتراء)/i, radiusM: 2500 },
  'jerusalem-old-city': { query: 'Old City, Jerusalem', osmName: /(Old City|העיר העתיקה|البلدة القديمة)/i, radiusM: 1500 },
  'burj-khalifa': { query: 'Burj Khalifa, Dubai', osmName: /(Burj Khalifa|برج خليفة)/i },
  'palm-jumeirah': { query: 'Palm Jumeirah, Dubai', osmName: /(Palm Jumeirah|نخلة جميرا)/i, radiusM: 4000 },
  'table-mountain': { query: "Maclear's Beacon, Table Mountain", osmName: /(Maclear|Table Mountain)/i, radiusM: 2500 },
  'victoria-falls': { query: 'Victoria Falls waterfall, Zambezi', osmName: /(Victoria Falls|Mosi-oa-Tunya)/i, radiusM: 2500 },
  'taj-mahal': { query: 'Taj Mahal, Agra', osmName: /^Taj Mahal$/i },
  'gateway-of-india': { query: 'Gateway of India, Mumbai', osmName: /Gateway of India/i },
  'mount-everest': { query: 'Mount Everest', osmName: /(Everest|Sagarmatha|Chomolungma|珠穆朗玛|सगरमाथा)/i },
  'great-wall-mutianyu': { query: 'Mutianyu Great Wall', osmName: /(慕田峪|Mutianyu)/i, radiusM: 2500 },
  'forbidden-city': { query: 'Forbidden City, Beijing', osmName: /(故宫|Forbidden City|Palace Museum|紫禁城)/i, radiusM: 1500 },
  'shanghai-bund': { query: 'Oriental Pearl Tower, Shanghai', osmName: /(东方明珠|Oriental Pearl)/i },
  'victoria-harbour': { query: 'Victoria Harbour, Hong Kong', osmName: /(Victoria Harbour|維多利亞港|维多利亚港)/i, radiusM: 3000 },
  'mount-fuji': { query: 'Mount Fuji', osmName: /(富士山|Mount Fuji|Fujisan|剣ヶ峰)/i },
  'tokyo-tower': { query: 'Tokyo Tower', osmName: /(東京タワー|Tokyo Tower)/i },
  'angkor-wat': { query: 'Angkor Wat, Siem Reap', osmName: /(Angkor Wat|អង្គរវត្ត)/i, radiusM: 1500 },
  'marina-bay-sands': { query: 'Marina Bay Sands, Singapore', osmName: /Marina Bay Sands/i },
  'petronas-towers': { query: 'Petronas Twin Towers, Kuala Lumpur', osmName: /Petronas/i },
  'sydney-opera-house': { query: 'Sydney Opera House', osmName: /^Sydney Opera House$/i },
  uluru: { query: 'Uluru, Northern Territory', osmName: /(Uluru|Ayers Rock)/i, radiusM: 3000 },
};

// ---------------------------------------------------------------------------------------------
// Network, politely

let lastRequestAt = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One request at a time, at most one per MIN_REQUEST_INTERVAL_MS. A connection that drops
 * before an answer (photon.komoot.io resets most TLS handshakes through this machine's proxy)
 * is retried up to MAX_ATTEMPTS times, waiting longer each time. A "slow down" answer (429,
 * 503, or Nominatim's 629 "bandwidth limit exceeded") is retried after a long pause; any other
 * HTTP error is an answer and is not asked again.
 */
const MAX_ATTEMPTS = 10;
const SLOW_DOWN = new Set([429, 503, 629]);
const SLOW_DOWN_PAUSE_MS = 30_000;

async function politeFetch(url: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    let status = 0;
    try {
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' } });
      status = response.status;
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS) throw error;
      if (SLOW_DOWN.has(status)) {
        process.stderr.write(`HTTP ${status} from ${new URL(url).host}: pausing ${(SLOW_DOWN_PAUSE_MS * attempt) / 1000} s\n`);
        await sleep(SLOW_DOWN_PAUSE_MS * attempt);
        continue;
      }
      // Any other HTTP error status is an answer: do not ask again.
      if (status !== 0) throw error;
      await sleep(Math.min(1500 * attempt, 8000));
    }
  }
}

async function cached(name: string, url: string): Promise<Uint8Array> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, name);
  if (!existsSync(file)) writeFileSync(file, await politeFetch(url));
  return new Uint8Array(readFileSync(file));
}

async function cachedJson(name: string, url: string): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await cached(name, url))) as unknown;
}

// ---------------------------------------------------------------------------------------------
// Geometry

/** Great-circle distance, metres (spherical; good to 0.3 % here). */
export function distanceM(latA: number, lonA: number, latB: number, lonB: number): number {
  const dLat = (latB - latA) * RAD;
  const dLon = (lonB - lonA) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(latA * RAD) * Math.cos(latB * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const tileX = (lonDeg: number) => ((lonDeg + 180) / 360) * TILES;
const tileY = (latDeg: number) => ((1 - Math.log(Math.tan(latDeg * RAD) + 1 / Math.cos(latDeg * RAD)) / Math.PI) / 2) * TILES;
const tileLon = (x: number) => (x / TILES) * 360 - 180;
const tileLat = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILES))) / RAD;

type Ring = [number, number][]; // [lat, lon]

function ringCentroid(ring: Ring): [number, number] {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const [y0, x0] = ring[i];
    const [y1, x1] = ring[(i + 1) % ring.length];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(area) < 1e-18) return ring[0];
  return [cy / (3 * area), cx / (3 * area)];
}

function insideRing(ring: Ring, lat: number, lon: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a ring's boundary, metres (local plane). */
function distanceToRingM(ring: Ring, lat: number, lon: number): number {
  const mLat = 111_132;
  const mLon = 111_320 * Math.cos(lat * RAD);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length; i++) {
    const ax = (ring[i][1] - lon) * mLon;
    const ay = (ring[i][0] - lat) * mLat;
    const b = ring[(i + 1) % ring.length];
    const bx = (b[1] - lon) * mLon;
    const by = (b[0] - lat) * mLat;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Sources

interface Found {
  service: 'nominatim' | 'photon' | 'osm-tiles';
  name: string;
  /** What kind of feature (OSM key=value, or tile layer/class). */
  what: string;
  latDeg: number;
  lonDeg: number;
  distanceM: number;
}

function num(value: unknown): number {
  return typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : Number.NaN;
}

async function nominatim(landmark: Landmark, query: string): Promise<Found[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
  const json = await cachedJson(`nominatim-${landmark.id}.json`, url);
  if (!Array.isArray(json)) return [];
  return json.map((r: Record<string, unknown>) => {
    const lat = num(r.lat);
    const lon = num(r.lon);
    return {
      service: 'nominatim' as const,
      name: String(r.display_name ?? r.name ?? '').slice(0, 80),
      what: `${String(r.category ?? r.class)}=${String(r.type)}`,
      latDeg: lat,
      lonDeg: lon,
      distanceM: distanceM(landmark.latDeg, landmark.lonDeg, lat, lon),
    };
  });
}

async function photon(landmark: Landmark, query: string): Promise<Found[]> {
  const url = `https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(query)}`;
  const json = (await cachedJson(`photon-${landmark.id}.json`, url)) as { features?: unknown[] };
  return (json.features ?? []).map((f) => {
    const feature = f as { geometry: { coordinates: [number, number] }; properties: Record<string, unknown> };
    const [lon, lat] = feature.geometry.coordinates;
    const p = feature.properties;
    return {
      service: 'photon' as const,
      name: [p.name, p.city, p.country].filter((v) => typeof v === 'string').join(', ').slice(0, 80),
      what: `${String(p.osm_key)}=${String(p.osm_value)}`,
      latDeg: lat,
      lonDeg: lon,
      distanceM: distanceM(landmark.latDeg, landmark.lonDeg, lat, lon),
    };
  });
}

let tileTemplate: string | null = null;

async function vectorTile(x: number, y: number): Promise<VectorTile> {
  tileTemplate ??= parseTileJson(await cachedJson('openfreemap-tilejson.json', OPENFREEMAP_TILEJSON_URL)).template;
  const url = tileTemplate.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
  return new VectorTile(new PbfReader(await cached(`omt-${ZOOM}-${x}-${y}.pbf`, url)));
}

function tilesAround(lat: number, lon: number, radiusM: number): [number, number][] {
  const dLat = radiusM / 111_132;
  const dLon = radiusM / (111_320 * Math.cos(lat * RAD));
  const x0 = Math.floor(tileX(lon - dLon));
  const x1 = Math.floor(tileX(lon + dLon));
  const y0 = Math.floor(tileY(lat + dLat));
  const y1 = Math.floor(tileY(lat - dLat));
  const out: [number, number][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}

const NAMED_LAYERS = ['poi', 'mountain_peak', 'place', 'water_name', 'transportation_name', 'park', 'landuse', 'landcover', 'aerodrome_label'];

interface TileFeature {
  layer: string;
  props: Record<string, unknown>;
  rings: Ring[];
  type: number;
}

async function tileFeatures(lat: number, lon: number, radiusM: number, layers: readonly string[]): Promise<TileFeature[]> {
  const out: TileFeature[] = [];
  for (const [x, y] of tilesAround(lat, lon, radiusM)) {
    const tile = await vectorTile(x, y);
    for (const name of layers) {
      const layer = tile.layers[name];
      if (layer === undefined) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const rings = f.loadGeometry().map((ring) => ring.map((p): [number, number] => [tileLat(y + p.y / f.extent), tileLon(x + p.x / f.extent)]));
        out.push({ layer: name, props: f.properties as Record<string, unknown>, rings, type: f.type });
      }
    }
  }
  return out;
}

function featureNames(props: Record<string, unknown>): string[] {
  return ['name', 'name:en', 'name_en', 'name:latin', 'name_int'].map((k) => props[k]).filter((v): v is string => typeof v === 'string');
}

async function osmFeatures(landmark: Landmark, osmName: RegExp, radiusM: number): Promise<Found[]> {
  const found: Found[] = [];
  for (const f of await tileFeatures(landmark.latDeg, landmark.lonDeg, radiusM, NAMED_LAYERS)) {
    const names = featureNames(f.props);
    const name = names.find((n) => osmName.test(n));
    if (name === undefined) continue;
    let lat: number;
    let lon: number;
    if (f.type === 1) {
      [lat, lon] = f.rings[0][0];
    } else if (f.type === 3) {
      [lat, lon] = ringCentroid(f.rings[0]);
    } else {
      // A line (a bridge's road, a wall): its point nearest to the coordinate.
      const points = f.rings.flat();
      [lat, lon] = points.reduce((best, p) =>
        distanceM(landmark.latDeg, landmark.lonDeg, p[0], p[1]) < distanceM(landmark.latDeg, landmark.lonDeg, best[0], best[1]) ? p : best,
      );
    }
    const d = distanceM(landmark.latDeg, landmark.lonDeg, lat, lon);
    if (d > radiusM) continue;
    const kind = typeof f.props.class === 'string' ? `/${f.props.class}${typeof f.props.subclass === 'string' ? `/${f.props.subclass}` : ''}` : '';
    found.push({ service: 'osm-tiles', name, what: `${f.layer}${kind}${f.type === 3 ? ' (area centroid)' : f.type === 2 ? ' (nearest point of line)' : ''}`, latDeg: lat, lonDeg: lon, distanceM: d });
  }
  // One per name and kind: the nearest (areas are clipped into pieces at tile borders).
  const best = new Map<string, Found>();
  for (const f of found) {
    const key = `${f.name}|${f.what}`;
    const prev = best.get(key);
    if (prev === undefined || f.distanceM < prev.distanceM) best.set(key, f);
  }
  return [...best.values()].sort((a, b) => a.distanceM - b.distanceM);
}

interface BuildingCheck {
  /** The coordinate lies inside a building footprint. */
  inside: boolean;
  /** render_height of that building, or of the nearest one. */
  heightM: number | null;
  /** Distance to the nearest footprint edge, metres (0 inside). */
  distanceM: number;
}

async function buildingAt(landmark: Landmark): Promise<BuildingCheck | null> {
  let best: BuildingCheck | null = null;
  for (const f of await tileFeatures(landmark.latDeg, landmark.lonDeg, 300, ['building'])) {
    if (f.type !== 3) continue;
    const outer = f.rings[0];
    const h = typeof f.props.render_height === 'number' ? f.props.render_height : null;
    if (insideRing(outer, landmark.latDeg, landmark.lonDeg)) {
      if (best === null || !best.inside || (h ?? 0) > (best.heightM ?? 0)) best = { inside: true, heightM: h, distanceM: 0 };
      continue;
    }
    const d = distanceToRingM(outer, landmark.latDeg, landmark.lonDeg);
    if (best === null || (!best.inside && d < best.distanceM)) best = { inside: false, heightM: h, distanceM: d };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------

interface Report {
  id: string;
  given: { latDeg: number; lonDeg: number };
  nominatim: Found[];
  photon: Found[];
  osm: Found[];
  building: BuildingCheck | null;
}

function nearest(list: readonly Found[]): Found | undefined {
  return [...list].sort((a, b) => a.distanceM - b.distanceM)[0];
}

function fmt(f: Found | GeoMatch | undefined): string {
  return f === undefined ? '-' : `${f.distanceM.toFixed(0).padStart(5)} m ${f.name.slice(0, 38)}`;
}

/** Problems of one landmark against its verification record. */
function recordProblems(landmark: Landmark, report: Report): string[] {
  const record = LANDMARK_VERIFICATION[landmark.id];
  if (record === undefined) return ['no verification record'];
  const problems: string[] = [];
  const used = record.fixed ?? record.given;
  if (Math.abs(used.latDeg - landmark.latDeg) > 1e-9 || Math.abs(used.lonDeg - landmark.lonDeg) > 1e-9) {
    problems.push('the coordinate in use is not the one the record verified');
  }
  const pairs: [string, GeoMatch | null, Found | undefined][] = [
    ['nominatim', record.nominatim, report.nominatim[0]],
    ['photon', record.photon, report.photon[0]],
    ['osm', record.osm, report.osm.find((f) => f.name === record.osm?.name) ?? report.osm[0]],
  ];
  for (const [what, recorded, fresh] of pairs) {
    if (recorded === null || fresh === undefined) {
      if ((recorded === null) !== (fresh === undefined)) problems.push(`${what}: ${recorded === null ? 'now found' : 'no longer found'}`);
      continue;
    }
    const moved = distanceM(recorded.latDeg, recorded.lonDeg, fresh.latDeg, fresh.lonDeg);
    if (moved > DRIFT_M) problems.push(`${what}: result moved ${moved.toFixed(0)} m since it was recorded`);
  }
  return problems;
}

async function main(argv: string[]): Promise<void> {
  let jsonOut: string | null = null;
  const ids: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') jsonOut = argv[++i] ?? null;
    else ids.push(argv[i]);
  }
  const list = ids.length > 0 ? LANDMARKS.filter((l) => ids.includes(l.id)) : LANDMARKS;
  const reports: Report[] = [];
  let failures = 0;
  for (const landmark of list) {
    const search = SEARCH[landmark.id];
    if (search === undefined) throw new Error(`no search terms for ${landmark.id}`);
    const report: Report = {
      id: landmark.id,
      given: { latDeg: landmark.latDeg, lonDeg: landmark.lonDeg },
      nominatim: await nominatim(landmark, search.query),
      photon: await photon(landmark, search.query),
      osm: await osmFeatures(landmark, search.osmName, search.radiusM ?? 1000),
      building: await buildingAt(landmark),
    };
    reports.push(report);
    const problems = recordProblems(landmark, report);
    failures += problems.length > 0 ? 1 : 0;
    const b = report.building;
    process.stdout.write(
      `${landmark.id.padEnd(24)} nominatim ${fmt(report.nominatim[0])} | photon ${fmt(report.photon[0])} | osm ${fmt(nearest(report.osm))} | ` +
        `${b === null ? 'no building' : b.inside ? `on a building (${b.heightM ?? '?'} m)` : `building ${b.distanceM.toFixed(0)} m away`}` +
        `${problems.length > 0 ? `\n    RECORD: ${problems.join('; ')}` : ''}\n`,
    );
  }
  if (jsonOut !== null) writeFileSync(jsonOut, `${JSON.stringify(reports, null, 1)}\n`);
  process.stdout.write(`${list.length} landmarks checked, ${failures} with record problems\n`);
  if (failures > 0) process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
