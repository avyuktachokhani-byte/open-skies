/**
 * Fighter displays: the conformal head-up display (F-16C, F/A-18E, Typhoon, Su-27 ILS-31), the
 * F-35A helmet symbology, multifunction display pages (flight, engine), the F-35A panoramic
 * cockpit display, the gear / flap / speedbrake indicator and the standby instruments.
 *
 * Only what the simulation computes is shown. Pages for systems it does not simulate (radar,
 * stores, datalink, fuel quantity, warnings panels) stay dark.
 *
 * HUD symbology (after the F-16 and F/A-18 HUD descriptions in cockpits.md): boresight cross,
 * flight-path marker, pitch ladder (solid above the horizon, dashed below, 5-degree steps),
 * airspeed and altitude scales with boxed readouts, heading scale, normal acceleration with the
 * max-g memory, Mach, angle of attack and vertical velocity. The Su-27's ILS-31 shows the same
 * quantities in metric units: indicated airspeed km/h on the left, heading in tens of degrees at
 * the top, altitude in metres to the right of the heading, the pitch ladder offset right.
 */
import type { AircraftSpec } from '@/sim/types';
import { HUD_ASPECT, HUD_OPTICS, hudProject, hudPxPerDeg, type HudOptics } from './hudOptics';
import { clamp, headingTicks, horizonTransform } from './math';
import { circle, clipped, dialArc, fillRect, line, needle, padded, polar, polygon, strokeRect, text, tick, type Ctx, type FacePainter, type PainterSet } from './draw';
import type { InstrumentReadings } from './readings';

const HUD_GREEN = 'rgba(96, 255, 128, 0.95)';
const HUD_DIM = 'rgba(96, 255, 128, 0.55)';
const MFD_WHITE = '#e9f0f2';
const MFD_GREEN = '#46e46a';
const MFD_CYAN = '#3fd8f0';
const MFD_AMBER = '#ffb020';
const MFD_RED = '#ff3b30';
const MFD_SKY = '#1d6fb8';
const MFD_GROUND = '#7a4a22';
const SCREEN = '#020405';

const M_PER_FT = 0.3048;
const KMH_PER_KT = 1.852;

// ------------------------------------------------------------------------------------- HUD

const HUD_W = 480;
const HUD_H = HUD_W / HUD_ASPECT;

function metric(spec: AircraftSpec): boolean {
  return spec.id === 'su27';
}

function hudText(g: Ctx, value: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center'): void {
  text(g, value, x, y, size, HUD_GREEN, align, 'bold', true);
}

/** Dashed line (pitch ladder below the horizon). */
function dashed(g: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, width: number): void {
  g.save();
  g.setLineDash([7, 5]);
  line(g, x0, y0, x1, y1, color, width);
  g.restore();
}

/**
 * Pitch ladder and horizon about the boresight point (bx, by), rotated with the bank. Each rung
 * sits at its pitch angle relative to the nose; the gap in the middle keeps the centre clear.
 */
function pitchLadder(g: Ctx, bx: number, by: number, pxPerDeg: number, r: InstrumentReadings, offsetX: number, color: string): void {
  const { rotationRad, offsetPx } = horizonTransform(clamp(r.pitchDeg, -90, 90), r.rollDeg, pxPerDeg);
  g.save();
  g.translate(bx, by);
  g.rotate(rotationRad);
  g.translate(offsetX, offsetPx);
  // Horizon line with a gap.
  line(g, -230, 0, -40, 0, color, 2.4);
  line(g, 40, 0, 230, 0, color, 2.4);
  const first = Math.ceil((r.pitchDeg - 28) / 5) * 5;
  for (let p = first; p <= r.pitchDeg + 28; p += 5) {
    if (p === 0 || p < -90 || p > 90) continue;
    const y = -p * pxPerDeg;
    const half = 62;
    const gap = 26;
    const tickDir = p > 0 ? 8 : -8;
    if (p > 0) {
      line(g, -half, y, -gap, y, color, 2);
      line(g, gap, y, half, y, color, 2);
    } else {
      dashed(g, -half, y, -gap, y, color, 2);
      dashed(g, gap, y, half, y, color, 2);
    }
    line(g, -half, y, -half, y + tickDir, color, 2);
    line(g, half, y, half, y + tickDir, color, 2);
    text(g, String(Math.abs(p)), -half - 16, y, 13, color, 'center', 'bold', true);
    text(g, String(Math.abs(p)), half + 16, y, 13, color, 'center', 'bold', true);
  }
  g.restore();
}

