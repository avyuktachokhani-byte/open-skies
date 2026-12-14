/**
 * Exclusion zones: places where OpenStreetMap buildings are suppressed because one of our own
 * landmark models stands there. Suppressed buildings are neither drawn nor collidable. Pure.
 *
 * A building is suppressed when its interior point (the centre of its largest roof triangle,
 * which always lies inside the footprint) is inside a zone; buildings that only touch a zone
 * stay.
 *
 * Cross-layer channel: layers must not depend on each other, so the landmarks layer does not
 * talk to the buildings layer. Both use the module-level registry `buildingExclusions`:
 *
 *   import { buildingExclusions } from '@/engine/world/buildings/exclusions';
 *   const remove = buildingExclusions.set('landmarks', [
 *     { kind: 'circle', latRad, lonRad, radiusM: 80 },
 *     { kind: 'polygon', vertices: [{ latRad, lonRad }, ...] },
 *   ]);
 *   ...
 *   remove(); // in the landmark layer's dispose()
 *
 * The buildings layer applies changes to tiles that are already built (it rebuilds the tiles a
 * changed zone touches) and to every tile it builds later, in either start order.
 */

export interface CircleZone {
  kind: 'circle';
  /** Centre, radians. */
  latRad: number;
  lonRad: number;
  /** Ground radius, metres. */
  radiusM: number;
}

export interface PolygonZone {
  kind: 'polygon';
  /** Outline, radians, at least three vertices, either winding, not closed. */
  vertices: readonly { latRad: number; lonRad: number }[];
}

export type ExclusionZone = CircleZone | PolygonZone;

const EARTH_RADIUS_M = 6_371_000;

/** Geographic bounding box of a zone, radians (west may be > east across the antimeridian: not supported, zones are small). */
export interface ZoneBounds {
  west: number;
  east: number;
  south: number;
  north: number;
}

export function zoneBounds(zone: ExclusionZone): ZoneBounds {
  if (zone.kind === 'circle') {
    const dLat = zone.radiusM / EARTH_RADIUS_M;
    const dLon = zone.radiusM / (EARTH_RADIUS_M * Math.max(Math.cos(zone.latRad), 1e-6));
    return { west: zone.lonRad - dLon, east: zone.lonRad + dLon, south: zone.latRad - dLat, north: zone.latRad + dLat };
  }
  const reference = zone.vertices[0]?.lonRad ?? 0;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const vertex of zone.vertices) {
    const lon = reference + wrapAngle(vertex.lonRad - reference);
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, vertex.latRad);
    north = Math.max(north, vertex.latRad);
  }
  return { west, east, south, north };
}

function wrapAngle(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

/** True when the point (radians) lies inside the zone. */
export function zoneContains(zone: ExclusionZone, latRad: number, lonRad: number): boolean {
  if (zone.kind === 'circle') {
    const dLat = latRad - zone.latRad;
    const dLon = wrapAngle(lonRad - zone.lonRad) * Math.cos((latRad + zone.latRad) / 2);
    return Math.hypot(dLat, dLon) * EARTH_RADIUS_M <= zone.radiusM;
  }
  const vertices = zone.vertices;
  const n = vertices.length;
  if (n < 3) {
    return false;
  }
  // Even-odd rule in longitude / latitude. Longitudes are taken relative to the first vertex
  // (zones are small), so a polygon across the antimeridian stays in one piece.
  const reference = vertices[0].lonRad;
  const x = wrapAngle(lonRad - reference);
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const yi = vertices[i].latRad;
    const yj = vertices[j].latRad;
    if (yi > latRad === yj > latRad) {
      continue;
    }
    const xi = wrapAngle(vertices[i].lonRad - reference);
    const xj = wrapAngle(vertices[j].lonRad - reference);
    const crossing = xi + ((latRad - yi) / (yj - yi)) * (xj - xi);
    if (crossing > x) {
      inside = !inside;
    }
  }
  return inside;
}

/** True when any zone contains the point. */
export function excluded(zones: readonly ExclusionZone[], latRad: number, lonRad: number): boolean {
  for (const zone of zones) {
    if (zoneContains(zone, latRad, lonRad)) {
      return true;
    }
  }
  return false;
}

/** True when the zone's bounding box overlaps the rectangle (radians). */
export function zoneTouches(zone: ExclusionZone, bounds: ZoneBounds): boolean {
  const box = zoneBounds(zone);
  if (box.north < bounds.south || box.south > bounds.north) {
    return false;
  }
  const centre = (bounds.west + bounds.east) / 2;
  const boxCentre = centre + wrapAngle((box.west + box.east) / 2 - centre);
  const halfWidths = (bounds.east - bounds.west) / 2 + (box.east - box.west) / 2;
  return Math.abs(boxCentre - centre) <= halfWidths;
}

/** Validates zones given by another layer; throws on nonsense so the mistake shows where it is made. */
export function validateZones(zones: readonly ExclusionZone[]): void {
  for (const zone of zones) {
    if (zone.kind === 'circle') {
      if (![zone.latRad, zone.lonRad, zone.radiusM].every(Number.isFinite) || zone.radiusM < 0) {
        throw new Error('A circular building exclusion zone needs a finite centre (radians) and a radius >= 0 m.');
      }
    } else if (
      zone.kind !== 'polygon' ||
      zone.vertices.length < 3 ||
      !zone.vertices.every((vertex) => Number.isFinite(vertex.latRad) && Number.isFinite(vertex.lonRad))
    ) {
      throw new Error('A polygonal building exclusion zone needs at least three finite vertices (radians).');
    }
  }
}

export type ExclusionListener = (zones: readonly ExclusionZone[], previous: readonly ExclusionZone[]) => void;

/** Zones from several owners, combined; listeners hear every change. */
export class ExclusionRegistry {
  private readonly byOwner = new Map<string, readonly ExclusionZone[]>();
  private readonly listeners = new Set<ExclusionListener>();
  private combined: readonly ExclusionZone[] = [];

  /** All zones of all owners. */
  get zones(): readonly ExclusionZone[] {
    return this.combined;
  }

  /**
   * Replaces the zones of one owner (an empty list removes them).
   * @returns a function that removes this owner's zones (if they have not been replaced since).
   */
  set(owner: string, zones: readonly ExclusionZone[]): () => void {
    validateZones(zones);
    const stored = zones.map((zone) =>
      zone.kind === 'circle' ? { ...zone } : { kind: 'polygon' as const, vertices: zone.vertices.map((v) => ({ ...v })) },
    );
    if (stored.length === 0) {
      this.byOwner.delete(owner);
    } else {
      this.byOwner.set(owner, stored);
    }
    this.publish();
    return () => {
      if (this.byOwner.get(owner) === stored) {
        this.byOwner.delete(owner);
        this.publish();
      }
    };
  }

  /** @returns a function that unsubscribes. */
  subscribe(listener: ExclusionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private publish(): void {
    const previous = this.combined;
    this.combined = [...this.byOwner.values()].flat();
    for (const listener of [...this.listeners]) {
      listener(this.combined, previous);
    }
  }
}

/** The one registry the buildings layer follows (see the file header). */
export const buildingExclusions = new ExclusionRegistry();
