/**
 * Airbus electronic instrument system pages (A320 family FCOM 1.31.40 "EFIS" and 1.31.45
 * "ECAM" descriptions; FlyByWire A32NX flight deck documentation for the neo; Airbus A350
 * cockpit publications for the wide-screen layout).
 *
 *  A320 (square 6.25-inch display units, 600 x 600):
 *    'pfd'   speed tape (no digital speed, as on Airbus: yellow reference line), attitude with
 *            the yellow aircraft symbol, roll index and sideslip trapezoid, altitude tape with the
 *            green rolling window, VSI, heading tape, FMA row (empty: no autoflight is simulated).
 *    'nd'    ARC mode: heading, track diamond, range arcs, GS and TAS.
 *    'ewd'   N1 gauges with the thrust lever position circle, FLAP/SLAT indication, memos.
 *    'sd'    WHEEL page: gear position triangles, ground spoilers; permanent data (TAT, SAT,
 *            UTC, GW).
 *    'gearPanel'  LDG GEAR indicator on the centre panel (UNLK / green triangles), 240 x 120.
 *    'isis'  standby instrument (attitude, speed, altitude), 300 x 300.
 *  A350 (15-inch landscape units): 'pfd350' and 'nd350' are the two 400 x 600 halves of a
 *  pilot's inner display (PFD over the flap/slat, speed brake and gear indications; ND over the
 *  vertical display), 'ewd350' and 'sd350' fill the 800 x 600 centre displays.
 */
import type { AircraftSpec } from '@/sim/types';
import { clamp, dialAngle, flapLeverDetents, headingReadout, N1_SCALE, tapeOffset, type DialScale } from './math';
import { circle, clipped, dialArc, fillRect, line, padded, polar, polygon, strokeRect, text, type Ctx, type PainterSet } from './draw';
import { barberPole, drawHeadingTape, drawHorizon, drawN1Dial, drawRollScale, drawRose, drawTape, drumReadout, tapeBand } from './glass';
import type { InstrumentReadings } from './readings';

const GREEN = '#28e03c';
const AMBER = '#ffa21a';
const YELLOW = '#ffe21a';
const CYAN = '#21d6ff';
const WHITE = '#ffffff';
const RED = '#ff2a1a';
const TAPE = '#3d434c';
const SKY = '#1d8ee6';
const GROUND = '#8a5a2b';

/** VLS = 1.23 x VS1g (CS 25.125 / Airbus definition of the lowest selectable speed). */
const VLS_FACTOR = 1.23;

