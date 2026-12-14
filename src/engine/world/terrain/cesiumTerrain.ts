/**
 * The rendered terrain: a Cesium `CustomHeightmapTerrainProvider` fed by the TerrainStore.
 * How tiles map onto store data is described in renderGrid.ts.
 */
import { CustomHeightmapTerrainProvider, GeographicTilingScheme, type Credit } from 'cesium';
import type { TerrainStore } from './TerrainStore';
import { HEIGHTMAP_SIZE, tileHeightmap } from './renderGrid';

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
  return provider;
}
