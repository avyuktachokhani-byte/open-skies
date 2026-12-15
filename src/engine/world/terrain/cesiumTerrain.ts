/**
 * The rendered terrain: a Cesium `CustomHeightmapTerrainProvider` fed by the TerrainStore.
 * How tiles map onto store data is described in renderGrid.ts.
 *
 * With real elevation data (the Terrarium source) every tile also carries a water mask, so
 * Cesium draws animated water with sun glint on the sea (world/sky/waterMask.ts). The fixture
 * and the offline globe have no sea surface to find and draw none.
 */
import { CustomHeightmapTerrainProvider, GeographicTilingScheme, HeightmapTerrainData, type Credit } from 'cesium';
import { openWaterSurface, tileWaterMask } from '../sky/waterMask';
import type { TerrainStore } from './TerrainStore';
import { HEIGHTMAP_SIZE, geographicTileRectangle, tileHeightmap } from './renderGrid';

/**
 * Creates the terrain provider for a store.
 * @param credit attribution shown while this terrain is on screen.
 */
export function createStoreTerrainProvider(store: TerrainStore, credit?: Credit): CustomHeightmapTerrainProvider {
  const provider = new CustomHeightmapTerrainProvider({
    width: HEIGHTMAP_SIZE,
    height: HEIGHTMAP_SIZE,
    tilingScheme: new GeographicTilingScheme(),
    credit,
    callback: (x, y, level) => tileHeightmap(store, x, y, level),
  });
  // A tile that cannot be loaded is drawn from its parent's data. The store has already
  // reported the failure to the failover tracker; a listener keeps Cesium from logging it again.
  provider.errorEvent.addEventListener(() => {});
  if (store.source.name === 'terrarium') {
    addWaterMask(provider, store);
  }
  return provider;
}

/** Makes the provider deliver a water mask with every tile (Cesium's own one never does). */
function addWaterMask(provider: CustomHeightmapTerrainProvider, store: TerrainStore): void {
  // `hasWaterMask` is a read-only getter on Cesium's prototype: shadow it on the instance.
  Object.defineProperty(provider, 'hasWaterMask', { value: true });
  provider.requestTileGeometry = (x, y, level) =>
    Promise.resolve(tileHeightmap(store, x, y, level)).then(
      (heights) =>
        new HeightmapTerrainData({
          buffer: heights,
          width: HEIGHTMAP_SIZE,
          height: HEIGHTMAP_SIZE,
          waterMask: tileWaterMask(heights, HEIGHTMAP_SIZE, geographicTileRectangle(level, x, y), openWaterSurface),
        }),
    );
}
