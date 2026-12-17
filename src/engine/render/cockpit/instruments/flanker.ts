/**
 * Su-27 analogue instrument panel (cockpits.md: round gauges in metric units). Each dial is
 * drawn in a 200 x 200 design box (centre 100, 100):
 *   - KUS: indicated airspeed, km/h, with the Mach number in a window;
 *   - VD: barometric altimeter, metres (long needle 1000 m per turn, short needle 20 km per
 *     turn) with a counter window;
 *   - attitude indicator (the horizon ball moves in pitch and roll; the convention of the real
 *     PKP-72 is not verified in our sources);
 *   - heading indicator, vertical speed (m/s), the combined angle-of-attack indicator and
 *     accelerometer (with the max-g pointer), the leading-edge flap indicator, the dual engine
 *     tachometer (percent) and the gear / flap / airbrake lamps;
 *   - the head-down display in the upper right shows radar, IRST and route pictures, none of
 *     which is simulated: dark. Turbine temperature, fuel and the warning panel are not
 *     simulated either and are not drawn.
 */
import type { AircraftSpec } from '@/sim/types';
import { clamp, horizonTransform, wrap360 } from './math';
import { circle, dialArc, fillRect, line, needle, polar, polygon, strokeRect, text, tick, type Ctx, type FacePainter, type PainterSet } from './draw';
import type { InstrumentReadings } from './readings';

const C = 100;
const WHITE = '#f0f0ea';
const FACE = '#0d0f10';
const KMH_PER_KT = 1.852;
const M_PER_FT = 0.3048;

function face(g: Ctx): void {
  circle(g, C, C, 100, '#060606');
  circle(g, C, C, 95, FACE);
}

function hub(g: Ctx): void {
  circle(g, C, C, 6, '#262626', '#555', 1.2);
}

/** A linear dial: `from`..`to` over the angles `a0`..`a1`. */
function linear(value: number, from: number, to: number, a0: number, a1: number): number {
  return a0 + ((clamp(value, from, to) - from) / (to - from)) * (a1 - a0);
}

function paintKus(g: Ctx, r: InstrumentReadings): void {
  face(g);
  // 0..400 km/h on the first 60 degrees, 400..1600 on the rest (wider where it is flown).
  const a = (kmh: number) => (kmh <= 400 ? linear(kmh, 0, 400, 0, 60) : linear(kmh, 400, 1600, 60, 330));
  for (let v = 0; v <= 1600; v += 50) {
    if (v < 400 && v % 100 !== 0) continue;
    const major = v % 200 === 0;
    tick(g, C, C, major ? 74 : 82, 92, a(v), WHITE, major ? 2.6 : 1.3);
    if (major && v >= 200) {
      const [x, y] = polar(C, C, 60, a(v));
      text(g, String(v / 100), x, y, 14, WHITE, 'center', 'bold');
    }
  }
  text(g, 'км/ч', C, C + 44, 11, WHITE);
  fillRect(g, 74, 112, 52, 20, '#000');
  text(g, `M${r.mach.toFixed(2)}`, C, 122, 12, WHITE, 'center', 'bold', true);
  needle(g, C, C, a(r.iasKt * KMH_PER_KT), 88, 5, WHITE, 12);
  hub(g);
}

function paintAltimeter(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const m = Math.max(r.altFt * M_PER_FT, 0);
  for (let i = 0; i < 50; i += 1) tick(g, C, C, i % 5 === 0 ? 74 : 84, 92, i * 7.2, WHITE, i % 5 === 0 ? 2.4 : 1.1);
  for (let i = 0; i < 10; i += 1) {
    const [x, y] = polar(C, C, 62, i * 36);
    text(g, String(i), x, y, 15, WHITE, 'center', 'bold');
  }
  fillRect(g, 66, 116, 68, 22, '#000');
  strokeRect(g, 66, 116, 68, 22, '#444', 1);
  text(g, String(Math.round(m / 10) * 10), C, 128, 14, WHITE, 'center', 'bold', true);
  text(g, 'м', C, 74, 11, WHITE);
  needle(g, C, C, ((m % 20000) / 20000) * 360, 56, 8, '#f2c94c', 8);
  needle(g, C, C, ((m % 1000) / 1000) * 360, 88, 4, WHITE, 12);
  hub(g);
}

