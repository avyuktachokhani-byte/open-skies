/**
 * The server's gazetteer: GeoNames cities5000 and OurAirports large / medium airports (bundled
 * with the route as src/data/gazetteer/serverData.ts) plus our 50 landmarks, decoded and indexed
 * once per process on first use (about 0.3 s), then kept.
 */
import { gunzipSync } from 'node:zlib';
import { decodeGazetteer } from '@/data/gazetteer/format';
import { LANDMARK_PLACES } from '@/data/gazetteer/landmarkPlaces';
import { GazetteerIndex } from '@/data/gazetteer/search';
import { SERVER_GAZETTEER_GZIP_BASE64 } from '@/data/gazetteer/serverData';
import type { GazetteerData } from '@/data/gazetteer/types';

export function decodeServerGazetteer(base64: string = SERVER_GAZETTEER_GZIP_BASE64): GazetteerData {
  return decodeGazetteer(gunzipSync(Buffer.from(base64, 'base64')).toString('utf8'));
}

export function buildIndex(data: GazetteerData): GazetteerIndex {
  return new GazetteerIndex([...LANDMARK_PLACES, ...data.cities, ...data.airports]);
}

const GLOBAL_KEY = Symbol.for('open-skies.geocode.index');

/** The index of this process, built on first use. */
export function serverGazetteerIndex(): GazetteerIndex {
  const holder = globalThis as { [GLOBAL_KEY]?: GazetteerIndex };
  holder[GLOBAL_KEY] ??= buildIndex(decodeServerGazetteer());
  return holder[GLOBAL_KEY];
}
