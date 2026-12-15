/**
 * Building blocks of the electronic displays (Garmin G1000 NXi, Airbus and Boeing): artificial
 * horizon with pitch ladder and roll scale, vertical tapes with rolling readouts, heading tape,
 * compass rose, N1 dial and VSI. Each painter passes its own colours and proportions.
 */
import {
  clamp,
  compassLabel,
  dialAngle,
  headingTicks,
  horizonTransform,
  tapeOffset,
  tapeTicks,
  wrap360,
  type DialScale,
} from './math';
import { circle, clipped, dialArc, font, line, needle, padded, polar, polygon, text, tick, type Ctx } from './draw';

export interface HorizonStyle {
  sky: string;
  ground: string;
  horizon: string;
  ladder: string;
  /** Pixels per degree of pitch. */
  pxPerDeg: number;
  /** Half width of the 10-degree ladder lines. */
  ladderHalfWidth: number;
  labelSize: number;
  /** Draw labels on both sides of the 10-degree lines. */
  labels: boolean;
  /** Pitch range drawn either side of the present attitude, degrees. */
  ladderRangeDeg: number;
}

/**
 * Sky, ground, horizon line and pitch ladder for an attitude, centred on (cx, cy), clipped to
 * the rectangle (x, y, w, h).
 */
export function drawHorizon(
  g: Ctx,
  cx: number,
  cy: number,
  clip: readonly [number, number, number, number],
  pitchDeg: number,
  rollDeg: number,
  style: HorizonStyle,
): void {
  const { rotationRad, offsetPx } = horizonTransform(pitchDeg, rollDeg, style.pxPerDeg);
  const big = 4000;
  clipped(g, clip[0], clip[1], clip[2], clip[3], () => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rotationRad);
    g.translate(0, offsetPx);
    g.fillStyle = style.sky;
    g.fillRect(-big, -big, 2 * big, big);
    g.fillStyle = style.ground;
    g.fillRect(-big, 0, 2 * big, big);
    line(g, -big, 0, big, 0, style.horizon, 2.5);
    // Pitch ladder: 2.5 degree steps near the attitude, labels every 10 degrees.
    const centre = Math.round(pitchDeg / 2.5) * 2.5;
    for (let p = centre - style.ladderRangeDeg; p <= centre + style.ladderRangeDeg + 1e-6; p += 2.5) {
      const deg = Math.round(p * 10) / 10;
      if (Math.abs(deg) < 0.1 || Math.abs(deg) > 90) {
        continue;
      }
      const y = -deg * style.pxPerDeg;
      const isTen = Math.abs(deg % 10) < 0.01;
      const isFive = Math.abs(deg % 5) < 0.01;
      const half = isTen ? style.ladderHalfWidth : isFive ? style.ladderHalfWidth * 0.5 : style.ladderHalfWidth * 0.25;
      line(g, -half, y, half, y, style.ladder, isTen ? 2.4 : 1.8);
      if (isTen && style.labels) {
        const label = String(Math.abs(deg));
        text(g, label, -half - style.labelSize * 0.9, y, style.labelSize, style.ladder, 'center', 'bold');
        text(g, label, half + style.labelSize * 0.9, y, style.labelSize, style.ladder, 'center', 'bold');
      }
    }
    g.restore();
  });
}

export interface RollScaleStyle {
  radius: number;
  color: string;
  /** Pointer colour (moves with the roll). */
  pointer: string;
  /** Ticks at these bank angles (both sides). */
  marks: readonly number[];
  /** Draw a sideslip trapezoid under the pointer. */
  slip: boolean;
  /** true: the scale is fixed and the pointer turns (Airbus, Boeing); false: the scale turns. */
  fixedScale: boolean;
}

