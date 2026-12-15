/**
 * Small canvas-2D toolkit shared by the instrument painters. Every face painter draws in its own
 * DESIGN box (e.g. 200 x 200 units for a round dial); `paintFace` maps that box onto the face's
 * pixel rectangle on the surface canvas and clips to it.
 *
 * Dial angles are degrees clockwise from 12 o'clock (instruments/math.ts).
 */
import type { AircraftSpec } from '@/sim/types';
import type { InstrumentReadings } from './readings';

export type Ctx = CanvasRenderingContext2D;

export const FONT_FAMILY = 'Helvetica, Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
export const MONO_FAMILY = '"DejaVu Sans Mono", "Liberation Mono", Menlo, Consolas, monospace';

export interface FacePainter {
  /** Size of the design box the painter draws in. */
  width: number;
  height: number;
  paint(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void;
}

export type PainterSet = Readonly<Record<string, FacePainter>>;

/** Draws one face: clears its rectangle, maps the painter's design box onto it and paints. */
export function paintFace(
  g: Ctx,
  painter: FacePainter,
  rect: readonly [number, number, number, number],
  readings: InstrumentReadings,
  spec: AircraftSpec,
): void {
  const [x, y, w, h] = rect;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.clearRect(x, y, w, h);
  g.translate(x, y);
  g.scale(w / painter.width, h / painter.height);
  painter.paint(g, readings, spec);
  g.restore();
}

/** Point at `radius` from (cx, cy) in the direction `angleDeg` clockwise from 12 o'clock. */
export function polar(cx: number, cy: number, radius: number, angleDeg: number): [number, number] {
  const a = angleDeg * (Math.PI / 180);
  return [cx + radius * Math.sin(a), cy - radius * Math.cos(a)];
}

export function font(size: number, weight: 'normal' | 'bold' = 'normal', mono = false): string {
  return `${weight} ${size}px ${mono ? MONO_FAMILY : FONT_FAMILY}`;
}

export function text(
  g: Ctx,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign = 'center',
  weight: 'normal' | 'bold' = 'normal',
  mono = false,
): void {
  g.font = font(size, weight, mono);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(value, x, y);
}

export function line(g: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, width: number): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}

export function fillRect(g: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

export function strokeRect(g: Ctx, x: number, y: number, w: number, h: number, color: string, width: number): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.strokeRect(x, y, w, h);
}

export function circle(g: Ctx, cx: number, cy: number, radius: number, fill: string | null, stroke?: string, width = 1): void {
  g.beginPath();
  g.arc(cx, cy, radius, 0, Math.PI * 2);
  if (fill !== null) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke !== undefined) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
  }
}

/** Arc between two dial angles (clockwise from 12 o'clock). */
export function dialArc(
  g: Ctx,
  cx: number,
  cy: number,
  radius: number,
  fromDeg: number,
  toDeg: number,
  color: string,
  width: number,
): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.arc(cx, cy, radius, ((fromDeg - 90) * Math.PI) / 180, ((toDeg - 90) * Math.PI) / 180);
  g.stroke();
}

/** A radial tick from `inner` to `outer` at a dial angle. */
export function tick(g: Ctx, cx: number, cy: number, inner: number, outer: number, angleDeg: number, color: string, width: number): void {
  const [x0, y0] = polar(cx, cy, inner, angleDeg);
  const [x1, y1] = polar(cx, cy, outer, angleDeg);
  line(g, x0, y0, x1, y1, color, width);
}

/**
 * A tapered pointer from the hub towards `angleDeg`.
 * @param tail length behind the hub.
 */
export function needle(
  g: Ctx,
  cx: number,
  cy: number,
  angleDeg: number,
  length: number,
  width: number,
  color: string,
  tail = 0,
): void {
  g.save();
  g.translate(cx, cy);
  g.rotate((angleDeg * Math.PI) / 180);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-width / 2, tail);
  g.lineTo(-width / 2, -length + width * 1.6);
  g.lineTo(0, -length);
  g.lineTo(width / 2, -length + width * 1.6);
  g.lineTo(width / 2, tail);
  g.closePath();
  g.fill();
  g.restore();
}

/** Closed polygon from flat [x0, y0, x1, y1, ...] coordinates. */
export function polygon(g: Ctx, points: readonly number[], fill: string | null, stroke?: string, width = 1): void {
  g.beginPath();
  g.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) {
    g.lineTo(points[i], points[i + 1]);
  }
  g.closePath();
  if (fill !== null) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke !== undefined) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
  }
}

/** Runs `body` clipped to a rectangle. */
export function clipped(g: Ctx, x: number, y: number, w: number, h: number, body: () => void): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  body();
  g.restore();
}

/** Runs `body` clipped to a circle. */
export function clippedCircle(g: Ctx, cx: number, cy: number, radius: number, body: () => void): void {
  g.save();
  g.beginPath();
  g.arc(cx, cy, radius, 0, Math.PI * 2);
  g.clip();
  body();
  g.restore();
}

/** Formats a number with a fixed count of digits, padded with zeros (negative numbers keep their sign). */
export function padded(value: number, digits: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  return sign + String(Math.abs(rounded)).padStart(digits, '0');
}