/** A320 PFD in a 600 x 600 box. */
function pfd(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 600, 600, '#000');
  const cx = 300;
  const cy = 300;
  // Attitude sphere, clipped to the Airbus shape (rectangle with curved sides).
  g.save();
  g.beginPath();
  g.moveTo(150, 120);
  g.lineTo(450, 120);
  g.quadraticCurveTo(480, 300, 450, 480);
  g.lineTo(150, 480);
  g.quadraticCurveTo(120, 300, 150, 120);
  g.clip();
  drawHorizon(g, cx, cy, [100, 100, 400, 400], r.pitchDeg, r.rollDeg, {
    sky: SKY,
    ground: GROUND,
    horizon: WHITE,
    ladder: WHITE,
    pxPerDeg: 8,
    ladderHalfWidth: 40,
    labelSize: 15,
    labels: true,
    ladderRangeDeg: 20,
  });
  g.restore();
  drawRollScale(g, cx, cy, r.rollDeg, r.slipBall, {
    radius: 158,
    color: WHITE,
    pointer: YELLOW,
    marks: [10, 20, 30, 45],
    slip: true,
    fixedScale: true,
  });
  // Aircraft symbol: yellow-outlined black wings and centre square.
  for (const side of [-1, 1]) {
    const x0 = cx + side * 64;
    const x1 = cx + side * 150;
    polygon(g, [x0, cy - 5, x1, cy - 5, x1, cy + 5, x0 + side * 8, cy + 5, x0 + side * 8, cy + 22, x0, cy + 22], '#000', YELLOW, 3);
  }
  fillRect(g, cx - 7, cy - 7, 14, 14, '#000');
  strokeRect(g, cx - 7, cy - 7, 14, 14, YELLOW, 3);

  // Speed tape.
  const sx = 36;
  const sy = 120;
  const sw = 84;
  const sh = 360;
  const pxPerKt = 3.6;
  const centre = Math.max(r.iasKt, 30);
  drawTape(g, sx, sy, sw, sh, r.iasKt, {
    background: TAPE,
    tick: WHITE,
    label: WHITE,
    labelSize: 19,
    pxPerUnit: pxPerKt,
    step: 10,
    labelEvery: 2,
    tickSide: 'right',
    tickLength: 14,
    labelDivisor: 1,
    min: 30,
  });
  // Stall (red), VLS (amber line) and VMO (barber pole).
  tapeBand(g, sx + sw - 10, sy, 10, sh, centre, pxPerKt, 0, r.stallSpeedKt, RED);
  const vlsY = sy + sh / 2 + tapeOffset(r.stallSpeedKt * VLS_FACTOR, centre, pxPerKt);
  if (vlsY > sy && vlsY < sy + sh) {
    line(g, sx + sw - 4, vlsY, sx + sw - 4, Math.min(sy + sh, vlsY + 60), AMBER, 3);
  }
  const vmoY = sy + sh / 2 + tapeOffset(r.maxSpeedKt, centre, pxPerKt);
  if (vmoY > sy) {
    clipped(g, sx + sw - 10, sy, 10, vmoY - sy, () => barberPole(g, sx + sw - 10, sy, 10, sh, RED));
  }
  line(g, sx - 4, sy + sh / 2, sx + sw + 18, sy + sh / 2, YELLOW, 4);
  polygon(g, [sx + sw + 4, sy + sh / 2, sx + sw + 22, sy + sh / 2 - 9, sx + sw + 22, sy + sh / 2 + 9], YELLOW);
  if (r.mach >= 0.5) {
    text(g, `.${padded(Math.round(r.mach * 1000), 3).slice(-3)}`, sx + sw / 2, sy + sh + 24, 22, GREEN, 'center', 'bold');
  }

  // Altitude tape (labels in hundreds of feet) and rolling window.
  const ax = 466;
  const aw = 70;
  const pxPerFt = 0.36;
  drawTape(g, ax, sy, aw, sh, r.altFt, {
    background: TAPE,
    tick: WHITE,
    label: WHITE,
    labelSize: 18,
    pxPerUnit: pxPerFt,
    step: 100,
    labelEvery: 5,
    tickSide: 'left',
    tickLength: 12,
    labelDivisor: 100,
    min: -2000,
  });
  fillRect(g, ax + 4, sy + sh / 2 - 20, aw - 22, 40, '#000');
  strokeRect(g, ax + 4, sy + sh / 2 - 20, aw - 22, 40, YELLOW, 2.5);
  text(g, padded(Math.floor(Math.max(r.altFt, 0) / 100), 3), ax + aw - 22, sy + sh / 2, 24, GREEN, 'right', 'bold', true);
  fillRect(g, ax + aw - 18, sy + sh / 2 - 34, 34, 68, '#000');
  strokeRect(g, ax + aw - 18, sy + sh / 2 - 34, 34, 68, YELLOW, 2.5);
  drumReadout(g, ax + aw - 18, sy + sh / 2 - 32, 32, 64, Math.max(r.altFt, 0) % 100, {
    size: 18,
    color: GREEN,
    rollWidth: 30,
    step: 20,
    rollDigits: 2,
    fixedDigits: 0,
  });
  text(g, 'QNH 1013', ax + aw / 2, sy + sh + 24, 18, CYAN, 'center', 'bold');

  // Vertical speed: needle from a pivot off to the right; value in hundreds when beyond 200 fpm.
  const vx = 544;
  polygon(g, [vx, sy + 40, vx + 26, sy + 60, vx + 26, sy + sh - 60, vx, sy + sh - 40], TAPE);
  const vsScale: DialScale = [
    [-6000, -150],
    [-2000, -110],
    [-1000, -70],
    [0, 0],
    [1000, 70],
    [2000, 110],
    [6000, 150],
  ];
  const vsY = (fpm: number) => sy + sh / 2 - dialAngle(vsScale, fpm);
  for (const fpm of [-6000, -2000, -1000, -500, 500, 1000, 2000, 6000]) {
    line(g, vx + 2, vsY(fpm), vx + 10, vsY(fpm), WHITE, 2);
  }
  for (const fpm of [-6000, -2000, -1000, 1000, 2000, 6000]) {
    text(g, String(Math.abs(fpm) / 1000), vx + 18, vsY(fpm), 13, WHITE, 'center', 'bold');
  }
  line(g, vx, sy + sh / 2, vx + 12, sy + sh / 2, YELLOW, 3);
  const vsColor = Math.abs(r.vsFpm) > 6000 ? AMBER : GREEN;
  line(g, vx + 40, sy + sh / 2, vx + 4, vsY(r.vsFpm), vsColor, 4);
  if (Math.abs(r.vsFpm) >= 200) {
    const label = padded(Math.round(Math.abs(r.vsFpm) / 100), 2);
    text(g, label, vx + 16, vsY(r.vsFpm) + (r.vsFpm > 0 ? -16 : 16), 15, vsColor, 'center', 'bold');
  }

  drawHeadingTape(g, 150, 500, 300, 56, r.headingDeg, { background: TAPE, color: WHITE, labelSize: 18, pxPerDeg: 6, index: YELLOW });
  // Track diamond on the heading tape.
  const trackOffset = (((r.trackDeg - r.headingDeg + 540) % 360) - 180) * 6;
  if (Math.abs(trackOffset) < 145) {
    polygon(g, [300 + trackOffset, 502, 300 + trackOffset - 6, 512, 300 + trackOffset, 522, 300 + trackOffset + 6, 512], GREEN);
  }

  // FMA: five columns, empty (no autothrust or autopilot mode is engaged).
  fillRect(g, 0, 0, 600, 74, '#000');
  for (const x of [120, 240, 360, 480]) {
    line(g, x, 6, x, 70, '#8a8f98', 2);
  }
}