/** Flight-path marker: a circle with wings and a tail. */
function flightPathMarker(g: Ctx, x: number, y: number, color: string): void {
  circle(g, x, y, 8, null, color, 2.2);
  line(g, x - 22, y, x - 8, y, color, 2.2);
  line(g, x + 8, y, x + 22, y, color, 2.2);
  line(g, x, y - 8, x, y - 17, color, 2.2);
}

/** Boresight (gun cross / waterline). */
function boresight(g: Ctx, x: number, y: number, color: string): void {
  line(g, x - 12, y, x - 4, y, color, 2);
  line(g, x + 4, y, x + 12, y, color, 2);
  line(g, x, y - 12, x, y - 4, color, 2);
  line(g, x, y + 4, x, y + 12, color, 2);
}

/** A vertical scale with a boxed readout (airspeed left, altitude right). */
function hudScale(
  g: Ctx,
  x: number,
  cy: number,
  height: number,
  value: number,
  unitsPerTick: number,
  ticksPerLabel: number,
  pxPerTick: number,
  side: 'left' | 'right',
  label: (v: number) => string,
  readout: string,
): void {
  const dir = side === 'left' ? -1 : 1;
  clipped(g, x - 70, cy - height / 2, 140, height, () => {
    const first = Math.floor((value - (height / 2 / pxPerTick) * unitsPerTick) / unitsPerTick);
    const last = Math.ceil((value + (height / 2 / pxPerTick) * unitsPerTick) / unitsPerTick);
    for (let i = first; i <= last; i += 1) {
      const v = i * unitsPerTick;
      if (v < 0) continue;
      const y = cy - ((v - value) / unitsPerTick) * pxPerTick;
      const major = i % ticksPerLabel === 0;
      line(g, x, y, x + dir * (major ? 12 : 6), y, HUD_GREEN, 2);
      if (major) hudText(g, label(v), x + dir * 18, y, 12, side === 'left' ? 'right' : 'left');
    }
  });
  // Readout box on the inner side.
  const bw = 62;
  const bx = side === 'left' ? x + 6 : x - 6 - bw;
  fillRect(g, bx, cy - 12, bw, 24, 'rgba(0,0,0,0.0)');
  strokeRect(g, bx, cy - 12, bw, 24, HUD_GREEN, 2);
  hudText(g, readout, bx + bw / 2, cy + 1, 15);
}

function hudHeadingScale(g: Ctx, cx: number, y: number, halfWidth: number, headingDeg: number, pxPerDeg: number, tens: boolean): void {
  clipped(g, cx - halfWidth, y - 20, 2 * halfWidth, 40, () => {
    for (const t of headingTicks(headingDeg, halfWidth / pxPerDeg + 5, 5, 2)) {
      const x = cx + t.offsetDeg * pxPerDeg;
      line(g, x, y, x, y + (t.major ? 10 : 5), HUD_GREEN, 2);
      if (t.major) {
        const v = Math.round(t.headingDeg / 10) % 36;
        hudText(g, tens ? String(v) : padded(v === 0 ? 36 : v, 2), x, y - 9, 12);
      }
    }
  });
  polygon(g, [cx, y + 12, cx - 6, y + 22, cx + 6, y + 22], HUD_GREEN);
}

