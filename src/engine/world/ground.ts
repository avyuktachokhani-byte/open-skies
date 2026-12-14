/**
 * Ground probing against the geometry that is actually loaded: height samples, a fitted ground
 * plane for gear contact, and ray casts for obstacle / terrain strikes.
 *
 * How each query is answered
 * --------------------------
 * groundPlane    bilinear fit over cached lattice samples of sampleHeight (groundPlaneSampler.ts).
 * sampleHeight   `Cesium3DTileset.getHeight` for every visible collision-enabled tileset and
 *                `Globe.getHeight` for terrain; the highest surface wins. On the offline globe
 *                (ellipsoid terrain) the globe height is exactly 0 and needs no geometry.
 * raycast        CPU ray/triangle tests, the same code Cesium itself uses for camera collision
 *                and for `getHeight`: `Cesium3DTileset.pick(ray, frameState)` per tileset and
 *                `Globe.pick(ray, scene)` for terrain (analytic ray/ellipsoid on the offline
 *                globe). `Cesium3DTileset.pick` is marked @private in Cesium 1.148 (absent
 *                from Cesium.d.ts) but is exactly what the public `getHeight` calls. The public
 *                alternative, `Scene.pickFromRay`, re-renders the scene into an off-screen
 *                buffer and reads pixels back synchronously on every call, which is far too
 *                slow for per-frame collision checks, so it is deliberately not used.
 *
 * Limits callers must know
 * ------------------------
 *  - Only tiles Cesium selected for rendering in the last frame are tested. Geometry outside
 *    the camera frustum, or not yet downloaded, yields `undefined` / `null`; treat that as
 *    "unknown", never as "no ground".
 *  - Triangles are single-sided (back faces are culled): a ray that starts inside or below a
 *    surface does not hit it from behind.
 *  - Point clouds are never hit.
 *  - Cost: every sampleHeight / raycast is a brute-force ray test against all triangles of the
 *    tile(s) under the ray, milliseconds each on large tiles. Use groundPlane (cached) for the
 *    per-frame gear plane and keep direct samples and ray casts to a handful per update.
 *  - `getHeight` casts along the geocentric direction, not the ellipsoid normal, so the sample
 *    lands slightly off the requested point: up to 0.34 % of the surface height (worst at 45
 *    degrees latitude; 3.4 m sideways for a 1000 m mountain, nothing at sea level).
 */
import {
  Cartesian3,
  Cartographic,
  Ellipsoid,
  EllipsoidTerrainProvider,
  IntersectionTests,
  Ray,
  type Cesium3DTileset,
  type Scene,
} from 'cesium';
import type { GroundPlane, Vec3 } from '@/sim/types';
import { GroundPlaneSampler } from './groundPlaneSampler';

export interface RaycastHit {
  /** Metres from the ray origin to the hit. */
  distance: number;
  /** Hit point, ECEF metres. */
  position: Vec3;
}

type PickableTileset = Cesium3DTileset & {
  pick?: (ray: Ray, frameState: unknown, result?: Cartesian3) => Cartesian3 | undefined;
};
type SceneWithFrameState = Scene & { frameState: unknown };

const scratchCartographic = new Cartographic();
const scratchRay = new Ray();
const scratchHit = new Cartesian3();

export class GroundProbe {
  private readonly planes: GroundPlaneSampler;

  /**
   * @param scene the Cesium scene.
   * @param collisionTilesets returns the tilesets to probe (those created with enableCollision).
   */
  constructor(
    private readonly scene: Scene,
    private readonly collisionTilesets: () => readonly Cesium3DTileset[],
  ) {
    this.planes = new GroundPlaneSampler(
      (latRad, lonRad) => this.sampleHeight(latRad, lonRad),
      () => performance.now() / 1000,
    );
  }

  private get globeIsEllipsoid(): boolean {
    return this.scene.terrainProvider instanceof EllipsoidTerrainProvider;
  }