/** ARC-mode navigation display in a w x h box. */
function nd(g: Ctx, r: InstrumentReadings, w: number, h: number): void {
  fillRect(g, 0, 0, w, h, '#000');
  const cx = w / 2;
  const cy = h * 0.86;
  // The 100-degree arc must fit the box's width as well as its height.
  const radius = Math.min(h * 0.7, w * 0.62);
  clipped(g, 0, h * 0.08, w, h * 0.92, () => {
    g.save();
    g.beginPath();
    g.arc(cx, cy, radius + 50, Math.PI * 1.05, Math.PI * 1.95);
    g.lineTo(cx, cy);
    g.closePath();
    g.clip();
    drawRose(g, cx, cy, radius, r.headingDeg, { color: WHITE, labelSize: 20, letters: false, tickInner: 18 });
    g.restore();
    dialArc(g, cx, cy, radius, -50, 50, WHITE, 2.5);
    g.setLineDash([10, 10]);
    dialArc(g, cx, cy, radius / 2, -60, 60, WHITE, 1.5);
    g.setLineDash([]);
  });
  // Lubber line and track diamond.
  polygon(g, [cx, cy - radius + 2, cx - 10, cy - radius - 20, cx + 10, cy - radius - 20], YELLOW);
  const track = (((r.trackDeg - r.headingDeg + 540) % 360) - 180);
  if (Math.abs(track) < 48) {
    const [tx, ty] = polar(cx, cy, radius + 10, track);
    polygon(g, [tx, ty - 8, tx - 6, ty, tx, ty + 8, tx + 6, ty], GREEN);
  }
  // Own aircraft.
  g.lineCap = 'round';
  line(g, cx, cy - 26, cx, cy + 22, YELLOW, 5);
  line(g, cx - 28, cy - 6, cx + 28, cy - 6, YELLOW, 5);
  line(g, cx - 12, cy + 16, cx + 12, cy + 16, YELLOW, 4);
  g.lineCap = 'butt';
  text(g, '20', cx - radius / 2 * 0.71 - 18, cy - radius / 2 * 0.71, 16, CYAN, 'center', 'bold');
  text(g, '40', cx - radius * 0.71 - 22, cy - radius * 0.71, 16, CYAN, 'center', 'bold');
  // Speeds, top left.
  text(g, 'GS', 12, 22, 17, WHITE, 'left', 'bold');
  text(g, String(Math.round(r.groundSpeedKt)), 46, 22, 21, GREEN, 'left', 'bold', true);
  text(g, 'TAS', 110, 22, 17, WHITE, 'left', 'bold');
  text(g, String(Math.round(r.tasKt)), 152, 22, 21, GREEN, 'left', 'bold', true);
  text(g, `HDG ${headingReadout(r.headingDeg)}`, w - 12, 22, 17, GREEN, 'right', 'bold');
  text(g, `TRK ${headingReadout(r.trackDeg)}`, w - 12, 46, 17, GREEN, 'right', 'bold');
}