function paintHud(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  const o: HudOptics | undefined = HUD_OPTICS[spec.id];
  if (o === undefined) return;
  const w = HUD_W;
  const h = HUD_H;
  const pxPerDeg = hudPxPerDeg(o, h);
  const [bx, by] = hudProject(o, w, h, 0, 0);
  const su = metric(spec);
  boresight(g, bx, by, HUD_GREEN);
  // The ILS-31 ladder sits right of the boresight; western HUDs centre it on the flight-path marker's azimuth.
  pitchLadder(g, bx, by, pxPerDeg, r, su ? 40 : 0, HUD_DIM);
  // Flight-path marker: the velocity vector is alpha below and beta beside the nose.
  const [fx, fy] = hudProject(o, w, h, clamp(r.betaDeg, -12, 12), -clamp(r.alphaDeg, -10, 25));
  flightPathMarker(g, clamp(fx, 30, w - 30), clamp(fy, 30, h - 30), HUD_GREEN);

  const cy = h * 0.5;
  if (su) {
    const kmh = r.iasKt * KMH_PER_KT;
    const altM = r.altFt * M_PER_FT;
    hudScale(g, 70, cy, 200, kmh, 10, 10, 4, 'left', (v) => String(v / 100), String(Math.round(kmh)));
    hudHeadingScale(g, w / 2 - 40, 34, 110, r.headingDeg, 4, true);
    hudText(g, String(Math.round(altM / 10) * 10), w / 2 + 110, 28, 16, 'left');
    hudText(g, `${r.gLoad.toFixed(1)}`, 40, 40, 15, 'left');
    hudText(g, `M ${r.mach.toFixed(2)}`, 40, h - 70, 14, 'left');
    hudText(g, `α ${r.alphaDeg.toFixed(0)}`, 40, h - 48, 14, 'left');
    hudText(g, `${Math.round((r.vsFpm * M_PER_FT) / 60)}`, w - 40, h - 48, 14, 'right');
  } else {
    hudScale(g, 64, cy, 220, r.iasKt, 10, 5, 7, 'left', (v) => String(v), String(Math.round(r.iasKt)));
    hudScale(g, w - 64, cy, 220, r.altFt, 100, 5, 7, 'right', (v) => (v / 1000).toFixed(1), String(Math.round(r.altFt / 10) * 10));
    hudHeadingScale(g, w / 2, h - 46, 120, r.headingDeg, 6, false);
    hudText(g, r.gLoad.toFixed(1), 30, 34, 15, 'left');
    hudText(g, r.maxGLoad.toFixed(1), 30, cy + 140, 13, 'left');
    hudText(g, `M ${r.mach.toFixed(2)}`, 30, cy + 122, 13, 'left');
    hudText(g, `α ${r.alphaDeg.toFixed(1)}`, 30, 54, 13, 'left');
    hudText(g, `VV ${Math.round(r.vsFpm / 10) * 10}`, w - 30, cy - 128, 13, 'right');
    if (r.afterburner === 'lit' || r.afterburner === 'lighting') hudText(g, 'AB', w - 30, 34, 14, 'right');
    else if (r.powerLevel !== null && r.powerLevel >= 49.5) hudText(g, 'MIL', w - 30, 34, 14, 'right');
  }
  if (r.limiterActive) hudText(g, 'LIMIT', w / 2, by - 70, 14);
  if (r.gear.leverDown) hudText(g, 'GEAR', w / 2, h - 18, 12);
}

// ------------------------------------------------------------------------------------- HMD

export const HMD_W = 680;
export const HMD_H = 500;

/** F-35A helmet: boxed speed, altitude and heading fixed in view; ladder and flight-path marker when looking ahead. */
function paintHmd(g: Ctx, r: InstrumentReadings): void {
  const w = HMD_W;
  const h = HMD_H;
  // 40 x 30 degree field: the face spans tan(+-20 deg) x tan(+-15 deg) one metre out.
  const pxPerDeg = (w / (2 * Math.tan((20 * Math.PI) / 180))) * Math.tan(Math.PI / 180);
  const lookAhead = Math.abs(r.lookYawDeg) < 18 && Math.abs(r.lookPitchDeg) < 14;
  if (lookAhead) {
    // Aircraft-stabilised symbols move opposite to the head.
    const bx = w / 2 - r.lookYawDeg * pxPerDeg;
    const by = h / 2 + r.lookPitchDeg * pxPerDeg;
    clipped(g, 120, 60, w - 240, h - 120, () => {
      pitchLadder(g, bx, by, pxPerDeg, r, 0, HUD_DIM);
      boresight(g, bx, by, HUD_GREEN);
      flightPathMarker(g, bx + clamp(r.betaDeg, -12, 12) * pxPerDeg, by + clamp(r.alphaDeg, -10, 25) * pxPerDeg, HUD_GREEN);
    });
  }
  const box = (x: number, y: number, value: string, label: string): void => {
    strokeRect(g, x - 48, y - 15, 96, 30, HUD_GREEN, 2);
    hudText(g, value, x, y + 1, 17);
    text(g, label, x, y + 27, 11, HUD_GREEN, 'center', 'bold', true);
  };
  box(80, h / 2, String(Math.round(r.iasKt)), 'KCAS');
  box(w - 80, h / 2, String(Math.round(r.altFt / 10) * 10), 'FT');
  box(w / 2, 34, padded(Math.round(r.headingDeg) % 360, 3), 'HDG');
  hudText(g, `M ${r.mach.toFixed(2)}`, 80, h / 2 + 62, 14);
  hudText(g, `G ${r.gLoad.toFixed(1)}`, 80, h / 2 - 50, 14);
  hudText(g, `α ${r.alphaDeg.toFixed(1)}`, 80, h / 2 + 84, 14);
  hudText(g, `VV ${Math.round(r.vsFpm / 10) * 10}`, w - 80, h / 2 + 62, 14);
  if (r.afterburner === 'lit' || r.afterburner === 'lighting') hudText(g, 'AB', w - 80, h / 2 - 50, 14);
  if (r.limiterActive) hudText(g, 'LIMIT', w / 2, h - 60, 14);
  if (r.gear.leverDown) hudText(g, 'GEAR', w / 2, h - 34, 13);
}

