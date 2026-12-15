/**
 * Map projection and view maths for the minimap and the world map. Pure (no DOM).
 *
 * World coordinates are Web Mercator normalised to [0, 1]: x = 0 at 180° W growing east,
 * y = 0 at 85.0511° N growing south. A `MapView` places world coordinates on a canvas:
 * the world point (cx, cy) at the canvas centre, `scale` pixels per world unit, turned by
 * `rotationRad` (clockwise on screen; the minimap's track-up mode turns the map by minus the
 * heading so the aircraft's track points up). Longitude wraps: x differences are taken the
 * short way round, so the map is seamless across the antimeridian.
 */
import { WGS84_A } from '@/lib/geo/wgs84';

/** Latitude limit of Web Mercator (where the world is square). */
export const MAX_MERCATOR_LAT = 85.05112878;
/** Pixels per world unit at zoom 0 (the web-map convention: the world is 256 px wide). */
export const TILE_SIZE = 256;
/** Equatorial circumference, metres: one world unit of x at the equator. */
export const EQUATOR_M = 2 * Math.PI * WGS84_A;

export interface WorldPoint {
  x: number;
  y: number;
}

export interface MapView {
  /** World point at the canvas centre. */
  cx: number;
  cy: number;
  /** Pixels per world unit. */
  scale: number;
  /** Clockwise screen rotation of the map, radians. */
  rotationRad: number;
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
}

export function lonToX(lonDeg: number): number {
  return (lonDeg + 180) / 360;
}

export function latToY(latDeg: number): number {
  const lat = (Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latDeg)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / Math.PI) / 2;
}

export function xToLon(x: number): number {
  return x * 360 - 180;
}

export function yToLat(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

export function toWorld(latDeg: number, lonDeg: number): WorldPoint {
  return { x: lonToX(lonDeg), y: latToY(latDeg) };
}

/** Wraps an x difference into [-0.5, 0.5): the short way round the world. */
export function wrapDx(dx: number): number {
  return dx - Math.floor(dx + 0.5);
}

/** Wraps x into [0, 1). */
export function wrapX(x: number): number {
  return x - Math.floor(x);
}

/** Canvas pixel of a world point (the nearest copy of it, across the antimeridian). */
export function worldToScreen(view: MapView, point: WorldPoint): { sx: number; sy: number } {
  const dx = wrapDx(point.x - view.cx) * view.scale;
  const dy = (point.y - view.cy) * view.scale;
  const cos = Math.cos(view.rotationRad);
  const sin = Math.sin(view.rotationRad);
  return { sx: view.width / 2 + dx * cos - dy * sin, sy: view.height / 2 + dx * sin + dy * cos };
}

/** World point under a canvas pixel (x wrapped into [0, 1)). */
export function screenToWorld(view: MapView, sx: number, sy: number): WorldPoint {
  const px = sx - view.width / 2;
  const py = sy - view.height / 2;
  const cos = Math.cos(view.rotationRad);
  const sin = Math.sin(view.rotationRad);
  const dx = (px * cos + py * sin) / view.scale;
  const dy = (-px * sin + py * cos) / view.scale;
  return { x: wrapX(view.cx + dx), y: view.cy + dy };
}

/** Lat / lon under a canvas pixel. */
export function screenToLatLon(view: MapView, sx: number, sy: number): { latDeg: number; lonDeg: number } {
  const point = screenToWorld(view, sx, sy);
  return { latDeg: yToLat(point.y), lonDeg: xToLon(point.x) };
}

/** Metres on the ground per world unit at a latitude (Mercator stretches by 1 / cos(lat)). */
export function metresPerWorldUnit(latDeg: number): number {
  return EQUATOR_M * Math.cos((Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latDeg)) * Math.PI) / 180);
}

/** Scale (pixels per world unit) that shows `metres` of ground over `pixels` at a latitude. */
export function scaleForGroundDistance(latDeg: number, metres: number, pixels: number): number {
  return (pixels / metres) * metresPerWorldUnit(latDeg);
}

/** Ground metres per screen pixel at the view centre. */
export function metresPerPixel(view: MapView): number {
  return metresPerWorldUnit(yToLat(view.cy)) / view.scale;
}

export function zoomToScale(zoom: number): number {
  return TILE_SIZE * 2 ** zoom;
}

export function scaleToZoom(scale: number): number {
  return Math.log2(scale / TILE_SIZE);
}

/**
 * Keeps the view's centre where the map has data: y within the world (no empty band above the
 * Arctic or below the Antarctic when the world is taller than the canvas), x wrapped.
 */
export function clampView(view: MapView): MapView {
  const halfHeight = view.height / 2 / view.scale;
  const minY = Math.min(0.5, halfHeight);
  const maxY = Math.max(0.5, 1 - halfHeight);
  return { ...view, cx: wrapX(view.cx), cy: Math.min(maxY, Math.max(minY, view.cy)) };
}

/**
 * Zooms by `factor` keeping the world point under the canvas pixel (sx, sy) fixed (wheel and
 * pinch zoom), within [minScale, maxScale]. Rotation is kept.
 */
export function zoomAt(view: MapView, factor: number, sx: number, sy: number, minScale: number, maxScale: number): MapView {
  const scale = Math.min(maxScale, Math.max(minScale, view.scale * factor));
  const before = screenToWorld(view, sx, sy);
  const zoomed: MapView = { ...view, scale };
  const after = screenToWorld(zoomed, sx, sy);
  return clampView({ ...zoomed, cx: view.cx + wrapDx(before.x - after.x), cy: view.cy + (before.y - after.y) });
}

/** Moves the view so the content follows a drag of (dx, dy) canvas pixels. */
export function panBy(view: MapView, dxPx: number, dyPx: number): MapView {
  const cos = Math.cos(view.rotationRad);
  const sin = Math.sin(view.rotationRad);
  const dx = (dxPx * cos + dyPx * sin) / view.scale;
  const dy = (-dxPx * sin + dyPx * cos) / view.scale;
  return clampView({ ...view, cx: view.cx - dx, cy: view.cy - dy });
}

/**
 * The canvas transform (a, b, c, d, e, f) that draws world coordinates of the copy of the world
 * shifted by `copy` (…, -1, 0, 1, …) onto the canvas.
 */
export function viewTransform(view: MapView, copy = 0): [number, number, number, number, number, number] {
  const cos = Math.cos(view.rotationRad) * view.scale;
  const sin = Math.sin(view.rotationRad) * view.scale;
  const ox = view.cx - copy;
  return [cos, sin, -sin, cos, view.width / 2 - (cos * ox - sin * view.cy), view.height / 2 - (sin * ox + cos * view.cy)];
}

/** The copies of the world (x offsets) that can appear on the canvas. */
export function visibleCopies(view: MapView): number[] {
  const halfDiagonal = Math.hypot(view.width, view.height) / 2 / view.scale;
  const first = Math.floor(view.cx - halfDiagonal);
  const last = Math.floor(view.cx + halfDiagonal);
  const copies: number[] = [];
  for (let k = first; k <= last; k++) {
    copies.push(k);
  }
  return copies;
}

/** A "nice" length for a scale bar: 1, 2 or 5 times a power of ten, at most `maxValue`. */
export function niceLength(maxValue: number): number {
  if (!(maxValue > 0)) {
    return 0;
  }
  const power = 10 ** Math.floor(Math.log10(maxValue));
  for (const step of [5, 2, 1]) {
    if (step * power <= maxValue) {
      return step * power;
    }
  }
  return power;
}