/** Flap / slat indication of the E/WD: slat and flap lines, the configuration in cyan / green. */
function flapSlat(g: Ctx, r: InstrumentReadings, spec: AircraftSpec, x: number, y: number, scale: number): void {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  const { detentOf, labels } = flapLeverDetents(spec.flaps);
  const selected = r.flaps.selectedIndex;
  const label = spec.flaps[selected].label;
  text(g, 'S', -70, -6, 18, WHITE, 'center', 'bold');
  text(g, 'F', 70, -6, 18, WHITE, 'center', 'bold');
  text(g, 'FLAP', 0, -32, 16, WHITE, 'center', 'bold');
  // Wing symbol.
  polygon(g, [-12, -12, 12, -12, 16, 0, -16, 0], WHITE);
  // Slat track to the left and flap track to the right, with dots at the detents.
  const p = clamp(r.flaps.position, 0, 1);
  const slatTravel = clamp(p * 1.6, 0, 1);
  for (let i = 1; i <= 3; i += 1) {
    circle(g, -16 - i * 22, 2 + i * 7, 2.6, WHITE);
    circle(g, 16 + i * 26, 2 + i * 9, 2.6, WHITE);
  }
  const color = r.flaps.inTransit ? CYAN : GREEN;
  polygon(g, [-16, 0, -16 - slatTravel * 66, slatTravel * 21, -22 - slatTravel * 66, slatTravel * 21 - 8, -22, -8], color);
  polygon(g, [16, 0, 16 + p * 78, p * 27, 22 + p * 78, p * 27 - 9, 22, -9], color);
  const shown = labels[detentOf[selected]] === label ? label : labels[detentOf[selected]];
  text(g, shown === '0' ? '' : shown, 0, 46, 22, color, 'center', 'bold');
  g.restore();
}

