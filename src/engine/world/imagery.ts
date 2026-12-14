/**
 * Ground imagery.
 *
 *   base       Natural Earth II, bundled in the cesium package and served from our own origin
 *              (public/cesium). Always present: it is what the offline globe shows, and it
 *              shows through wherever the satellite layer has no data (the polar regions).
 *   satellite  EOxCloudless 2016 (Sentinel-2, 10 m) from EOX's public WMTS endpoint, on top
 *              of the base in the open world. Keyless; terms in src/data/attributions.ts.
 *
 * The satellite tiles are requested in the service's `WGS84` tile matrix set, which is exactly
 * Cesium's geographic tiling scheme (two tiles at level 0), so tile (level, x, y) maps straight
 * onto the WMTS TileMatrix / TileCol / TileRow. The data is real down to level 13 (about 10 m
 * per pixel at the equator); deeper levels are only enlargements made by the server, so they
 * are never requested: Cesium enlarges the level-13 texture itself.
 */
import {
  buildModuleUrl,
  Credit,
  GeographicTilingScheme,
  ImageryLayer,
  RequestErrorEvent,
  RequestScheduler,
  TileMapServiceImageryProvider,
  UrlTemplateImageryProvider,
  type ImageryTypes,
  type Request,
  type TileProviderError,
} from 'cesium';
import { ATTRIBUTIONS, creditHtml } from '@/data/attributions';

export const SATELLITE_HOST = 'tiles.maps.eox.at';
export const SATELLITE_URL = `https://${SATELLITE_HOST}/wmts/1.0.0/s2cloudless/default/WGS84/{z}/{y}/{x}.jpg`;
/** Finest level with real data in the satellite layer. */
export const SATELLITE_MAX_LEVEL = 13;

/**
 * Simultaneous requests to the satellite server. Cesium's default is 18 per server; the
 * operator asks clients to spread requests out instead of sending bursts (see attributions).
 */
const SATELLITE_MAX_REQUESTS = 8;

/** The bundled low-detail colour map (no network beyond our own origin). */
export async function createBaseImageryLayer(): Promise<ImageryLayer> {
  const provider = await TileMapServiceImageryProvider.fromUrl(buildModuleUrl('Assets/Textures/NaturalEarthII'), {
    fileExtension: 'jpg',
    credit: new Credit(creditHtml(ATTRIBUTIONS.naturalEarth), false),
  });
  return new ImageryLayer(provider);
}

export interface SatelliteImageryEvents {
  /** A tile arrived. */
  onSuccess: () => void;
  /** A tile request failed. @param statusCode HTTP status, or null when there was no response. */
  onFailure: (statusCode: number | null) => void;
}

/** UrlTemplateImageryProvider that also reports successful tiles (Cesium only reports failures). */
class ReportingImageryProvider extends UrlTemplateImageryProvider {
  constructor(
    options: UrlTemplateImageryProvider.ConstructorOptions,
    private readonly onSuccess: () => void,
  ) {
    super(options);
  }

  override requestImage(x: number, y: number, level: number, request?: Request): Promise<ImageryTypes> | undefined {
    const image = super.requestImage(x, y, level, request);
    // Failures reach the provider's errorEvent through Cesium; only success is observed here.
    image?.then(this.onSuccess, () => {});
    return image;
  }
}

/**
 * The satellite layer.
 * @param maxLevel finest level to request (the quality tier's `imageryMaxLevel`), capped at 13.
 */
export function createSatelliteImageryLayer(maxLevel: number, events: SatelliteImageryEvents): ImageryLayer {
  RequestScheduler.requestsByServer[`${SATELLITE_HOST}:443`] = SATELLITE_MAX_REQUESTS;
  const provider = new ReportingImageryProvider(
    {
      url: SATELLITE_URL,
      tilingScheme: new GeographicTilingScheme(),
      tileWidth: 256,
      tileHeight: 256,
      maximumLevel: Math.min(Math.max(Math.round(maxLevel), 0), SATELLITE_MAX_LEVEL),
      // Shown on screen at all times, as the licence requires.
      credit: new Credit(creditHtml(ATTRIBUTIONS.satellite), true),
    },
    events.onSuccess,
  );
  provider.errorEvent.addEventListener((error: TileProviderError) => {
    const cause: unknown = error.error;
    const status = cause instanceof RequestErrorEvent && typeof cause.statusCode === 'number' ? cause.statusCode : 0;
    events.onFailure(status > 0 ? status : null);
  });
  return new ImageryLayer(provider);
}