function paintAttitude(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const { rotationRad, offsetPx } = horizonTransform(clamp(r.pitchDeg, -80, 80), r.rollDeg, 2.1);
  g.save();
  g.beginPath();
  g.arc(C, C, 90, 0, Math.PI * 2);
  g.clip();
  g.translate(C, C);
  g.rotate(rotationRad);
  g.translate(0, offsetPx);
  fillRect(g, -300, -300, 600, 300, '#3d78b8');
  fillRect(g, -300, 0, 600, 300, '#5a3a22');
  line(g, -300, 0, 300, 0, WHITE, 2.5);
  for (const p of [-40, -30, -20, -10, 10, 20, 30, 40]) {
    line(g, -18, -p * 2.1, 18, -p * 2.1, WHITE, 1.6);
    text(g, String(Math.abs(p)), 30, -p * 2.1, 10, WHITE, 'center', 'bold');
  }
  g.restore();
  // Bank scale on the case and the fixed miniature aircraft.
  for (const b of [-60, -30, -15, 0, 15, 30, 60]) tick(g, C, C, 84, 93, b, WHITE, b === 0 ? 3 : 1.8);
  line(g, C - 48, C, C - 12, C, '#ffb000', 4);
  line(g, C + 12, C, C + 48, C, '#ffb000', 4);
  line(g, C, C - 4, C, C - 16, '#ffb000', 3);
  circle(g, C, C, 5, '#ffb000');
}

function paintHeading(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const h = wrap360(r.headingDeg);
  for (let d = 0; d < 360; d += 5) {
    tick(g, C, C, d % 10 === 0 ? 74 : 82, 90, d - h, WHITE, d % 30 === 0 ? 2.4 : 1.2);
    if (d % 30 === 0) {
      const [x, y] = polar(C, C, 60, d - h);
      const label = d === 0 ? 'С' : d === 90 ? 'В' : d === 180 ? 'Ю' : d === 270 ? 'З' : String(d / 10);
      text(g, label, x, y, 14, WHITE, 'center', 'bold');
    }
  }
  polygon(g, [C, 6, C - 6, 18, C + 6, 18], '#ffb000');
  line(g, C, 40, C, 160, '#ffb000', 2);
  line(g, C - 30, 110, C + 30, 110, '#ffb000', 3);
  hub(g);
}

function paintVariometer(g: Ctx, r: InstrumentReadings): void {
  face(g);
  // +-150 m/s, compressed above 30.
  const a = (ms: number) => {
    const v = clamp(ms, -150, 150);
    const k = Math.abs(v) <= 30 ? (Math.abs(v) / 30) * 90 : 90 + ((Math.abs(v) - 30) / 120) * 75;
    return -90 + Math.sign(v) * k;
  };
  for (const v of [0, 10, 20, 30, 60, 100, 150]) {
    for (const s of v === 0 ? [1] : [1, -1]) {
      tick(g, C, C, 76, 92, a(s * v), WHITE, 2.2);
      const [x, y] = polar(C, C, 60, a(s * v));
      text(g, String(v), x, y, 12, WHITE, 'center', 'bold');
    }
  }
  text(g, 'м/с', C + 20, C, 11, WHITE);
  needle(g, C, C, a((r.vsFpm * M_PER_FT) / 60), 88, 5, WHITE, 10);
  hub(g);
}

/** Combined angle-of-attack indicator (left arc, degrees) and accelerometer (right arc, g, with the max-g pointer). */
function paintUap(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const aoa = (deg: number) => linear(deg, -5, 35, -160, -20);
  const acc = (gs: number) => linear(gs, -2, 10, 160, 20);
  dialArc(g, C, C, 86, aoa(24), aoa(35), '#e8261b', 6);
  for (let v = -5; v <= 35; v += 5) {
    tick(g, C, C, 76, 92, aoa(v), WHITE, 2);
    if (v % 10 === 0) {
      const [x, y] = polar(C, C, 62, aoa(v));
      text(g, String(v), x, y, 12, WHITE, 'center', 'bold');
    }
  }
  for (let v = -2; v <= 10; v += 1) {
    tick(g, C, C, 78, 92, acc(v), v > 9 ? '#e8261b' : WHITE, 2);
    if (v % 2 === 0) {
      const [x, y] = polar(C, C, 62, acc(v));
      text(g, String(v), x, y, 12, WHITE, 'center', 'bold');
    }
  }
  text(g, 'α', C - 30, C + 40, 14, WHITE, 'center', 'bold');
  text(g, 'n', C + 30, C + 40, 14, WHITE, 'center', 'bold');
  needle(g, C, C, aoa(r.alphaDeg), 86, 5, WHITE, 0);
  needle(g, C, C, acc(r.maxGLoad), 76, 3, '#ffb000', 0);
  needle(g, C, C, acc(r.gLoad), 86, 5, '#f2c94c', 0);
  hub(g);
}