/** A320 E/WD in a w x h box: N1 gauges, flap / slat indication, memos. */
function ewd(g: Ctx, r: InstrumentReadings, spec: AircraftSpec, w: number, h: number): void {
  fillRect(g, 0, 0, w, h, '#000');
  const dialR = Math.min(w * 0.13, 82);
  const y0 = dialR + 40;
  for (const [i, x] of [w * 0.18, w * 0.5].entries()) {
    drawN1Dial(g, x, y0, dialR, r.engineRpm, N1_SCALE, { arc: WHITE, needle: GREEN, readout: GREEN, box: '#555', redline: RED }, 26);
    // Thrust lever position: blue circle on the N1 arc where the lever stands.
    const leverN1 = 19 + r.throttle * (104 - 19);
    const [lx, ly] = polar(x, y0, dialR + 8, dialAngle(N1_SCALE, leverN1));
    circle(g, lx, ly, 6, null, CYAN, 3);
    text(g, String(i + 1), x - dialR * 0.95, y0 + dialR * 0.85, 18, WHITE, 'center', 'bold');
  }
  text(g, 'N1', w * 0.34, y0 + dialR * 0.2, 22, WHITE, 'center', 'bold');
  text(g, '%', w * 0.34, y0 + dialR * 0.2 + 26, 18, CYAN, 'center', 'bold');
  flapSlat(g, r, spec, w * 0.8, y0 + dialR * 0.3, Math.min(w, h) / 600);
  line(g, 12, h * 0.6, w - 12, h * 0.6, WHITE, 2);
  line(g, w * 0.62, h * 0.6, w * 0.62, h - 12, WHITE, 2);
  // Memos: only conditions the simulation really has.
  const memos: [string, string][] = [];
  if (r.parkingBrake) {
    memos.push(['PARK BRK', GREEN]);
  }
  if (r.spoilerLever > 0.02) {
    memos.push(['SPEED BRK', r.onGround ? GREEN : AMBER]);
  }
  if (r.gear.unsafe && r.gear.state === 'transit') {
    memos.push(['L/G TRANSIT', CYAN]);
  }
  memos.forEach(([memo, color], i) => text(g, memo, w * 0.65, h * 0.6 + 34 + i * 32, 22, color, 'left', 'bold'));
}

/** Two gear triangles: green when locked down, red when in transit or disagreeing, nothing when up. */
function gearTriangles(g: Ctx, x: number, y: number, r: InstrumentReadings, size: number): void {
  const gear = r.gear;
  for (const side of [-1, 1]) {
    const tx = x + side * size * 0.62;
    if (gear.state === 'down' && !gear.unsafe) {
      polygon(g, [tx - size / 2, y - size / 2, tx + size / 2, y - size / 2, tx, y + size / 2], GREEN);
    } else if (gear.unsafe) {
      polygon(g, [tx - size / 2, y - size / 2, tx + size / 2, y - size / 2, tx, y + size / 2], RED);
    } else {
      polygon(g, [tx - size / 2, y - size / 2, tx + size / 2, y - size / 2, tx, y + size / 2], null, '#444', 2);
    }
  }
}

/** System display WHEEL page plus the permanent data line, in a w x h box. */
function sd(g: Ctx, r: InstrumentReadings, w: number, h: number): void {
  fillRect(g, 0, 0, w, h, '#000');
  text(g, 'WHEEL', 30, 30, 22, WHITE, 'left', 'bold');
  line(g, 30, 44, 102, 44, WHITE, 2);
  // Ground spoilers: five panels per wing, arrows up when extended.
  const extended = r.spoilerPos > 0.05;
  text(g, 'SPD BRK', w / 2, 40, 18, WHITE, 'center', 'bold');
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) {
      const x = w / 2 + side * (60 + i * 26);
      const y = 80 + i * 4;
      line(g, x - 9, y, x + 9, y, GREEN, 3);
      if (extended) {
        line(g, x, y, x, y - 18, GREEN, 3);
        polygon(g, [x - 6, y - 16, x + 6, y - 16, x, y - 26], GREEN);
      }
    }
  }
  // Gear: nose on top, mains below.
  const gy = h * 0.32;
  text(g, 'NOSE', w / 2, gy - 30, 16, WHITE, 'center', 'bold');
  gearTriangles(g, w / 2, gy, r, 26);
  gearTriangles(g, w * 0.24, gy + 90, r, 26);
  gearTriangles(g, w * 0.76, gy + 90, r, 26);
  text(g, 'L/G', w * 0.24, gy + 130, 16, WHITE, 'center', 'bold');
  text(g, 'L/G', w * 0.76, gy + 130, 16, WHITE, 'center', 'bold');
  if (r.parkingBrake) {
    text(g, 'PARK BRK ON', w / 2, gy + 170, 18, GREEN, 'center', 'bold');
  }
  // Permanent data.
  const py = h - 64;
  line(g, 8, py, w - 8, py, WHITE, 2);
  const sign = (v: number) => (v >= 0 ? '+' : '') + Math.round(v);
  text(g, 'TAT', 14, py + 22, 17, WHITE, 'left', 'bold');
  text(g, sign(r.tatC), 112, py + 22, 18, GREEN, 'right', 'bold', true);
  text(g, '°C', 118, py + 22, 15, CYAN, 'left', 'bold');
  text(g, 'SAT', 14, py + 46, 17, WHITE, 'left', 'bold');
  text(g, sign(r.satC), 112, py + 46, 18, GREEN, 'right', 'bold', true);
  text(g, '°C', 118, py + 46, 15, CYAN, 'left', 'bold');
  const hours = Math.floor(r.utcHours) % 24;
  const minutes = Math.floor((r.utcHours % 1) * 60);
  text(g, `${padded(hours, 2)} H ${padded(minutes, 2)}`, w / 2, py + 34, 20, GREEN, 'center', 'bold', true);
  text(g, 'GW', w - 150, py + 34, 17, WHITE, 'left', 'bold');
  text(g, String(Math.round(r.grossWeightT * 10) * 100), w - 20, py + 34, 18, GREEN, 'right', 'bold', true);
}