// ------------------------------------------------------------------------------------- MFD pages

/** Flight page: attitude with speed, altitude, heading, vertical speed, g, Mach and AoA. */
function flightPage(g: Ctx, r: InstrumentReadings, x: number, y: number, w: number, h: number): void {
  fillRect(g, x, y, w, h, SCREEN);
  const cx = x + w / 2;
  const cy = y + h * 0.48;
  const px = h / 70;
  const { rotationRad, offsetPx } = horizonTransform(clamp(r.pitchDeg, -90, 90), r.rollDeg, px);
  clipped(g, x + w * 0.2, y + h * 0.14, w * 0.6, h * 0.66, () => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rotationRad);
    g.translate(0, offsetPx);
    fillRect(g, -2000, -2000, 4000, 2000, MFD_SKY);
    fillRect(g, -2000, 0, 4000, 2000, MFD_GROUND);
    line(g, -2000, 0, 2000, 0, MFD_WHITE, 2);
    for (let p = -30; p <= 30; p += 10) {
      if (p === 0) continue;
      line(g, -w * 0.08, -p * px, w * 0.08, -p * px, MFD_WHITE, 1.6);
      text(g, String(Math.abs(p)), w * 0.12, -p * px, h * 0.035, MFD_WHITE, 'center', 'bold');
    }
    g.restore();
  });
  // Aircraft symbol.
  line(g, cx - w * 0.12, cy, cx - w * 0.04, cy, MFD_AMBER, 3);
  line(g, cx + w * 0.04, cy, cx + w * 0.12, cy, MFD_AMBER, 3);
  circle(g, cx, cy, 3, MFD_AMBER);
  const s = h * 0.05;
  const boxed = (bx: number, by: number, value: string, label: string, color = MFD_WHITE): void => {
    strokeRect(g, bx - w * 0.085, by - s * 0.7, w * 0.17, s * 1.4, color, 1.6);
    text(g, value, bx, by, s, color, 'center', 'bold', true);
    text(g, label, bx, by + s * 1.25, s * 0.6, MFD_CYAN, 'center', 'bold');
  };
  boxed(x + w * 0.1, cy, String(Math.round(r.iasKt)), 'KCAS');
  boxed(x + w * 0.9, cy, String(Math.round(r.altFt / 10) * 10), 'FT');
  boxed(cx, y + h * 0.07, padded(Math.round(r.headingDeg) % 360, 3), 'HDG');
  text(g, `M ${r.mach.toFixed(2)}`, x + w * 0.1, cy + s * 3, s * 0.8, MFD_GREEN, 'center', 'bold', true);
  text(g, `G ${r.gLoad.toFixed(1)}`, x + w * 0.1, cy - s * 2.4, s * 0.8, MFD_GREEN, 'center', 'bold', true);
  text(g, `α ${r.alphaDeg.toFixed(1)}`, x + w * 0.1, cy + s * 4.2, s * 0.8, MFD_GREEN, 'center', 'bold', true);
  text(g, `VS ${Math.round(r.vsFpm / 10) * 10}`, x + w * 0.9, cy + s * 3, s * 0.8, MFD_GREEN, 'center', 'bold', true);
  // Heading scale along the bottom.
  const hy = y + h * 0.9;
  clipped(g, x + w * 0.15, hy - s, w * 0.7, s * 2, () => {
    for (const t of headingTicks(r.headingDeg, 40, 5, 2)) {
      const tx = cx + t.offsetDeg * (w * 0.35 / 40);
      line(g, tx, hy - s * 0.6, tx, hy - s * (t.major ? 0.1 : 0.35), MFD_WHITE, 1.5);
      if (t.major) text(g, padded(Math.round(t.headingDeg / 10) % 36, 2), tx, hy + s * 0.4, s * 0.6, MFD_WHITE, 'center', 'bold');
    }
  });
  polygon(g, [cx, hy - s * 0.65, cx - 5, hy - s, cx + 5, hy - s], MFD_AMBER);
}