/** Bank scale arc above the horizon, the bank pointer and the sideslip index. */
export function drawRollScale(g: Ctx, cx: number, cy: number, rollDeg: number, slipBall: number, style: RollScaleStyle): void {
  const r = style.radius;
  g.save();
  g.translate(cx, cy);
  if (!style.fixedScale) {
    g.rotate((-rollDeg * Math.PI) / 180);
  }
  dialArc(g, 0, 0, r, -60, 60, style.color, 2);
  for (const mark of style.marks) {
    for (const side of [-1, 1]) {
      const length = mark === 30 || mark === 60 ? 16 : 9;
      if (mark === 45) {
        // Small triangles at 45 degrees.
        const [x, y] = polar(0, 0, r, side * mark);
        const [x2, y2] = polar(0, 0, r - 9, side * mark - 1.8);
        const [x3, y3] = polar(0, 0, r - 9, side * mark + 1.8);
        polygon(g, [x, y, x2, y2, x3, y3], null, style.color, 1.6);
      } else {
        tick(g, 0, 0, r, r + length, side * mark, style.color, 2.4);
      }
    }
  }
  // Zero mark: a fixed triangle pointing down at the top of the arc.
  polygon(g, [0, -r, -9, -r - 14, 9, -r - 14], style.color);
  g.restore();

  // Pointer.
  g.save();
  g.translate(cx, cy);
  if (style.fixedScale) {
    g.rotate((-rollDeg * Math.PI) / 180);
  }
  polygon(g, [0, -r + 1, -10, -r + 17, 10, -r + 17], style.pointer);
  if (style.slip) {
    const offset = clamp(slipBall, -1, 1) * 14;
    polygon(g, [offset - 12, -r + 20, offset + 12, -r + 20, offset + 15, -r + 27, offset - 15, -r + 27], style.pointer);
  }
  g.restore();
}

export interface TapeStyle {
  background: string;
  tick: string;
  label: string;
  labelSize: number;
  /** Pixels per unit (knot or foot). */
  pxPerUnit: number;
  /** Units between ticks, and how many ticks between labels. */
  step: number;
  labelEvery: number;
  /** Ticks on the 'left' or 'right' edge of the tape. */
  tickSide: 'left' | 'right';
  tickLength: number;
  /** Labels are value / labelDivisor (Airbus altitude tape shows hundreds). */
  labelDivisor: number;
  /** Lowest value drawn (the airspeed tape stops at 30 kt on Airbus, 20 kt on the G1000). */
  min: number;
}

/** A vertical tape centred on `value` in the rectangle (x, y, w, h); the readout is drawn by the caller. */
export function drawTape(g: Ctx, x: number, y: number, w: number, h: number, value: number, style: TapeStyle): void {
  const cy = y + h / 2;
  clipped(g, x, y, w, h, () => {
    g.fillStyle = style.background;
    g.fillRect(x, y, w, h);
    const ticks = tapeTicks(Math.max(value, style.min), h / 2 + 30, style.pxPerUnit, style.step, style.labelEvery, style.min);
    for (const t of ticks) {
      const ty = cy + t.y;
      const length = t.major ? style.tickLength : style.tickLength * 0.6;
      if (style.tickSide === 'right') {
        line(g, x + w - length, ty, x + w, ty, style.tick, 2.2);
      } else {
        line(g, x, ty, x + length, ty, style.tick, 2.2);
      }
      if (t.major) {
        const labelX = style.tickSide === 'right' ? x + w - style.tickLength - 6 : x + style.tickLength + 6;
        text(
          g,
          String(Math.round(t.value / style.labelDivisor)),
          labelX,
          ty,
          style.labelSize,
          style.label,
          style.tickSide === 'right' ? 'right' : 'left',
          'bold',
        );
      }
    }
  });
}

/** A coloured band along a tape between two values (speed limits). */
export function tapeBand(
  g: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  centreValue: number,
  pxPerUnit: number,
  from: number,
  to: number,
  color: string | CanvasPattern,
): void {
  const cy = y + h / 2;
  const top = cy + tapeOffset(to, centreValue, pxPerUnit);
  const bottom = cy + tapeOffset(from, centreValue, pxPerUnit);
  clipped(g, x, y, w, h, () => {
    g.fillStyle = color;
    g.fillRect(x, Math.max(top, y - 10), w, Math.min(bottom, y + h + 10) - Math.max(top, y - 10));
  });
}

