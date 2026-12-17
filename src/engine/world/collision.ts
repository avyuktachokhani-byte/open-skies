/**
 * Collision sources: the things an aircraft can stand on or fly into. `GroundProbe`
 * (ground.ts) is the one façade over all of them.
 *
 * This file holds the contract (`CollisionSource`, `RaycastHit`) and two implementations:
 *   TerrainCollisionSource   the terrain height field of a TerrainStore (the base source)
 *   BoxCollisionSource       upright boxes at geodetic positions (e2e fixture; a ready-made
 *                            building block for simple landmark shapes)
 * Buildings and landmarks implement `CollisionSource` themselves and register it with
 * `ground.addSource(...)`.
 *
 * Pure: no Cesium, no DOM. Angles are radians, heights ellipsoidal metres, vectors ECEF metres.
 */
import { ecefToGeodetic, geodeticToEcef, type Geodetic } from '@/lib/geo/ecef';
import { ecefToEnuMatrix, ellipsoidNormal } from '@/lib/geo/frames';
import { meridianRadius, primeVerticalRadius, type Mat3 } from '@/lib/geo/wgs84';
import type { Vec3 } from '@/sim/types';
import type { TerrainStore } from './terrain/TerrainStore';
import { metresPerPixel } from './terrain/tileMath';

export interface RaycastHit {
  /** Metres from the ray origin to the hit. */
  distance: number;
  /** Hit point, ECEF metres. */
  position: Vec3;
  /** `name` of the source that was hit. */
  source: string;
}

export interface CollisionSource {
  readonly name: string;
  /**
   * Highest surface (ellipsoidal m) at this point that is not above maxHeightM (default
   * +Infinity). undefined = nothing here / not loaded.
   */
  heightAt(latRad: number, lonRad: number, maxHeightM?: number): number | undefined;
  /**
   * Nearest intersection of a ray with the source's solids within maxDistM, or null.
   * `dirEcef` is a unit vector. A ray that starts inside a solid hits at distance 0.
   */
  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null;
  /**
   * Broadphase: false only when no solid of the source comes within radiusM of a point, so
   * that no segment inside that sphere can hit one. true means "maybe". A source without it is
   * always asked. Used by the airframe sweep to skip its rays where there is nothing to hit.
   */
  mayHitSphere?(centreEcef: Vec3, radiusM: number): boolean;
  /** Loads whatever the source needs to answer queries within radiusM of a point. */
  ensureLoaded?(latRad: number, lonRad: number, radiusM: number): Promise<boolean>;
}

/** No terrain on Earth rises above this ellipsoidal height (Everest is about 8 820 m). */
const TERRAIN_CEILING_M = 9_000;
/** Step used while the ray crosses terrain that is not loaded, metres. */
const UNKNOWN_STEP_M = 150;
const MAX_STEP_M = 2_000;
/** A crossing is located to this precision along the ray, metres. */
const HIT_TOLERANCE_M = 0.05;
const MAX_MARCH_STEPS = 20_000;

const scratchGeodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
const scratchUp: Vec3 = [0, 0, 0];

/**
 * The terrain as a collision source. The store is read through a getter because the world
 * replaces it when the world mode changes.
 *
 * raycast marches the height field: the step is 40 % of the current clearance above the
 * terrain (so slopes up to 68 degrees cannot be skipped), never shorter than half a
 * collision-level pixel and never longer than 2 km; a sign change of the clearance is refined
 * by bisection to 5 cm. Rays above 9 000 m skip straight down to that height, or end if they
 * are not descending. Terrain that is not loaded is unknown: the ray passes it without a hit.
 */
export class TerrainCollisionSource implements CollisionSource {
  readonly name = 'terrain';

  constructor(private readonly store: () => TerrainStore) {}