/** Arc gauge 0..max with a value and a label. */
function arcGauge(g: Ctx, cx: number, cy: number, radius: number, value: number | null, max: number, label: string, unit: string, redFrom?: number): void {
  const a = (v: number) => -120 + (clamp(v, 0, max) / max) * 240;
  dialArc(g, cx, cy, radius, -120, 120, MFD_WHITE, 2);
  if (redFrom !== undefined) dialArc(g, cx, cy, radius, a(redFrom), 120, MFD_RED, 3);
  for (let i = 0; i <= 10; i += 1) tick(g, cx, cy, radius - (i % 5 === 0 ? 10 : 5), radius, -120 + i * 24, MFD_WHITE, 1.5);
  if (value !== null && Number.isFinite(value)) {
    needle(g, cx, cy, a(value), radius - 4, 4, MFD_GREEN, 0);
    text(g, unit === '%' ? String(Math.round(value)) : value.toFixed(0), cx, cy + radius * 0.55, radius * 0.32, MFD_GREEN, 'center', 'bold', true);
  } else {
    text(g, '---', cx, cy + radius * 0.55, radius * 0.3, MFD_AMBER, 'center', 'bold', true);
  }
  text(g, label, cx, cy - radius * 0.35, radius * 0.24, MFD_CYAN, 'center', 'bold');
  text(g, unit, cx, cy + radius * 0.85, radius * 0.2, MFD_CYAN, 'center', 'bold');
}

function lampBox(g: Ctx, x: number, y: number, w: number, h: number, label: string, on: boolean, color: string): void {
  fillRect(g, x, y, w, h, on ? color : '#14181b');
  strokeRect(g, x, y, w, h, '#3c444a', 1.5);
  text(g, label, x + w / 2, y + h / 2, h * 0.5, on ? '#06110a' : '#4a5258', 'center', 'bold');
}

/** Engine page: core RPM, nozzle position, power and afterburner, plus gear, flaps, speedbrake. */
function enginePage(g: Ctx, r: InstrumentReadings, spec: AircraftSpec, x: number, y: number, w: number, h: number): void {
  fillRect(g, x, y, w, h, SCREEN);
  const twin = spec.geometry.engines.length > 1;
  const rad = Math.min(w, h) * (twin ? 0.15 : 0.19);
  const row = y + h * 0.27;
  const engines = twin ? [x + w * 0.25, x + w * 0.75] : [x + w * 0.5];
  for (const ex of engines) {
    arcGauge(g, ex - (twin ? 0 : w * 0.22), row, rad, r.engineRpm, 110, 'RPM', '%', 100);
    arcGauge(g, ex + (twin ? 0 : w * 0.22), row + (twin ? rad * 2.3 : 0), rad, r.nozzle === null ? null : r.nozzle * 100, 100, 'NOZ', '%');
  }
  const py = y + h * (twin ? 0.78 : 0.56);
  const ab = r.afterburner === 'lit' || r.afterburner === 'lighting';
  text(g, `PWR ${r.powerLevel === null ? '--' : Math.round(r.powerLevel)}`, x + w * 0.25, py, h * 0.05, MFD_WHITE, 'center', 'bold', true);
  lampBox(g, x + w * 0.55, py - h * 0.035, w * 0.18, h * 0.07, ab ? 'AB' : 'MIL', ab || (r.powerLevel ?? 0) >= 49.5, ab ? MFD_AMBER : MFD_GREEN);
  text(g, `THR ${Math.round(r.throttle * 100)}`, x + w * 0.85, py, h * 0.045, MFD_WHITE, 'center', 'bold', true);
  // Configuration row.
  const cy = y + h * (twin ? 0.9 : 0.75);
  const gear = r.gear;
  text(g, 'GEAR', x + w * 0.14, cy, h * 0.04, MFD_CYAN, 'center', 'bold');
  text(g, gear.state === 'down' ? 'DN' : gear.state === 'up' ? 'UP' : 'TRNS', x + w * 0.14, cy + h * 0.055, h * 0.05, gear.unsafe ? MFD_RED : gear.green ? MFD_GREEN : MFD_WHITE, 'center', 'bold', true);
  text(g, 'FLAP', x + w * 0.4, cy, h * 0.04, MFD_CYAN, 'center', 'bold');
  text(g, r.flaps.selectedLabel, x + w * 0.4, cy + h * 0.055, h * 0.045, r.flaps.inTransit ? MFD_AMBER : MFD_GREEN, 'center', 'bold', true);
  text(g, 'SPD BRK', x + w * 0.66, cy, h * 0.04, MFD_CYAN, 'center', 'bold');
  text(g, `${Math.round(r.spoilerPos * 100)}%`, x + w * 0.66, cy + h * 0.055, h * 0.045, r.spoilerPos > 0.02 ? MFD_AMBER : MFD_GREEN, 'center', 'bold', true);
  text(g, 'LEF', x + w * 0.88, cy, h * 0.04, MFD_CYAN, 'center', 'bold');
  text(g, r.lefDeg === null ? '--' : `${Math.round(r.lefDeg)}°`, x + w * 0.88, cy + h * 0.055, h * 0.045, MFD_GREEN, 'center', 'bold', true);
}

