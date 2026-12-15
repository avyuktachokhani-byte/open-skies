/**
 * Garmin G1000 NXi displays as fitted to the Diamond DA62 (Garmin G1000 NXi Pilot's Guide for
 * the DA62, 190-02622-00; Diamond DA62 product page: two 10-inch displays), plus the panel
 * annunciators beside the gear lever and the flap selector.
 *
 *  'pfd'   PFD (800 x 600): full-screen horizon, airspeed tape with TAS, altitude tape with the
 *          barometric setting, vertical speed scale, HSI with heading box and track diamond.
 *  'mfd'   MFD (800 x 600): engine indication strip (LOAD % and RPM of both engines, OAT) and a
 *          track-up navigation page (compass arc, range rings, GS / TRK / position).
 *  'gear'  gear position lights (three green, red GEAR UNSAFE), 120 x 160.
 *  'flaps' flap position lights, one per detent (top one green, the others white), 120 x 160.
 *
 * Only what the simulation knows is shown: there is no radio, flight plan or fuel model, so
 * those fields show dashes exactly like a G1000 with no source.
 */
import type { AircraftSpec } from '@/sim/types';
import { clamp, flapLights, headingReadout, tapeOffset } from './math';
import { circle, clipped, clippedCircle, fillRect, line, padded, polygon, strokeRect, text, type Ctx, type PainterSet } from './draw';
import { barberPole, drawHorizon, drawRollScale, drawRose, drawTape, drumReadout, lamp, tapeBand } from './glass';
import type { InstrumentReadings } from './readings';

const W = 800;
const H = 600;
const WHITE = '#ffffff';
const CYAN = '#00e5ff';
const MAGENTA = '#ff2fd2';
const GREEN = '#1fe03a';
const YELLOW = '#ffe21a';
const TAPE_BG = 'rgba(30,32,36,0.62)';
/** DA62 propeller speed limit (AE330 rated 2300 rpm, as in the flight model) and the bar's full scale. */
const DA62_RATED_RPM = 2300;
const RPM_SCALE_MAX = 2500;

function topBar(g: Ctx, r: InstrumentReadings, left: string, right: string): void {
  fillRect(g, 0, 0, W, 44, '#000');
  line(g, 0, 44, W, 44, '#5d6470', 2);
  text(g, left, 16, 22, 18, WHITE, 'left', 'bold');
  text(g, right, W - 16, 22, 18, WHITE, 'right', 'bold');
  text(g, `TRK ${headingReadout(r.trackDeg)}°`, W / 2 - 80, 22, 18, MAGENTA, 'center', 'bold');
  text(g, 'DTK ---°', W / 2 + 80, 22, 18, WHITE, 'center', 'bold');
}