  /** Terrain is the base surface: it is returned even when it lies above maxHeightM. */
  heightAt(latRad: number, lonRad: number): number | undefined {
    return this.store().heightAt(latRad, lonRad);
  }

  ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    return this.store().ensureLoaded(latRad, lonRad, radiusM);
  }

  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null {
    const store = this.store();
    const [ox, oy, oz] = originEcef;
    const [dx, dy, dz] = dirEcef;
    const geodetic = scratchGeodetic;

    /** Height of the ray point at distance t above the terrain; undefined where terrain is unknown. */
    const clearanceAt = (t: number): number | undefined => {
      ecefToGeodetic(ox + dx * t, oy + dy * t, oz + dz * t, geodetic);
      const terrain = store.heightAt(geodetic.lat, geodetic.lon);
      return terrain === undefined ? undefined : geodetic.height - terrain;
    };
    const hitAt = (t: number): RaycastHit => ({
      distance: t,
      position: [ox + dx * t, oy + dy * t, oz + dz * t],
      source: this.name,
    });

    let t = 0;
    let clearance = clearanceAt(0);
    if (clearance !== undefined && clearance <= 0) {
      return hitAt(0);
    }
    const minStep = Math.max(metresPerPixel(geodetic.lat, store.collisionLevel) * 0.5, 2);

    for (let i = 0; i < MAX_MARCH_STEPS && t < maxDistM; i += 1) {
      // `geodetic` holds the point at distance t.
      let step: number;
      if (geodetic.height > TERRAIN_CEILING_M) {
        ellipsoidNormal(geodetic.lat, geodetic.lon, scratchUp);
        const climb = dx * scratchUp[0] + dy * scratchUp[1] + dz * scratchUp[2];
        if (climb >= 0) {
          // Above all terrain and not descending: the Earth only curves away from here.
          return null;
        }
        step = Math.max((geodetic.height - TERRAIN_CEILING_M) / -climb, minStep);
      } else if (clearance === undefined) {
        step = UNKNOWN_STEP_M;
      } else {
        step = Math.min(Math.max(clearance * 0.4, minStep), MAX_STEP_M);
      }

      const next = Math.min(t + step, maxDistM);
      const nextClearance = clearanceAt(next);
      if (nextClearance !== undefined && nextClearance <= 0) {
        if (clearance === undefined) {
          // The ray went underground somewhere inside unknown terrain; this is the first
          // point known to be below the surface.
          return hitAt(next);
        }
        let above = t;
        let below = next;
        while (below - above > HIT_TOLERANCE_M) {
          const middle = (above + below) / 2;
          const middleClearance = clearanceAt(middle);
          if (middleClearance !== undefined && middleClearance <= 0) {
            below = middle;
          } else {
            above = middle;
          }
        }
        return hitAt(below);
      }
      if (next >= maxDistM) {
        return null;
      }
      t = next;
      clearance = nextClearance;
    }
    return null;
  }
}

export interface CollisionBox {
  /** Centre of the footprint, radians. */
  latRad: number;
  lonRad: number;
  /** Footprint size in metres along the box's own x (east when headingRad is 0) and y (north) axes. */
  sizeXM: number;
  sizeYM: number;
  /** Ellipsoidal heights of the underside and the top, metres. */
  bottomM: number;
  topM: number;
  /** Rotation of the box's y axis clockwise from north, radians. Default 0. */
  headingRad?: number;
}

interface PreparedBox {
  box: CollisionBox;
  /** ECEF of the footprint centre at height 0. */
  origin: Vec3;
  /** Rows: ECEF -> local east, north, up at the centre. */
  enu: Mat3;
  cos: number;
  sin: number;
  halfX: number;
  halfY: number;
  /** Metres per radian of latitude / longitude at the centre. */
  metresPerLat: number;
  metresPerLon: number;
  /** Radius of the bounding sphere around `origin` raised to the box's mid height. */
  reachM: number;
}

/**
 * Upright boxes placed on the globe. Each box is evaluated in the east-north-up frame at its
 * own centre, which is exact for anything building-sized (the ground curves away 8 mm over
 * 300 m). Linear search: meant for tens of boxes, not for a city.
 */
export class BoxCollisionSource implements CollisionSource {
  private readonly boxes: PreparedBox[];

  constructor(
    readonly name: string,
    boxes: readonly CollisionBox[],
  ) {
    this.boxes = boxes.map((box) => {
      const heading = box.headingRad ?? 0;
      const halfX = box.sizeXM / 2;
      const halfY = box.sizeYM / 2;
      return {
        box,
        origin: geodeticToEcef(box.latRad, box.lonRad, 0, [0, 0, 0]),
        enu: ecefToEnuMatrix(box.latRad, box.lonRad, [0, 0, 0, 0, 0, 0, 0, 0, 0]),
        cos: Math.cos(heading),
        sin: Math.sin(heading),
        halfX,
        halfY,
        metresPerLat: meridianRadius(box.latRad),
        metresPerLon: primeVerticalRadius(box.latRad) * Math.cos(box.latRad),
        reachM: Math.hypot(halfX, halfY, Math.max(Math.abs(box.topM), Math.abs(box.bottomM))),
      };
    });
  }