function paintFlightPage(g: Ctx, r: InstrumentReadings): void {
  flightPage(g, r, 0, 0, 400, 400);
}

function paintEnginePage(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  enginePage(g, r, spec, 0, 0, 400, 400);
}

/** A display whose system is not simulated: powered but blank. */
function paintDark(g: Ctx): void {
  fillRect(g, 0, 0, 400, 400, SCREEN);
}

/** F-35A panoramic cockpit display (20 x 8 in): flight and engine portals; the sensor portals stay dark. */
function paintPcd(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  fillRect(g, 0, 0, 1000, 400, SCREEN);
  flightPage(g, r, 4, 4, 242, 392);
  enginePage(g, r, spec, 254, 4, 242, 392);
  // Two dark sensor portals.
  strokeRect(g, 506, 6, 488, 388, '#101618', 2);
  line(g, 500, 0, 500, 400, '#1a2024', 3);
  line(g, 250, 0, 250, 400, '#1a2024', 3);
}

// ------------------------------------------------------------------------------------- gear panel, standby

function paintGearPanel(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 200, 200, '#101214');
  const gear = r.gear;
  const lamp = (cx: number, cy: number): void => {
    const color = gear.green ? MFD_GREEN : gear.state === 'transit' || gear.unsafe ? MFD_RED : '#1c2124';
    circle(g, cx, cy, 15, color, '#3a4146', 2);
  };
  lamp(100, 36);
  lamp(62, 78);
  lamp(138, 78);
  text(g, 'GEAR', 100, 112, 15, MFD_WHITE, 'center', 'bold');
  text(g, `FLAPS ${r.flaps.selectedLabel}`, 100, 142, 14, r.flaps.inTransit ? MFD_AMBER : MFD_WHITE, 'center', 'bold');
  text(g, r.spoilerPos > 0.02 ? 'SPD BRK OUT' : 'SPD BRK IN', 100, 172, 13, r.spoilerPos > 0.02 ? MFD_AMBER : '#5d666c', 'center', 'bold');
}

function standbyFace(g: Ctx): void {
  circle(g, 100, 100, 100, '#050505');
  circle(g, 100, 100, 95, '#121314');
}

function paintStandbyAdi(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const { rotationRad, offsetPx } = horizonTransform(clamp(r.pitchDeg, -60, 60), r.rollDeg, 2.2);
  g.save();
  g.beginPath();
  g.arc(100, 100, 92, 0, Math.PI * 2);
  g.clip();
  g.translate(100, 100);
  g.rotate(rotationRad);
  g.translate(0, offsetPx);
  fillRect(g, -400, -400, 800, 400, '#d8d8d4');
  fillRect(g, -400, 0, 800, 400, '#1b1b1b');
  line(g, -400, 0, 400, 0, '#ff8a00', 3);
  for (const p of [-30, -20, -10, 10, 20, 30]) line(g, -20, -p * 2.2, 20, -p * 2.2, p > 0 ? '#111' : '#eee', 2);
  g.restore();
  line(g, 55, 100, 85, 100, '#ffb000', 4);
  line(g, 115, 100, 145, 100, '#ffb000', 4);
  circle(g, 100, 100, 4, '#ffb000');
}

/** Fighter standby airspeed indicator: 80..850 kt on one turn (non-linear like the real dial). */
function paintStandbyAsi(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (kt: number) => {
    const v = clamp(kt, 0, 850);
    return v <= 200 ? (v / 200) * 150 : 150 + ((v - 200) / 650) * 190;
  };
  for (let kt = 0; kt <= 850; kt += 50) {
    tick(g, 100, 100, kt % 100 === 0 ? 74 : 82, 92, a(kt), MFD_WHITE, kt % 100 === 0 ? 2.5 : 1.4);
    if (kt % 100 === 0 && kt > 0) {
      const [x, y] = polar(100, 100, 60, a(kt));
      text(g, String(kt / 10), x, y, 13, MFD_WHITE, 'center', 'bold');
    }
  }
  text(g, 'KNOTS', 100, 130, 10, MFD_WHITE);
  needle(g, 100, 100, a(r.iasKt), 88, 5, MFD_WHITE, 12);
  text(g, `M${r.mach.toFixed(2)}`, 100, 70, 12, MFD_WHITE, 'center', 'bold', true);
  circle(g, 100, 100, 6, '#222');
}