function paintPfd(g: Ctx, r: InstrumentReadings): void {
  const cx = 400;
  const cy = 250;
  drawHorizon(g, cx, cy, [0, 44, W, H - 44], r.pitchDeg, r.rollDeg, {
    sky: '#1f6fd6',
    ground: '#7b4f22',
    horizon: WHITE,
    ladder: WHITE,
    pxPerDeg: 9,
    ladderHalfWidth: 46,
    labelSize: 17,
    labels: true,
    ladderRangeDeg: 22.5,
  });
  topBar(g, r, 'NAV1 ---', 'COM1 ---');
  drawRollScale(g, cx, cy, r.rollDeg, r.slipBall, {
    radius: 150,
    color: WHITE,
    pointer: WHITE,
    marks: [10, 20, 30, 45, 60],
    slip: true,
    fixedScale: true,
  });
  // Single-cue aircraft symbol.
  polygon(g, [cx, cy, cx - 92, cy + 34, cx - 62, cy + 34], YELLOW, '#000', 2);
  polygon(g, [cx, cy, cx + 92, cy + 34, cx + 62, cy + 34], YELLOW, '#000', 2);
  fillRect(g, cx - 160, cy - 4, 44, 8, YELLOW);
  fillRect(g, cx + 116, cy - 4, 44, 8, YELLOW);

  // Airspeed tape (knots): red below the stall speed, barber pole above Vne.
  const tx = 92;
  const ty = 72;
  const tw = 86;
  const th = 340;
  const pxPerKt = 4.2;
  drawTape(g, tx, ty, tw, th, r.iasKt, {
    background: TAPE_BG,
    tick: WHITE,
    label: WHITE,
    labelSize: 20,
    pxPerUnit: pxPerKt,
    step: 5,
    labelEvery: 2,
    tickSide: 'right',
    tickLength: 16,
    labelDivisor: 1,
    min: 20,
  });
  const centre = Math.max(r.iasKt, 20);
  tapeBand(g, tx + tw - 8, ty, 8, th, centre, pxPerKt, 20, r.stallSpeedKt, '#e8261b');
  tapeBand(g, tx + tw - 8, ty, 8, th, centre, pxPerKt, r.stallSpeedKt, r.maxSpeedKt, '#1fbf3a');
  const vneY = ty + th / 2 + tapeOffset(r.maxSpeedKt, centre, pxPerKt);
  if (vneY > ty) {
    clipped(g, tx + tw - 8, ty, 8, vneY - ty, () => barberPole(g, tx + tw - 8, ty, 8, th, '#e8261b'));
  }
  // Readout pointer box.
  polygon(g, [tx - 4, ty + th / 2 - 24, tx + tw - 4, ty + th / 2 - 24, tx + tw + 10, ty + th / 2, tx + tw - 4, ty + th / 2 + 24, tx - 4, ty + th / 2 + 24], '#000', WHITE, 2);
  drumReadout(g, tx, ty + th / 2 - 22, tw - 6, 44, r.iasKt, { size: 28, color: WHITE, rollWidth: 20, step: 1, rollDigits: 1, fixedDigits: 2 });
  fillRect(g, tx - 4, ty + th + 4, tw + 4, 30, '#000');
  text(g, `TAS ${Math.round(r.tasKt)}KT`, tx + tw / 2 - 2, ty + th + 19, 16, WHITE, 'center', 'bold');

  // Altitude tape (feet) with the vertical speed scale beside it.
  const ax = 612;
  const aw = 92;
  const pxPerFt = 0.42;
  drawTape(g, ax, ty, aw, th, r.altFt, {
    background: TAPE_BG,
    tick: WHITE,
    label: WHITE,
    labelSize: 18,
    pxPerUnit: pxPerFt,
    step: 20,
    labelEvery: 5,
    tickSide: 'left',
    tickLength: 14,
    labelDivisor: 1,
    min: -2000,
  });
  polygon(g, [ax - 12, ty + th / 2, ax, ty + th / 2 - 24, ax + aw + 4, ty + th / 2 - 24, ax + aw + 4, ty + th / 2 + 24, ax, ty + th / 2 + 24], '#000', WHITE, 2);
  drumReadout(g, ax, ty + th / 2 - 22, aw + 2, 44, r.altFt, { size: 24, color: WHITE, rollWidth: 34, step: 20, rollDigits: 2, fixedDigits: 3 });
  fillRect(g, ax - 2, ty + th + 4, aw + 6, 30, '#000');
  text(g, '29.92IN', ax + aw / 2 + 1, ty + th + 19, 17, CYAN, 'center', 'bold');
  fillRect(g, ax - 2, ty - 34, aw + 6, 30, '#000');
  text(g, '----FT', ax + aw / 2 + 1, ty - 19, 17, CYAN, 'center', 'bold');

  const vx = 712;
  const vw = 40;
  fillRect(g, vx, ty + 30, vw, th - 60, TAPE_BG);
  const vsY = (fpm: number) => ty + th / 2 - (clamp(fpm, -2000, 2000) / 2000) * (th / 2 - 40);
  for (const fpm of [-2000, -1000, -500, 500, 1000, 2000]) {
    line(g, vx, vsY(fpm), vx + (Math.abs(fpm) % 1000 === 0 ? 12 : 7), vsY(fpm), WHITE, 2);
    if (Math.abs(fpm) % 1000 === 0) {
      text(g, String(Math.abs(fpm) / 1000), vx + 24, vsY(fpm), 15, WHITE, 'center', 'bold');
    }
  }
  const pointerY = vsY(r.vsFpm);
  polygon(g, [vx + 2, pointerY, vx + 16, pointerY - 14, vx + 58, pointerY - 14, vx + 58, pointerY + 14, vx + 16, pointerY + 14], '#000', WHITE, 1.5);
  if (Math.abs(r.vsFpm) >= 100) {
    text(g, String(Math.round(r.vsFpm / 50) * 50), vx + 37, pointerY, 14, WHITE, 'center', 'bold');
  }

  // HSI.
  const hx = cx;
  const hy = 500;
  const hr = 130;
  circle(g, hx, hy, hr + 4, 'rgba(20,22,26,0.82)');
  clipped(g, 0, 300, W, H - 300, () => {
    drawRose(g, hx, hy, hr, r.headingDeg, { color: WHITE, labelSize: 20, letters: true, tickInner: 16 });
    // Ground-track diamond.
    g.save();
    g.translate(hx, hy);
    g.rotate(((r.trackDeg - r.headingDeg) * Math.PI) / 180);
    polygon(g, [0, -hr + 2, -7, -hr + 11, 0, -hr + 20, 7, -hr + 11], MAGENTA);
    g.restore();
    // Aircraft symbol.
    polygon(g, [hx, hy - 22, hx - 4, hy - 8, hx - 22, hy + 2, hx - 22, hy + 6, hx - 4, hy + 2, hx - 3, hy + 16, hx - 9, hy + 22, hx + 9, hy + 22, hx + 3, hy + 16, hx + 4, hy + 2, hx + 22, hy + 6, hx + 22, hy + 2, hx + 4, hy - 8], WHITE);
  });
  fillRect(g, hx - 36, hy - hr - 40, 72, 30, '#000');
  strokeRect(g, hx - 36, hy - hr - 40, 72, 30, WHITE, 1.5);
  text(g, `${headingReadout(r.headingDeg)}°`, hx, hy - hr - 25, 20, WHITE, 'center', 'bold', true);
  polygon(g, [hx, hy - hr - 2, hx - 7, hy - hr - 10, hx + 7, hy - hr - 10], WHITE);
  // OAT and ground speed boxes, lower left.
  fillRect(g, 0, H - 34, 150, 34, '#000');
  text(g, `OAT ${Math.round(r.satC)}°C`, 12, H - 17, 17, WHITE, 'left', 'bold');
  text(g, `GS ${Math.round(r.groundSpeedKt)}KT`, 170, H - 17, 17, WHITE, 'left', 'bold');
}

