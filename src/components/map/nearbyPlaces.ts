/**
 * Gazetteer places to label on a map around a point, biggest first.
 */
import type { ClientGazetteer } from '@/components/search/clientGazetteer';
import type { LabelPlace } from './drawMap';

/** At most `max` places within `radiusM` of the centre, by population. */
export function nearbyPlaces(gazetteer: ClientGazetteer, centre: { latDeg: number; lonDeg: number }, radiusM: number, max: number): LabelPlace[] {
  const hits = gazetteer.cities.within(centre.latDeg, centre.lonDeg, Math.min(radiusM, 3_000_000));
  hits.sort((a, b) => b.item.population - a.item.population);
  return hits.slice(0, max).map(({ item }) => ({ name: item.name, latDeg: item.latDeg, lonDeg: item.lonDeg, population: item.population }));
}