function paintStandbyAlt(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  for (let i = 0; i < 50; i += 1) tick(g, 100, 100, i % 5 === 0 ? 76 : 84, 92, i * 7.2, MFD_WHITE, i % 5 === 0 ? 2.5 : 1.2);
  for (let i = 0; i < 10; i += 1) {
    const [x, y] = polar(100, 100, 64, i * 36);
    text(g, String(i), x, y, 15, MFD_WHITE, 'center', 'bold');
  }
  const alt = Math.max(r.altFt, -1000);
  fillRect(g, 62, 112, 76, 24, '#000');
  text(g, String(Math.round(alt / 10) * 10), 100, 124, 15, MFD_WHITE, 'center', 'bold', true);
  needle(g, 100, 100, ((alt % 1000) / 1000) * 360, 88, 5, MFD_WHITE, 12);
  circle(g, 100, 100, 6, '#222');
}

/** Linear dial angle: `from`..`to` over `a0`..`a1` degrees clockwise from 12 o'clock. */
function dialLinear(value: number, from: number, to: number, a0: number, a1: number): number {
  return a0 + ((clamp(Number.isFinite(value) ? value : from, from, to) - from) / (to - from)) * (a1 - a0);
}

/** Horizontal situation: compass card turning under a fixed lubber line (heading and track). */
function compassCard(g: Ctx, cx: number, cy: number, radius: number, r: InstrumentReadings, color: string): void {
  for (let d = 0; d < 360; d += 5) {
    tick(g, cx, cy, radius * (d % 10 === 0 ? 0.82 : 0.9), radius, d - r.headingDeg, color, d % 30 === 0 ? 2.4 : 1.2);
    if (d % 30 === 0) {
      const [x, y] = polar(cx, cy, radius * 0.66, d - r.headingDeg);
      const label = d === 0 ? 'N' : d === 90 ? 'E' : d === 180 ? 'S' : d === 270 ? 'W' : String(d / 10);
      text(g, label, x, y, radius * 0.15, color, 'center', 'bold');
    }
  }
  // Ground track bug.
  const [tx, ty] = polar(cx, cy, radius * 1.02, r.trackDeg - r.headingDeg);
  circle(g, tx, ty, radius * 0.04, MFD_GREEN);
  polygon(g, [cx, cy - radius * 1.08, cx - radius * 0.06, cy - radius * 1.2, cx + radius * 0.06, cy - radius * 1.2], MFD_AMBER);
  line(g, cx, cy - radius * 0.3, cx, cy + radius * 0.3, MFD_AMBER, 3);
  line(g, cx - radius * 0.22, cy - radius * 0.05, cx + radius * 0.22, cy - radius * 0.05, MFD_AMBER, 3);
}

function paintHsi(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  compassCard(g, 100, 104, 78, r, MFD_WHITE);
  text(g, padded(Math.round(r.headingDeg) % 360, 3), 100, 14, 12, MFD_WHITE, 'center', 'bold', true);
}

function paintHsiPage(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 400, 400, SCREEN);
  compassCard(g, 200, 215, 150, r, MFD_WHITE);
  text(g, `HDG ${padded(Math.round(r.headingDeg) % 360, 3)}`, 70, 24, 18, MFD_WHITE, 'center', 'bold', true);
  text(g, `TRK ${padded(Math.round(r.trackDeg) % 360, 3)}`, 330, 24, 18, MFD_GREEN, 'center', 'bold', true);
  text(g, `GS ${Math.round(r.groundSpeedKt)}`, 330, 380, 18, MFD_WHITE, 'center', 'bold', true);
  text(g, `TAS ${Math.round(r.tasKt)}`, 70, 380, 18, MFD_WHITE, 'center', 'bold', true);
}

/** Vertical velocity indicator, thousands of feet per minute (+-6). */
function paintVvi(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (fpm: number) => -90 + dialLinear(fpm, -6000, 6000, -170, 170);
  for (let v = -6; v <= 6; v += 1) {
    tick(g, 100, 100, 76, 92, a(v * 1000), MFD_WHITE, 2.2);
    if (v % 2 === 0) {
      const [x, y] = polar(100, 100, 62, a(v * 1000));
      text(g, String(Math.abs(v)), x, y, 14, MFD_WHITE, 'center', 'bold');
    }
  }
  text(g, 'VVI', 130, 100, 11, MFD_WHITE);
  needle(g, 100, 100, a(r.vsFpm), 88, 5, MFD_WHITE, 10);
  circle(g, 100, 100, 6, '#222');
}