function gearPanel(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 240, 120, '#191b1e');
  text(g, 'LDG GEAR', 120, 14, 13, WHITE, 'center', 'bold');
  for (const [i, x] of [40, 120, 200].entries()) {
    const y = i === 1 ? 46 : 62;
    fillRect(g, x - 30, y - 16, 60, 24, '#0d0e10');
    text(g, 'UNLK', x, y - 4, 13, r.gear.unsafe ? RED : '#3a1d1a', 'center', 'bold');
    fillRect(g, x - 30, y + 10, 60, 26, '#0d0e10');
    const on = r.gear.state === 'down' && !r.gear.unsafe;
    for (const dx of [-14, 0, 14]) {
      polygon(g, [x + dx - 6, y + 14, x + dx + 6, y + 14, x + dx, y + 30], on ? GREEN : '#173a1a');
    }
  }
}

function isis(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 300, 300, '#000');
  drawHorizon(g, 150, 150, [60, 20, 180, 260], r.pitchDeg, r.rollDeg, {
    sky: SKY,
    ground: GROUND,
    horizon: WHITE,
    ladder: WHITE,
    pxPerDeg: 5,
    ladderHalfWidth: 22,
    labelSize: 11,
    labels: false,
    ladderRangeDeg: 20,
  });
  fillRect(g, 108, 147, 30, 6, YELLOW);
  fillRect(g, 162, 147, 30, 6, YELLOW);
  fillRect(g, 146, 146, 8, 8, YELLOW);
  drawTape(g, 4, 30, 56, 240, r.iasKt, {
    background: '#222',
    tick: WHITE,
    label: WHITE,
    labelSize: 14,
    pxPerUnit: 2.4,
    step: 10,
    labelEvery: 2,
    tickSide: 'right',
    tickLength: 8,
    labelDivisor: 1,
    min: 30,
  });
  line(g, 4, 150, 64, 150, YELLOW, 3);
  drawTape(g, 240, 30, 56, 240, r.altFt, {
    background: '#222',
    tick: WHITE,
    label: WHITE,
    labelSize: 13,
    pxPerUnit: 0.2,
    step: 100,
    labelEvery: 5,
    tickSide: 'left',
    tickLength: 8,
    labelDivisor: 100,
    min: -2000,
  });
  fillRect(g, 240, 138, 56, 24, '#000');
  strokeRect(g, 240, 138, 56, 24, YELLOW, 2);
  text(g, String(Math.round(r.altFt / 10) * 10), 292, 150, 14, GREEN, 'right', 'bold', true);
  text(g, 'STD', 268, 288, 13, CYAN, 'center', 'bold');
}

// --- A350: landscape display units -------------------------------------------------------
// Each pilot's inner 15-inch display shows the PFD on its outboard half and the ND (with the
// vertical display under it) on its inboard half; the halves are 400 x 600 here.

