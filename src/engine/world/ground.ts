/**
 * GroundProbe: the one façade physics and the flight system use to ask "what is under / in
 * front of the aircraft?". It combines the terrain (always the base source) with any number of
 * pluggable `CollisionSource`s: buildings, landmark shapes, the e2e fixture.
 *
 * Everything here is CPU-only and independent of the camera: answers come from the terrain
 * store and the sources' own indices, never from what happens to be rendered.
 *
 * Semantics
 * ---------
 * - Heights are ellipsoidal metres, angles radians, vectors ECEF metres.
 * - UNKNOWN IS NOT "NO GROUND". `sampleHeight` returns undefined and `groundPlane` null when
 *   the TERRAIN at that point is not loaded; callers treat that as "unknown" (keep flying,
 *   do not spawn there yet). Use `ensureLoaded` before spawning.
 * - `maxHeightM` answers "the highest surface that is not above this height": pass the
 *   aircraft's own height (plus a small tolerance) and a bridge deck or arch above the
 *   aircraft is not reported as ground, so flying under it is legal. Terrain itself ignores
 *   the limit (nothing lies beneath it).
 * - `raycast` returns the nearest hit over all sources. Rays do not hit terrain that is not
 *   loaded.
 *
 * Cost (measured, see tests/e2e and the report): a terrain sample is a handful of array reads;
 * sampleHeight and groundPlane are a few hundred nanoseconds to a few microseconds, a ray of
 * a few kilometres tens of microseconds. All are fine to call every frame for every gear and
 * hull point.
 *
 * A source that throws is logged once and removed, so one faulty layer cannot stop the flight.
 */
import { meridianRadius, primeVerticalRadius } from '@/lib/geo/wgs84';
import type { GroundPlane, Vec3 } from '@/sim/types';
import type { CollisionSource, RaycastHit } from './collision';

export type { CollisionSource, RaycastHit } from './collision';

/** Slopes steeper than this between two plane samples are a step (roof edge, cliff), not a slope. */
const MAX_PLANE_SLOPE = 1.2;

export class GroundProbe {
  private readonly sources: CollisionSource[] = [];
  /** The unit ray direction handed to the sources (queries are synchronous; none keeps it). */
  private readonly direction: Vec3 = [0, 0, 0];

  /** @param terrain the base source; where it is unknown, everything is unknown. */
  constructor(private readonly terrain: CollisionSource) {}

  /** Adds a collision source (buildings, landmarks, fixture). @returns a function that removes it. */
  addSource(source: CollisionSource): () => void {
    this.sources.push(source);
    return () => this.removeSource(source);
  }

  /** Names of the registered sources, terrain first (diagnostics). */
  get sourceNames(): string[] {
    return [this.terrain.name, ...this.sources.map((source) => source.name)];
  }

  /**
   * Highest surface at a point that is not above `maxHeightM` (see the file header).
   * @returns undefined when the terrain there is not loaded.
   */
  sampleHeight(latRad: number, lonRad: number, maxHeightM: number = Number.POSITIVE_INFINITY): number | undefined {
    const terrain = this.terrain.heightAt(latRad, lonRad);
    if (terrain === undefined || maxHeightM === Number.NEGATIVE_INFINITY) {
      // With no height allowed only the terrain (the base surface) can answer.
      return terrain;
    }
    let best = terrain;
    for (let i = 0; i < this.sources.length; i += 1) {
      const source = this.sources[i];
      let height: number | undefined;
      try {
        height = source.heightAt(latRad, lonRad, maxHeightM);
      } catch (error) {
        this.dropFaultySource(source, error);
        i -= 1;
        continue;
      }
      if (height !== undefined && height > best && height <= maxHeightM) {
        best = height;
      }
    }
    return best;
  }

  /**
   * Local planar approximation of the surface around a point, for `Environment.ground`:
   * the height at the point and the slopes measured over `radiusM` to the north and east.
   * A step between two samples (roof edge, cliff) is not turned into a slope.
   * @param radiusM horizontal scale of the fit; use roughly the wheelbase (3 to 30 m).
   * @returns null when the terrain at the point is not loaded.
   */
  groundPlane(
    latRad: number,
    lonRad: number,
    radiusM: number,
    maxHeightM: number = Number.POSITIVE_INFINITY,
  ): GroundPlane | null {
    const height = this.sampleHeight(latRad, lonRad, maxHeightM);
    if (height === undefined) {
      return null;
    }
    const radius = Math.max(radiusM, 0.5);
    const dLat = radius / meridianRadius(latRad);
    const dLon = radius / Math.max(primeVerticalRadius(latRad) * Math.cos(latRad), 1);
    return {
      lat: latRad,
      lon: lonRad,
      height,
      slopeNorth: slope(
        height,
        this.sampleHeight(latRad + dLat, lonRad, maxHeightM),
        this.sampleHeight(latRad - dLat, lonRad, maxHeightM),
        radius,
      ),
      slopeEast: slope(
        height,
        this.sampleHeight(latRad, lonRad + dLon, maxHeightM),
        this.sampleHeight(latRad, lonRad - dLon, maxHeightM),
        radius,
      ),
    };
  }