  heightAt(latRad: number, lonRad: number, maxHeightM: number = Number.POSITIVE_INFINITY): number | undefined {
    let best: number | undefined;
    for (const prepared of this.boxes) {
      const { box } = prepared;
      if (box.topM > maxHeightM || (best !== undefined && box.topM <= best)) {
        continue;
      }
      const east = (lonRad - box.lonRad) * prepared.metresPerLon;
      const north = (latRad - box.latRad) * prepared.metresPerLat;
      // Rotate into the box's own axes (y axis `heading` clockwise from north).
      const localX = east * prepared.cos - north * prepared.sin;
      const localY = east * prepared.sin + north * prepared.cos;
      if (Math.abs(localX) <= prepared.halfX && Math.abs(localY) <= prepared.halfY) {
        best = box.topM;
      }
    }
    return best;
  }

  mayHitSphere(centreEcef: Vec3, radiusM: number): boolean {
    for (const prepared of this.boxes) {
      const { origin } = prepared;
      if (Math.hypot(centreEcef[0] - origin[0], centreEcef[1] - origin[1], centreEcef[2] - origin[2]) - prepared.reachM <= radiusM) {
        return true;
      }
    }
    return false;
  }

  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null {
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const prepared of this.boxes) {
      const { box, enu, origin } = prepared;
      const rx = originEcef[0] - origin[0];
      const ry = originEcef[1] - origin[1];
      const rz = originEcef[2] - origin[2];
      if (Math.hypot(rx, ry, rz) - prepared.reachM > Math.min(maxDistM, bestDistance)) {
        continue;
      }
      const east = enu[0] * rx + enu[1] * ry + enu[2] * rz;
      const north = enu[3] * rx + enu[4] * ry + enu[5] * rz;
      const up = enu[6] * rx + enu[7] * ry + enu[8] * rz;
      const dEast = enu[0] * dirEcef[0] + enu[1] * dirEcef[1] + enu[2] * dirEcef[2];
      const dNorth = enu[3] * dirEcef[0] + enu[4] * dirEcef[1] + enu[5] * dirEcef[2];
      const dUp = enu[6] * dirEcef[0] + enu[7] * dirEcef[1] + enu[8] * dirEcef[2];

      const px = east * prepared.cos - north * prepared.sin;
      const py = east * prepared.sin + north * prepared.cos;
      const vx = dEast * prepared.cos - dNorth * prepared.sin;
      const vy = dEast * prepared.sin + dNorth * prepared.cos;

      // Slab test against [-halfX, halfX] x [-halfY, halfY] x [bottom, top].
      let enter = 0;
      let exit = Math.min(maxDistM, bestDistance);
      const slabs: [number, number, number, number][] = [
        [px, vx, -prepared.halfX, prepared.halfX],
        [py, vy, -prepared.halfY, prepared.halfY],
        [up, dUp, box.bottomM, box.topM],
      ];
      let missed = false;
      for (const [position, velocity, low, high] of slabs) {
        if (Math.abs(velocity) < 1e-12) {
          if (position < low || position > high) {
            missed = true;
            break;
          }
          continue;
        }
        const t1 = (low - position) / velocity;
        const t2 = (high - position) / velocity;
        enter = Math.max(enter, Math.min(t1, t2));
        exit = Math.min(exit, Math.max(t1, t2));
        if (enter > exit) {
          missed = true;
          break;
        }
      }
      if (!missed && enter < bestDistance) {
        bestDistance = enter;
      }
    }
    if (!(bestDistance <= maxDistM)) {
      return null;
    }
    return {
      distance: bestDistance,
      position: [
        originEcef[0] + dirEcef[0] * bestDistance,
        originEcef[1] + dirEcef[1] * bestDistance,
        originEcef[2] + dirEcef[2] * bestDistance,
      ],
      source: this.name,
    };
  }
}