/** Red-and-black "barber pole" pattern for the overspeed band. */
export function barberPole(g: Ctx, x: number, y: number, w: number, h: number, red: string): void {
  clipped(g, x, y, w, h, () => {
    g.fillStyle = '#000';
    g.fillRect(x, y, w, h);
    g.fillStyle = red;
    const step = w * 2;
    for (let yy = y - (y % step) - step; yy < y + h; yy += step) {
      g.fillRect(x, yy, w, w);
    }
  });
}

/**
 * Rolling-drum readout: the last `rollDigits` digits scroll smoothly with the value, the rest
 * are fixed. Draws inside the box (x, y, w, h); text is right-aligned.
 * @param step value of one detent of the rolling drum (1 for speed, 20 for an altitude drum).
 */
export function drumReadout(
  g: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  value: number,
  options: { size: number; color: string; rollWidth: number; step: number; rollDigits: number; fixedDigits: number; mono?: boolean },
): void {
  const { size, color, rollWidth, step, rollDigits, fixedDigits } = options;
  const v = Math.max(0, value);
  const rollModulo = 10 ** rollDigits;
  const fixedPart = Math.floor(v / rollModulo);
  const rolling = v - fixedPart * rollModulo;
  const cy = y + h / 2;
  clipped(g, x, y, w, h, () => {
    // Fixed digits.
    if (fixedDigits > 0) {
      const fixedText = fixedPart === 0 && fixedDigits > 1 ? '' : String(fixedPart);
      text(g, fixedText, x + w - rollWidth - 2, cy, size, color, 'right', 'bold', options.mono ?? true);
    }
    // Rolling drum: the current, next and previous steps.
    const position = rolling / step;
    const base = Math.floor(position);
    const fraction = position - base;
    const lineHeight = size * 1.05;
    for (let k = -1; k <= 2; k += 1) {
      const drumValue = ((base + k) * step + rollModulo * 10) % rollModulo;
      const label = padded(drumValue, rollDigits);
      const yy = cy + (fraction - k) * lineHeight;
      text(g, label, x + w - 3, yy, size, color, 'right', 'bold', options.mono ?? true);
    }
  });
}

export interface HeadingTapeStyle {
  background: string;
  color: string;
  labelSize: number;
  pxPerDeg: number;
  index: string;
}

/** Horizontal heading tape (Airbus PFD bottom): ticks every 5 degrees, labels every 10 in tens. */
export function drawHeadingTape(g: Ctx, x: number, y: number, w: number, h: number, headingDeg: number, style: HeadingTapeStyle): void {
  const cx = x + w / 2;
  clipped(g, x, y, w, h, () => {
    g.fillStyle = style.background;
    g.fillRect(x, y, w, h);
    for (const t of headingTicks(headingDeg, w / 2 / style.pxPerDeg + 5, 5, 2)) {
      const tx = cx + t.offsetDeg * style.pxPerDeg;
      line(g, tx, y, tx, y + (t.major ? h * 0.32 : h * 0.18), style.color, 2);
      if (t.major) {
        const tens = Math.round(wrap360(t.headingDeg) / 10) % 36;
        const label = tens % 3 === 0 ? String(tens) : String(tens);
        text(g, label, tx, y + h * 0.62, tens % 3 === 0 ? style.labelSize * 1.15 : style.labelSize * 0.9, style.color, 'center', 'bold');
      }
    }
  });
  line(g, cx, y - 8, cx, y + h * 0.5, style.index, 4);
}

export interface RoseStyle {
  color: string;
  labelSize: number;
  /** Draw N/E/S/W letters at the cardinal points (G1000) or numbers only (Airbus, Boeing). */
  letters: boolean;
  tickInner: number;
}

/**
 * A compass rose of radius `radius` turned so that `headingDeg` is at the top. Only the part
 * inside the current clip is visible (ND arc mode clips it).
 */