/** Core RPM, percent (idle about 70, MIL 100, red line above). */
function paintRpm(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (pct: number) => dialLinear(pct, 0, 110, -135, 135);
  dialArc(g, 100, 100, 86, a(100), a(110), MFD_RED, 6);
  for (let v = 0; v <= 110; v += 10) {
    tick(g, 100, 100, 76, 92, a(v), MFD_WHITE, 2.2);
    if (v % 20 === 0) {
      const [x, y] = polar(100, 100, 62, a(v));
      text(g, String(v), x, y, 13, MFD_WHITE, 'center', 'bold');
    }
  }
  text(g, 'RPM %', 100, 140, 11, MFD_WHITE);
  needle(g, 100, 100, a(r.engineRpm), 88, 5, MFD_WHITE, 10);
  circle(g, 100, 100, 6, '#222');
}

/** Exhaust nozzle position, percent open (blank flag when the engine model reports none). */
function paintNozzle(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (pct: number) => dialLinear(pct, 0, 100, -120, 120);
  for (let v = 0; v <= 100; v += 10) {
    tick(g, 100, 100, v % 50 === 0 ? 72 : 80, 92, a(v), MFD_WHITE, v % 50 === 0 ? 2.6 : 1.4);
    if (v % 50 === 0) {
      const [x, y] = polar(100, 100, 60, a(v));
      text(g, String(v), x, y, 13, MFD_WHITE, 'center', 'bold');
    }
  }
  text(g, 'NOZ POS', 100, 140, 11, MFD_WHITE);
  if (r.nozzle === null) {
    fillRect(g, 70, 92, 60, 18, '#c8231b');
    text(g, 'OFF', 100, 101, 12, MFD_WHITE, 'center', 'bold');
  } else {
    needle(g, 100, 100, a(r.nozzle * 100), 88, 5, MFD_WHITE, 10);
  }
  circle(g, 100, 100, 6, '#222');
}

/** Angle-of-attack indicator, degrees. */
function paintAoaDial(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (deg: number) => dialLinear(deg, -5, 35, -130, 130);
  for (let v = -5; v <= 35; v += 5) {
    tick(g, 100, 100, 76, 92, a(v), MFD_WHITE, 2.2);
    const [x, y] = polar(100, 100, 62, a(v));
    text(g, String(v), x, y, 12, MFD_WHITE, 'center', 'bold');
  }
  text(g, 'AOA', 100, 138, 11, MFD_WHITE);
  needle(g, 100, 100, a(r.alphaDeg), 88, 5, MFD_WHITE, 10);
  circle(g, 100, 100, 6, '#222');
}

/** Accelerometer, g, with the max-g pointer. */
function paintAccel(g: Ctx, r: InstrumentReadings): void {
  standbyFace(g);
  const a = (gs: number) => dialLinear(gs, -4, 10, -150, 150);
  for (let v = -4; v <= 10; v += 1) {
    tick(g, 100, 100, 76, 92, a(v), MFD_WHITE, 2);
    if (v % 2 === 0) {
      const [x, y] = polar(100, 100, 62, a(v));
      text(g, String(v), x, y, 13, MFD_WHITE, 'center', 'bold');
    }
  }
  text(g, 'G', 100, 138, 13, MFD_WHITE, 'center', 'bold');
  needle(g, 100, 100, a(r.maxGLoad), 78, 3, MFD_AMBER, 0);
  needle(g, 100, 100, a(r.gLoad), 88, 5, MFD_WHITE, 10);
  circle(g, 100, 100, 6, '#222');
}

const hud: FacePainter = { width: HUD_W, height: HUD_H, paint: paintHud };

export const FIGHTER_PAINTERS: PainterSet = {
  hud,
  hmd: { width: HMD_W, height: HMD_H, paint: paintHmd },
  'mfd-flight': { width: 400, height: 400, paint: paintFlightPage },
  'mfd-engine': { width: 400, height: 400, paint: paintEnginePage },
  'mfd-dark': { width: 400, height: 400, paint: paintDark },
  pcd: { width: 1000, height: 400, paint: paintPcd },
  gear: { width: 200, height: 200, paint: paintGearPanel },
  'stby-adi': { width: 200, height: 200, paint: paintStandbyAdi },
  'stby-asi': { width: 200, height: 200, paint: paintStandbyAsi },
  'stby-alt': { width: 200, height: 200, paint: paintStandbyAlt },
  hsi: { width: 200, height: 200, paint: paintHsi },
  vvi: { width: 200, height: 200, paint: paintVvi },
  rpm: { width: 200, height: 200, paint: paintRpm },
  noz: { width: 200, height: 200, paint: paintNozzle },
  aoa: { width: 200, height: 200, paint: paintAoaDial },
  accel: { width: 200, height: 200, paint: paintAccel },
  'mfd-hsi': { width: 400, height: 400, paint: paintHsiPage },
};