/**
 * One engine strip gauge: horizontal bar per engine with a pointer, label above and value to the right.
 * @param redline fraction of the bar at which the red limit line is drawn, or null.
 */
function stripBar(g: Ctx, x: number, y: number, label: string, fractions: [number, number], values: [string, string], redline: number | null): void {
  text(g, label, x + 72, y, 15, WHITE, 'center', 'bold');
  const bx = x + 12;
  const bw = 120;
  for (let i = 0; i < 2; i += 1) {
    const by = y + 16 + i * 22;
    fillRect(g, bx, by, bw, 12, '#2a2d31');
    fillRect(g, bx, by, bw * clamp(fractions[i], 0, 1), 12, '#178a2b');
    if (redline !== null) {
      fillRect(g, bx + bw * redline - 2, by - 3, 4, 18, '#e8261b');
    }
    const px = bx + bw * clamp(fractions[i], 0, 1);
    polygon(g, [px, by - 2, px - 6, by - 10, px + 6, by - 10], WHITE);
    line(g, px, by - 2, px, by + 12, WHITE, 2);
    text(g, i === 0 ? 'L' : 'R', bx - 8, by + 6, 12, WHITE, 'center', 'bold');
    text(g, values[i], bx + bw + 6, by + 6, 13, GREEN, 'left', 'bold', true);
  }
}

