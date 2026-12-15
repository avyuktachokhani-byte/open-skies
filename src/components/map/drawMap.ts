/**
 * Draws a map view on a 2D canvas: ocean, land, lakes, coastlines and borders from Natural Earth
 * (./mapData.ts), then labels (countries, major cities, gazetteer places by size) placed without
 * overlapping, then optional canvas markers (landmarks, friends, the player) for the minimap.
 * The world map draws its interactive markers as DOM elements on top instead.
 */
import type { MapFriend } from './friends';
import type { PreparedMap } from './mapData';
import { metresPerPixel, scaleToZoom, toWorld, viewTransform, visibleCopies, worldToScreen, type MapView } from './projection';

export const MAP_COLORS = {
  ocean: '#0e2a42',
  land: '#2a3631',
  coast: 'rgba(132, 176, 206, 0.6)',
  border: 'rgba(206, 216, 226, 0.32)',
  countryLabel: 'rgba(214, 226, 238, 0.5)',
  cityLabel: '#e8eef5',
  cityDot: '#c7d3df',
  halo: 'rgba(5, 9, 14, 0.85)',
  accent: '#4cc2ff',
  friend: '#3ddc84',
  landmark: '#ffd27a',
} as const;

export const MAP_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export interface LabelPlace {
  name: string;
  latDeg: number;
  lonDeg: number;
  population: number;
}

export interface DrawOptions {
  /** 'world': the full-screen map; 'mini': the corner minimap (smaller type, fewer labels). */
  style: 'world' | 'mini';
  /** Device pixels per CSS pixel. */
  dpr: number;
  /** Gazetteer places near the view to label (biggest first wins space). */
  places?: readonly LabelPlace[];
  /** Drawn as small markers on the canvas (the minimap). */
  landmarks?: readonly { latDeg: number; lonDeg: number }[];
  friends?: readonly MapFriend[];
  /** The player's aircraft, drawn as an arrow (the minimap). */
  player?: { latDeg: number; lonDeg: number; headingDeg: number };
  /** Canvas areas (CSS pixels) covered by controls or DOM markers: no label goes there. */
  reserved?: readonly ScreenBox[];
}

export interface ScreenBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Box = ScreenBox;

class LabelSpace {
  private readonly boxes: Box[] = [];

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  /** Reserves the box if it is on the canvas and free. */
  take(box: Box): boolean {
    if (box.x0 < 2 || box.y0 < 2 || box.x1 > this.width - 2 || box.y1 > this.height - 2) {
      return false;
    }
    for (const other of this.boxes) {
      if (box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0) {
        return false;
      }
    }
    this.boxes.push(box);
    return true;
  }

  /** Marks an area (a marker) as used. */
  block(box: Box): void {
    this.boxes.push(box);
  }
}