/** Leading-edge flap position, degrees down (OFF flag while the flight model reports none). */
function paintLef(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const a = (deg: number) => linear(deg, 0, 30, -60, 60);
  for (let v = 0; v <= 30; v += 5) {
    tick(g, C, C + 30, 60, 74, a(v), WHITE, 2);
    if (v % 10 === 0) {
      const [x, y] = polar(C, C + 30, 46, a(v));
      text(g, String(v), x, y, 12, WHITE, 'center', 'bold');
    }
  }
  text(g, 'НОСКИ', C, C + 60, 11, WHITE, 'center', 'bold');
  if (r.lefDeg === null) {
    fillRect(g, 76, 120, 48, 16, '#c8231b');
    text(g, 'ВЫКЛ', C, 128, 10, WHITE, 'center', 'bold');
  } else {
    needle(g, C, C + 30, a(r.lefDeg), 74, 4, WHITE, 0);
  }
  circle(g, C, C + 30, 5, '#262626');
}

/** Dual tachometer: one needle per engine (both engines run together in the simulation). */
function paintTachometer(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const a = (pct: number) => linear(pct, 0, 110, -135, 135);
  dialArc(g, C, C, 86, a(100), a(110), '#e8261b', 6);
  for (let v = 0; v <= 110; v += 10) {
    tick(g, C, C, 76, 92, a(v), WHITE, 2.2);
    if (v % 20 === 0) {
      const [x, y] = polar(C, C, 60, a(v));
      text(g, String(v), x, y, 13, WHITE, 'center', 'bold');
    }
  }
  text(g, 'об %', C, C + 34, 11, WHITE);
  needle(g, C, C, a(r.engineRpm), 88, 5, WHITE, 8);
  needle(g, C, C, a(r.engineRpm), 70, 5, '#ffb000', 8);
  hub(g);
  if (r.afterburner === 'lit' || r.afterburner === 'lighting') {
    text(g, 'ФОРСАЖ', C, C - 34, 11, '#ffb000', 'center', 'bold');
  }
}

function lamp(g: Ctx, cx: number, cy: number, on: boolean, color: string): void {
  circle(g, cx, cy, 13, on ? color : '#1b1e20', '#40464a', 2);
}

/** Gear (three greens, red in transit), flaps and airbrake lamps. */
function paintLamps(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 200, 200, '#16191b');
  const gear = r.gear;
  const transit = gear.state === 'transit' || gear.unsafe;
  lamp(g, 100, 34, gear.green, '#2bd94f');
  lamp(g, 64, 70, gear.green, '#2bd94f');
  lamp(g, 136, 70, gear.green, '#2bd94f');
  lamp(g, 100, 70, transit, '#ff3b30');
  text(g, 'ШАССИ', 100, 102, 13, WHITE, 'center', 'bold');
  lamp(g, 50, 140, r.flaps.position > 0.02, '#2bd94f');
  text(g, 'ЗАКР.', 50, 168, 12, WHITE, 'center', 'bold');
  lamp(g, 150, 140, r.spoilerPos > 0.02, '#ffb000');
  text(g, 'ЩИТОК', 150, 168, 12, WHITE, 'center', 'bold');
}

/** The head-down display repeats the radar picture, which is not simulated: powered, blank. */
function paintHdd(g: Ctx): void {
  fillRect(g, 0, 0, 200, 200, '#030504');
}

const dial = (paint: (g: Ctx, r: InstrumentReadings, spec: AircraftSpec) => void): FacePainter => ({ width: 200, height: 200, paint });

export const FLANKER_PAINTERS: PainterSet = {
  kus: dial(paintKus),
  vd: dial(paintAltimeter),
  adi: dial(paintAttitude),
  hsi: dial(paintHeading),
  var: dial(paintVariometer),
  uap: dial(paintUap),
  lef: dial(paintLef),
  rpm: dial(paintTachometer),
  lamps: dial(paintLamps),
  hdd: dial(paintHdd),
};