function pfd350(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  fillRect(g, 0, 0, 400, 600, '#000');
  g.save();
  g.scale(400 / 600, 400 / 600);
  pfd(g, r);
  g.restore();
  // Lower area: flap / slat indication, speed brake and gear under the PFD.
  line(g, 10, 412, 390, 412, '#6a6f78', 2);
  flapSlat(g, r, spec, 200, 470, 0.85);
  text(g, 'SPD BRK', 70, 540, 14, WHITE, 'center', 'bold');
  text(g, r.spoilerLever > 0.02 ? `${Math.round(r.spoilerLever * 100)}%` : 'RET', 70, 564, 16, r.spoilerLever > 0.02 ? CYAN : GREEN, 'center', 'bold');
  text(g, 'L/G', 320, 540, 14, WHITE, 'center', 'bold');
  gearTriangles(g, 320, 568, r, 14);
}

/** Vertical display: own altitude on a scale and the present flight path, ahead to 20 NM. */
function verticalDisplay(g: Ctx, r: InstrumentReadings, x: number, y: number, w: number, h: number): void {
  fillRect(g, x, y, w, h, '#000');
  const scaleX = x + 46;
  const spanFt = 10000;
  const bottomFt = Math.max(0, Math.floor((r.altFt - spanFt / 2) / 1000) * 1000);
  const yOf = (ft: number) => y + h - 10 - ((ft - bottomFt) / spanFt) * (h - 20);
  line(g, scaleX, y + 6, scaleX, y + h - 6, WHITE, 1.5);
  for (let ft = bottomFt; ft <= bottomFt + spanFt; ft += 2000) {
    line(g, scaleX - 6, yOf(ft), scaleX, yOf(ft), WHITE, 1.5);
    text(g, String(ft / 100).padStart(3, '0'), scaleX - 8, yOf(ft), 12, WHITE, 'right', 'bold', true);
  }
  // Flight path from the aircraft symbol: climb gradient = vertical speed / ground speed.
  const ownY = yOf(r.altFt);
  const nmPx = (w - 70) / 20;
  const gs = Math.max(r.groundSpeedKt, 1);
  const ftPerNm = (r.vsFpm * 60) / gs;
  const endFt = r.altFt + ftPerNm * 20;
  clipped(g, scaleX, y, w - 46, h, () => {
    line(g, scaleX + 14, ownY, scaleX + 14 + 20 * nmPx, yOf(endFt), GREEN, 2);
  });
  polygon(g, [scaleX + 2, ownY - 7, scaleX + 2, ownY + 7, scaleX + 16, ownY], YELLOW);
  text(g, '10', scaleX + 14 + 10 * nmPx, y + h - 4, 11, WHITE, 'center', 'bold');
  text(g, '20', scaleX + 14 + 20 * nmPx - 8, y + h - 4, 11, WHITE, 'center', 'bold');
}

function nd350(g: Ctx, r: InstrumentReadings): void {
  nd(g, r, 400, 420);
  line(g, 10, 424, 390, 424, '#6a6f78', 2);
  verticalDisplay(g, r, 0, 428, 400, 172);
}

function ewd350(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  ewd(g, r, spec, 800, 600);
}

function sd350(g: Ctx, r: InstrumentReadings): void {
  sd(g, r, 800, 600);
}

export const AIRBUS_PAINTERS: PainterSet = {
  pfd: { width: 600, height: 600, paint: pfd },
  nd: { width: 600, height: 600, paint: (g, r) => nd(g, r, 600, 600) },
  ewd: { width: 600, height: 600, paint: (g, r, spec) => ewd(g, r, spec, 600, 600) },
  sd: { width: 600, height: 600, paint: (g, r) => sd(g, r, 600, 600) },
  gearPanel: { width: 240, height: 120, paint: gearPanel },
  isis: { width: 300, height: 300, paint: isis },
  pfd350: { width: 400, height: 600, paint: pfd350 },
  nd350: { width: 400, height: 600, paint: nd350 },
  ewd350: { width: 800, height: 600, paint: ewd350 },
  sd350: { width: 800, height: 600, paint: sd350 },
};

