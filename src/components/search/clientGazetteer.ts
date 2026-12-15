/**
 * The browser's gazetteer: GeoNames cities15000 and OurAirports airports from
 * public/data/gazetteer.txt (about 1.1 MB compressed), fetched once on first need, plus our 50
 * landmarks. Serves the search box's type-ahead (no network per keystroke) and the HUD's place
 * name and the maps (nearest-place indexes; no network at all once loaded).
 *
 * The type-ahead index folds every name once; it is built on the first search, not at load, so
 * flying with only the HUD costs just the nearest-place grids.
 */
import { decodeGazetteer } from '@/data/gazetteer/format';
import { GAZETTEER_BUILD } from '@/data/gazetteer/generated';
import { LANDMARK_PLACES } from '@/data/gazetteer/landmarkPlaces';
import { GazetteerIndex } from '@/data/gazetteer/search';
import type { GazetteerAirport, GazetteerCity, GazetteerData } from '@/data/gazetteer/types';
import { PlaceIndex } from '@/engine/world/places';
import { createLazyResource, useLazyResource, type ResourceStatus } from './lazyResource';

export interface ClientGazetteer {
  data: GazetteerData;
  cities: PlaceIndex<GazetteerCity>;
  airports: PlaceIndex<GazetteerAirport>;
  /** The type-ahead index (landmarks, cities, airports), built on first call. */
  searchIndex(): GazetteerIndex;
}

export function buildClientGazetteer(data: GazetteerData): ClientGazetteer {
  let index: GazetteerIndex | null = null;
  return {
    data,
    cities: new PlaceIndex(data.cities, 1),
    airports: new PlaceIndex(data.airports, 1),
    searchIndex() {
      index ??= new GazetteerIndex([...LANDMARK_PLACES, ...data.cities, ...data.airports]);
      return index;
    },
  };
}

export const clientGazetteer = createLazyResource(async () => {
  const response = await fetch(GAZETTEER_BUILD.client.url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return buildClientGazetteer(decodeGazetteer(await response.text()));
});

/** The client gazetteer for a component; starts loading it when `load` is true. */
export function useClientGazetteer(load = true): { status: ResourceStatus; gazetteer: ClientGazetteer | null; retry: () => void } {
  const { status, value, retry } = useLazyResource(clientGazetteer, load);
  return { status, gazetteer: value, retry };
}