export function drawRose(g: Ctx, cx: number, cy: number, radius: number, headingDeg: number, style: RoseStyle): void {
  for (let deg = 0; deg < 360; deg += 5) {
    const angle = deg - headingDeg;
    const major = deg % 10 === 0;
    tick(g, cx, cy, radius - (major ? style.tickInner : style.tickInner * 0.55), radius, angle, style.color, major ? 2.4 : 1.6);
    if (deg % 30 === 0) {
      const label = style.letters ? compassLabel(deg) : String(deg / 10);
      const [lx, ly] = polar(cx, cy, radius - style.tickInner - style.labelSize * 0.8, angle);
      g.save();
      g.translate(lx, ly);
      g.rotate((angle * Math.PI) / 180);
      text(g, label, 0, 0, style.labelSize, style.color, 'center', 'bold');
      g.restore();
    }
  }
}

/** Airbus / Boeing style round N1 gauge: arc, red line, needle and digital readout. */
export function drawN1Dial(
  g: Ctx,
  cx: number,
  cy: number,
  radius: number,
  n1: number,
  scale: DialScale,
  colors: { arc: string; needle: string; readout: string; box: string; redline: string },
  readoutSize: number,
): void {
  const from = scale[0][1];
  const to = scale[scale.length - 1][1];
  dialArc(g, cx, cy, radius, from, to, colors.arc, 3);
  for (const value of [20, 40, 60, 80, 100]) {
    tick(g, cx, cy, radius - 8, radius, dialAngle(scale, value), colors.arc, 2);
  }
  for (const value of [50, 100]) {
    const [lx, ly] = polar(cx, cy, radius - 22, dialAngle(scale, value));
    text(g, String(value / 10), lx, ly, readoutSize * 0.55, colors.arc, 'center', 'bold');
  }
  const red = dialAngle(scale, 104);
  dialArc(g, cx, cy, radius + 1, red, to, colors.redline, 6);
  // Filled sector up to the needle, as the Boeing gauges draw it.
  const angle = dialAngle(scale, n1);
  g.fillStyle = 'rgba(180,180,180,0.18)';
  g.beginPath();
  g.moveTo(cx, cy);
  g.arc(cx, cy, radius - 2, ((from - 90) * Math.PI) / 180, ((angle - 90) * Math.PI) / 180);
  g.closePath();
  g.fill();
  needle(g, cx, cy, angle, radius - 2, 4, colors.needle);
  g.strokeStyle = colors.box;
  g.lineWidth = 2;
  const boxW = readoutSize * 3.3;
  const boxH = readoutSize * 1.35;
  g.strokeRect(cx + radius * 0.05, cy - radius * 0.62, boxW, boxH);
  text(g, n1.toFixed(1), cx + radius * 0.05 + boxW - 4, cy - radius * 0.62 + boxH / 2, readoutSize, colors.readout, 'right', 'bold', true);
}

/** Small helper used by several painters: a filled triangle pointing in a direction. */
export function arrowHead(g: Ctx, x: number, y: number, size: number, direction: 'up' | 'down' | 'left' | 'right', color: string): void {
  switch (direction) {
    case 'up':
      polygon(g, [x, y - size, x - size, y + size * 0.6, x + size, y + size * 0.6], color);
      break;
    case 'down':
      polygon(g, [x, y + size, x - size, y - size * 0.6, x + size, y - size * 0.6], color);
      break;
    case 'left':
      polygon(g, [x - size, y, x + size * 0.6, y - size, x + size * 0.6, y + size], color);
      break;
    default:
      polygon(g, [x + size, y, x - size * 0.6, y - size, x - size * 0.6, y + size], color);
  }
}

/** Draws a small round lamp (gear lights, annunciators). */
export function lamp(g: Ctx, cx: number, cy: number, radius: number, on: boolean, onColor: string, offColor = '#1a1d20'): void {
  circle(g, cx, cy, radius, on ? onColor : offColor, '#000', 2);
  if (on) {
    circle(g, cx - radius * 0.3, cy - radius * 0.3, radius * 0.35, 'rgba(255,255,255,0.35)');
  }
}

export { font };
