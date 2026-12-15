/**
 * The world-map data in the browser: public/data/world-map.json (Natural Earth 1:50m, about
 * 0.2 MB compressed) fetched once on first need, turned into Path2D outlines in world
 * coordinates (./projection.ts) that every map view draws with a canvas transform.
 */
import { createLazyResource, useLazyResource, type ResourceStatus } from '@/components/search/lazyResource';
import { GAZETTEER_BUILD } from '@/data/gazetteer/generated';
import { decodeWorldMap, type DegreeLine, type WorldMapData } from './mapDataFormat';
import { latToY, lonToX } from './projection';

export interface MapLabel {
  name: string;
  x: number;
  y: number;
  latDeg: number;
  lonDeg: number;
}

export interface PreparedMap {
  data: WorldMapData;
  /** Land, closed rings (fill, and stroke for the coastline). */
  land: Path2D;
  /** Large lakes, closed rings. */
  lakes: Path2D;
  /** Land borders between countries. */
  borders: Path2D;
  cities: (MapLabel & { rank: number; capital: boolean })[];
  countries: (MapLabel & { minZoom: number })[];
}

function appendLines(path: Path2D, lines: readonly DegreeLine[], close: boolean): void {
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i += 2) {
      const x = lonToX(line[i]);
      const y = latToY(line[i + 1]);
      if (i === 0) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }
    if (close) {
      path.closePath();
    }
  }
}

export function prepareMap(data: WorldMapData): PreparedMap {
  const land = new Path2D();
  const lakes = new Path2D();
  const borders = new Path2D();
  appendLines(land, data.land, true);
  appendLines(lakes, data.lakes, true);
  appendLines(borders, data.borders, false);
  return {
    data,
    land,
    lakes,
    borders,
    cities: data.cities.map((city) => ({ ...city, x: lonToX(city.lonDeg), y: latToY(city.latDeg) })),
    countries: data.countries.map((country) => ({ ...country, x: lonToX(country.lonDeg), y: latToY(country.latDeg) })),
  };
}

export const worldMapData = createLazyResource(async () => {
  const response = await fetch(GAZETTEER_BUILD.worldMap.url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return prepareMap(decodeWorldMap(await response.json()));
});

export function useWorldMapData(load = true): { status: ResourceStatus; map: PreparedMap | null; retry: () => void } {
  const { status, value, retry } = useLazyResource(worldMapData, load);
  return { status, map: value, retry };
}