function paintMfd(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, W, H, '#000');
  topBar(g, r, `GS ${Math.round(r.groundSpeedKt)}KT`, `ETE --:--`);
  // Engine indication system strip.
  fillRect(g, 0, 46, 176, H - 46, '#0c0e12');
  line(g, 176, 46, 176, H, '#5d6470', 2);
  text(g, 'ENGINE', 88, 64, 16, CYAN, 'center', 'bold');
  const load = Math.round(r.enginePower * 100);
  stripBar(g, 6, 96, 'LOAD %', [r.enginePower, r.enginePower], [`${load}`, `${load}`], 1);
  // Both engines run from the one engine model of the simulation, so they read alike.
  const rpm = Math.round(r.engineRpm / 10) * 10;
  stripBar(g, 6, 176, 'RPM', [r.engineRpm / RPM_SCALE_MAX, r.engineRpm / RPM_SCALE_MAX], [`${rpm}`, `${rpm}`], DA62_RATED_RPM / RPM_SCALE_MAX);
  text(g, 'OAT', 30, 270, 15, WHITE, 'left', 'bold');
  text(g, `${Math.round(r.satC)}°C`, 150, 270, 15, GREEN, 'right', 'bold', true);
  text(g, 'THROTTLE', 30, 300, 15, WHITE, 'left', 'bold');
  text(g, `${Math.round(r.throttle * 100)}%`, 150, 300, 15, GREEN, 'right', 'bold', true);

  // Navigation map: track up, range rings, own aircraft.
  const mx = 488;
  const my = 430;
  const rangePx = 300;
  clipped(g, 178, 46, W - 178, H - 46, () => {
    fillRect(g, 178, 46, W - 178, H - 46, '#05070a');
    circle(g, mx, my, rangePx, null, '#8a8f98', 1.5);
    circle(g, mx, my, rangePx / 2, null, '#5a5f68', 1.2);
    clippedCircle(g, mx, my, rangePx + 40, () => {
      drawRose(g, mx, my, rangePx, r.trackDeg, { color: '#c8ccd2', labelSize: 18, letters: true, tickInner: 14 });
    });
    text(g, '10NM', mx + rangePx * 0.36, my - rangePx * 0.36, 15, '#c8ccd2', 'center', 'bold');
    text(g, '5', mx + rangePx * 0.18, my - rangePx * 0.18, 15, '#c8ccd2', 'center', 'bold');
    // Heading line from the aircraft.
    g.save();
    g.translate(mx, my);
    g.rotate(((r.headingDeg - r.trackDeg) * Math.PI) / 180);
    line(g, 0, 0, 0, -rangePx, 'rgba(255,255,255,0.35)', 1.5);
    g.restore();
    polygon(g, [mx, my - 22, mx - 4, my - 8, mx - 22, my + 2, mx - 22, my + 6, mx - 4, my + 2, mx - 3, my + 16, mx - 9, my + 22, mx + 9, my + 22, mx + 3, my + 16, mx + 4, my + 2, mx + 22, my + 6, mx + 22, my + 2, mx + 4, my - 8], WHITE);
    // North pointer.
    g.save();
    g.translate(W - 40, 90);
    g.rotate((-r.trackDeg * Math.PI) / 180);
    polygon(g, [0, -16, -8, 10, 0, 4, 8, 10], WHITE);
    g.restore();
    text(g, 'TRK UP', W - 40, 120, 13, WHITE, 'center', 'bold');
    fillRect(g, 180, 50, 230, 54, 'rgba(0,0,0,0.75)');
    const lat = `${r.latDeg >= 0 ? 'N' : 'S'}${padded(Math.floor(Math.abs(r.latDeg)), 2)}°${(((Math.abs(r.latDeg) % 1) * 60).toFixed(2)).padStart(5, '0')}'`;
    const lon = `${r.lonDeg >= 0 ? 'E' : 'W'}${padded(Math.floor(Math.abs(r.lonDeg)), 3)}°${(((Math.abs(r.lonDeg) % 1) * 60).toFixed(2)).padStart(5, '0')}'`;
    text(g, lat, 190, 66, 16, WHITE, 'left', 'bold', true);
    text(g, lon, 190, 90, 16, WHITE, 'left', 'bold', true);
  });
  text(g, 'MAP - NAVIGATION MAP', 488, H - 14, 15, WHITE, 'center', 'bold');
}

function paintGearLights(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 120, 160, '#121314');
  const gear = r.gear;
  lamp(g, 60, 34, 15, gear.green, GREEN);
  lamp(g, 30, 74, 15, gear.green, GREEN);
  lamp(g, 90, 74, 15, gear.green, GREEN);
  fillRect(g, 14, 104, 92, 30, gear.unsafe ? '#e8261b' : '#3a1210');
  text(g, 'GEAR', 60, 113, 11, gear.unsafe ? '#fff' : '#6a3a36', 'center', 'bold');
  text(g, 'UNSAFE', 60, 126, 11, gear.unsafe ? '#fff' : '#6a3a36', 'center', 'bold');
  text(g, 'GEAR', 60, 150, 12, WHITE, 'center', 'bold');
}

function paintFlapLights(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  fillRect(g, 0, 0, 120, 160, '#121314');
  const lights = flapLights(spec.flaps, r.flaps.position);
  spec.flaps.forEach((flap, i) => {
    const y = 26 + i * 40;
    lamp(g, 30, y, 12, lights[i], i === 0 ? GREEN : '#f4f0dc');
    text(g, flap.label, 78, y, 16, WHITE, 'center', 'bold');
  });
  text(g, 'FLAPS', 60, 150, 12, WHITE, 'center', 'bold');
}

export const G1000_PAINTERS: PainterSet = {
  pfd: { width: W, height: H, paint: paintPfd },
  mfd: { width: W, height: H, paint: paintMfd },
  gear: { width: 120, height: 160, paint: paintGearLights },
  flaps: { width: 120, height: 160, paint: paintFlapLights },
};