function drawGeometry(ctx: CanvasRenderingContext2D, view: MapView, map: PreparedMap, dpr: number): void {
  const zoom = scaleToZoom(view.scale);
  for (const copy of visibleCopies(view)) {
    const [a, b, c, d, e, f] = viewTransform(view, copy);
    ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
    ctx.fillStyle = MAP_COLORS.land;
    ctx.fill(map.land, 'evenodd');
    ctx.fillStyle = MAP_COLORS.ocean;
    ctx.fill(map.lakes, 'evenodd');
    ctx.lineJoin = 'round';
    ctx.strokeStyle = MAP_COLORS.coast;
    ctx.lineWidth = (zoom < 2 ? 0.6 : 1) / view.scale;
    ctx.stroke(map.land);
    ctx.stroke(map.lakes);
    ctx.strokeStyle = MAP_COLORS.border;
    ctx.lineWidth = 1 / view.scale;
    ctx.stroke(map.borders);
  }
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  ctx.lineWidth = 3;
  ctx.strokeStyle = MAP_COLORS.halo;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** City label with a dot; returns false when there was no room. */
function placeCity(ctx: CanvasRenderingContext2D, space: LabelSpace, name: string, sx: number, sy: number, fontPx: number, strong: boolean): boolean {
  ctx.font = `${strong ? 650 : 500} ${fontPx}px ${MAP_FONT}`;
  const width = ctx.measureText(name).width;
  const right: Box = { x0: sx - 4, y0: sy - fontPx / 2 - 2, x1: sx + 6 + width + 2, y1: sy + fontPx / 2 + 2 };
  const left: Box = { x0: sx - 6 - width - 2, y0: right.y0, x1: sx + 4, y1: right.y1 };
  let anchor: 'left' | 'right';
  if (space.take(right)) {
    anchor = 'right';
  } else if (space.take(left)) {
    anchor = 'left';
  } else {
    return false;
  }
  ctx.fillStyle = MAP_COLORS.cityDot;
  ctx.beginPath();
  ctx.arc(sx, sy, strong ? 2.6 : 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = anchor === 'right' ? 'left' : 'right';
  ctx.textBaseline = 'middle';
  drawText(ctx, name, anchor === 'right' ? sx + 6 : sx - 6, sy, MAP_COLORS.cityLabel);
  return true;
}

/** An aircraft arrow pointing along `headingDeg` (screen degrees clockwise from up). */
export function drawAircraftArrow(ctx: CanvasRenderingContext2D, sx: number, sy: number, screenHeadingRad: number, color: string, size: number): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(screenHeadingRad);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.62, size * 0.75);
  ctx.lineTo(0, size * 0.38);
  ctx.lineTo(-size * 0.62, size * 0.75);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  ctx.strokeStyle = MAP_COLORS.halo;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function onCanvas(view: MapView, sx: number, sy: number, margin: number): boolean {
  return sx >= -margin && sy >= -margin && sx <= view.width + margin && sy <= view.height + margin;
}

export function drawMap(ctx: CanvasRenderingContext2D, view: MapView, map: PreparedMap | null, options: DrawOptions): void {
  const { dpr } = options;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = MAP_COLORS.ocean;
  ctx.fillRect(0, 0, view.width, view.height);
  if (map === null) {
    return;
  }
  drawGeometry(ctx, view, map, dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const mini = options.style === 'mini';
  const zoom = scaleToZoom(view.scale);
  const space = new LabelSpace(view.width, view.height);
  const screen = (latDeg: number, lonDeg: number) => worldToScreen(view, toWorld(latDeg, lonDeg));

  // Markers first, so labels keep clear of them.
  for (const box of options.reserved ?? []) {
    space.block(box);
  }
  const markers: (() => void)[] = [];
  for (const landmark of options.landmarks ?? []) {
    const { sx, sy } = screen(landmark.latDeg, landmark.lonDeg);
    if (!onCanvas(view, sx, sy, 8)) continue;
    space.block({ x0: sx - 6, y0: sy - 6, x1: sx + 6, y1: sy + 6 });
    markers.push(() => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = MAP_COLORS.landmark;
      ctx.strokeStyle = MAP_COLORS.halo;
      ctx.lineWidth = 2;
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    });
  }
  const headingUp = (headingDeg: number) => (headingDeg * Math.PI) / 180 + view.rotationRad;
  for (const friend of options.friends ?? []) {
    const { sx, sy } = screen(friend.latDeg, friend.lonDeg);
    if (!onCanvas(view, sx, sy, 10)) continue;
    space.block({ x0: sx - 8, y0: sy - 8, x1: sx + 8, y1: sy + 8 });
    markers.push(() => drawAircraftArrow(ctx, sx, sy, headingUp(friend.headingDeg), MAP_COLORS.friend, 8));
  }
  if (options.player !== undefined) {
    const { sx, sy } = screen(options.player.latDeg, options.player.lonDeg);
    space.block({ x0: sx - 12, y0: sy - 12, x1: sx + 12, y1: sy + 12 });
    const heading = headingUp(options.player.headingDeg);
    markers.push(() => drawAircraftArrow(ctx, sx, sy, heading, MAP_COLORS.accent, 11));
  }

  // Gazetteer places, biggest first.
  const places = [...(options.places ?? [])].sort((a, b) => b.population - a.population);
  const maxPlaceLabels = mini ? 10 : 160;
  let placed = 0;
  for (const place of places) {
    if (placed >= maxPlaceLabels) break;
    const { sx, sy } = screen(place.latDeg, place.lonDeg);
    if (!onCanvas(view, sx, sy, 0)) continue;
    const big = place.population >= 1_000_000;
    if (placeCity(ctx, space, place.name, sx, sy, mini ? (big ? 12 : 11) : big ? 14 : 12, big)) {
      placed++;
    }
  }

  if (!mini || placed === 0) {
    // Natural Earth major cities, most important first (when the gazetteer has not labelled the area).
    const maxRank = mini ? 10 : Math.min(10, 1 + zoom * 1.6);
    for (const city of map.cities) {
      if (city.rank > maxRank) break;
      const { sx, sy } = worldToScreen(view, city);
      if (!onCanvas(view, sx, sy, 0)) continue;
      placeCity(ctx, space, city.name, sx, sy, mini ? 11 : city.rank <= 2 ? 14 : 12, city.capital || city.rank <= 2);
    }
  }

  if (!mini) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `650 ${zoom < 3 ? 11 : 13}px ${MAP_FONT}`;
    for (const country of map.countries) {
      if (country.minZoom > zoom + 2.2) continue;
      const { sx, sy } = worldToScreen(view, country);
      const text = country.name.toUpperCase();
      const width = ctx.measureText(text).width;
      if (space.take({ x0: sx - width / 2 - 2, y0: sy - 8, x1: sx + width / 2 + 2, y1: sy + 8 })) {
        drawText(ctx, text, sx, sy, MAP_COLORS.countryLabel);
      }
    }
  }

  for (const draw of markers) {
    draw();
  }
}

/** Scale bar length for a view: a nice number of `unitM` metres that fits `maxPx`. */
export function scaleBar(view: MapView, maxPx: number, unitM: number, nice: (value: number) => number): { px: number; units: number } {
  const metres = metresPerPixel(view) * maxPx;
  const units = nice(metres / unitM);
  return { px: (units * unitM) / metresPerPixel(view), units };
}