  /**
   * Nearest intersection of a ray with the terrain and every source.
   * @param dirEcef direction (need not be normalised; must not be zero).
   * @param maxDistM hits farther than this are ignored.
   * @param includeTerrain false casts against the pluggable sources only (buildings, landmarks,
   *        fixture solids). The flight system uses that for its airframe sweeps: terrain is a
   *        height field it checks by sampling, and a wheel resting on the ground must not count
   *        as "inside" it.
   */
  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number, includeTerrain = true): RaycastHit | null {
    const length = Math.hypot(dirEcef[0], dirEcef[1], dirEcef[2]);
    if (!(length > 0) || !Number.isFinite(length) || !(maxDistM >= 0)) {
      return null;
    }
    const direction = this.direction;
    direction[0] = dirEcef[0] / length;
    direction[1] = dirEcef[1] / length;
    direction[2] = dirEcef[2] / length;

    let best = includeTerrain ? this.terrain.raycast(originEcef, direction, maxDistM) : null;
    for (let i = 0; i < this.sources.length; i += 1) {
      const source = this.sources[i];
      let hit: RaycastHit | null;
      try {
        hit = source.raycast(originEcef, direction, best === null ? maxDistM : best.distance);
      } catch (error) {
        this.dropFaultySource(source, error);
        i -= 1;
        continue;
      }
      if (hit !== null && (best === null || hit.distance < best.distance)) {
        best = hit;
      }
    }
    return best;
  }

  /**
   * Broadphase over the pluggable sources (buildings, landmarks, fixture solids; not the
   * terrain): false only when none of them has a solid within `radiusM` of a point, so no ray
   * that stays inside that sphere can hit anything but terrain. A source without a broadphase
   * counts as "maybe".
   */
  solidsNear(centreEcef: Vec3, radiusM: number): boolean {
    for (let i = 0; i < this.sources.length; i += 1) {
      const source = this.sources[i];
      if (source.mayHitSphere === undefined) {
        return true;
      }
      try {
        if (source.mayHitSphere(centreEcef, radiusM)) {
          return true;
        }
      } catch (error) {
        this.dropFaultySource(source, error);
        i -= 1;
      }
    }
    return false;
  }

  /**
   * Loads collision data within `radiusM` of a point in every source that loads on demand.
   * @returns true when the terrain and all sources are loaded there. Never rejects.
   */
  async ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    const loads = [this.terrain, ...this.sources].map(async (source) => {
      if (source.ensureLoaded === undefined) {
        return true;
      }
      try {
        return await source.ensureLoaded(latRad, lonRad, radiusM);
      } catch (error) {
        console.warn(`Collision source "${source.name}" could not load its data.`, error);
        return false;
      }
    });
    const results = await Promise.all(loads);
    return results.every(Boolean);
  }

  private removeSource(source: CollisionSource): void {
    const index = this.sources.indexOf(source);
    if (index >= 0) {
      this.sources.splice(index, 1);
    }
  }

  private dropFaultySource(source: CollisionSource, error: unknown): void {
    console.error(`Collision source "${source.name}" failed and was removed.`, error);
    this.removeSource(source);
  }
}

/** Slope along one axis from the centre height and the samples one radius either side. */
function slope(centre: number, ahead: number | undefined, behind: number | undefined, radius: number): number {
  const forward = ahead === undefined ? undefined : (ahead - centre) / radius;
  const backward = behind === undefined ? undefined : (centre - behind) / radius;
  const forwardOk = forward !== undefined && Math.abs(forward) <= MAX_PLANE_SLOPE;
  const backwardOk = backward !== undefined && Math.abs(backward) <= MAX_PLANE_SLOPE;
  if (forwardOk && backwardOk) {
    return (forward + backward) / 2;
  }
  if (forwardOk) {
    return forward;
  }
  if (backwardOk) {
    return backward;
  }
  return 0;
}