  /**
   * Ellipsoidal height in metres of the highest loaded surface at a point: the maximum over
   * globe terrain and every collision-enabled tileset. On the offline globe the terrain height
   * is exactly 0 everywhere.
   * @returns undefined when no loaded geometry covers the point (see the limits above).
   */
  sampleHeight(latRad: number, lonRad: number): number | undefined {
    const scene = this.scene;
    const cartographic = scratchCartographic;
    cartographic.latitude = latRad;
    cartographic.longitude = lonRad;
    cartographic.height = 0;

    let best: number | undefined;
    for (const tileset of this.collisionTilesets()) {
      if (!tileset.show || !tileset.enableCollision) {
        continue;
      }
      const height = tileset.getHeight(cartographic, scene);
      if (height !== undefined && (best === undefined || height > best)) {
        best = height;
      }
    }

    const globe = scene.globe;
    if (globe && globe.show) {
      const height = this.globeIsEllipsoid ? 0 : globe.getHeight(cartographic);
      if (height !== undefined && (best === undefined || height > best)) {
        best = height;
      }
    }
    return best;
  }

  /**
   * Local planar approximation of the surface around a point, for `Environment.ground`.
   * Cheap enough to call ~20 times a second: heights are sampled at the nodes of a fixed
   * lattice with `radiusM` spacing, cached briefly, and bilinearly interpolated, so the plane
   * varies continuously as the aircraft moves (see groundPlaneSampler.ts).
   * @param radiusM horizontal scale of the fit in metres; use roughly the wheelbase (5 to 20 m).
   * @returns null when no loaded geometry surrounds the point.
   */
  groundPlane(latRad: number, lonRad: number, radiusM: number): GroundPlane | null {
    return this.planes.plane(latRad, lonRad, radiusM);
  }

  /** Drops cached plane samples. The World calls this whenever the set of tilesets or the terrain changes. */
  invalidate(): void {
    this.planes.invalidate();
  }

  /**
   * Nearest intersection of a ray with tile and globe geometry.
   * @param originEcef ray origin, ECEF metres.
   * @param dirEcef ray direction in ECEF (need not be normalised; must not be zero).
   * @param maxDistM hits farther than this are ignored.
   * @returns null when nothing loaded is hit within range (see the limits above).
   */
  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null {
    const scene = this.scene as SceneWithFrameState;
    const ray = scratchRay;
    Cartesian3.fromElements(originEcef[0], originEcef[1], originEcef[2], ray.origin);
    Cartesian3.fromElements(dirEcef[0], dirEcef[1], dirEcef[2], ray.direction);
    const length = Cartesian3.magnitude(ray.direction);
    if (!(length > 0) || !Number.isFinite(length)) {
      return null;
    }
    Cartesian3.divideByScalar(ray.direction, length, ray.direction);

    let best = Number.POSITIVE_INFINITY;

    for (const tileset of this.collisionTilesets() as readonly PickableTileset[]) {
      if (!tileset.show || !tileset.enableCollision || typeof tileset.pick !== 'function') {
        continue;
      }
      const hit = tileset.pick(ray, scene.frameState, scratchHit);
      if (hit !== undefined) {
        best = Math.min(best, Cartesian3.distance(ray.origin, hit));
      }
    }

    const globe = scene.globe;
    if (globe && globe.show) {
      if (this.globeIsEllipsoid) {
        // rayEllipsoid reports start = 0 for an origin inside the ellipsoid; like the triangle
        // tests, the surface is treated as single-sided, so that case is not a hit.
        const interval = IntersectionTests.rayEllipsoid(ray, Ellipsoid.WGS84) as { start: number } | undefined;
        if (interval !== undefined && interval.start > 0) {
          best = Math.min(best, interval.start);
        }
      } else {
        const hit = globe.pick(ray, scene, scratchHit);
        if (hit !== undefined) {
          best = Math.min(best, Cartesian3.distance(ray.origin, hit));
        }
      }
    }

    if (!(best <= maxDistM)) {
      return null;
    }
    const position = Ray.getPoint(ray, best, scratchHit);
    return { distance: best, position: [position.x, position.y, position.z] };
  }
}
