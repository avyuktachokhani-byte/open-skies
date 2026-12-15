/**
 * Boeing 787 flight deck displays (Boeing 787 Flight Crew Operations Manual display
 * descriptions, chapter 10 "Flight Instruments, Displays"; formats common with the 777 per
 * Boeing's 2005 flight deck announcement). Five 9 x 12-inch landscape units, 800 x 600 each:
 *
 *  'pfd'    speed tape with readout box and Mach, attitude with the white-outlined aircraft
 *           symbol, roll pointer and slip indicator, altitude tape with readout box, VSI with its
 *           pointer and digital value, heading arc, FMA boxes (empty: no autoflight simulated).
 *  'nd'     MAP mode: heading box, track line, range arcs, GS / TAS.
 *  'eicas'  N1 gauges with digital boxes, TAT, gear (DOWN / UP / crosshatched in transit),
 *           flap indicator (the selected setting, magenta while moving), memo messages.
 */
import type { AircraftSpec } from '@/sim/types';
import { clamp, dialAngle, headingReadout, N1_SCALE, tapeOffset, type DialScale } from './math';
import { clipped, dialArc, fillRect, line, padded, polar, polygon, strokeRect, text, type Ctx, type PainterSet } from './draw';
import { barberPole, drawHorizon, drawN1Dial, drawRollScale, drawRose, drawTape, drumReadout, tapeBand } from './glass';
import type { InstrumentReadings } from './readings';

const WHITE = '#ffffff';
const GREEN = '#2ee34a';
const MAGENTA = '#ff4ce4';
const AMBER = '#ffa21a';
const CYAN = '#2fd8ff';
const RED = '#ff2a1a';
const TAPE = 'rgba(70,74,82,0.9)';

function pfd(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 800, 600, '#000');
  const cx = 380;
  const cy = 290;
  drawHorizon(g, cx, cy, [190, 90, 380, 380], r.pitchDeg, r.rollDeg, {
    sky: '#1b84e0',
    ground: '#8c5b2a',
    horizon: WHITE,
    ladder: WHITE,
    pxPerDeg: 8.5,
    ladderHalfWidth: 44,
    labelSize: 17,
    labels: true,
    ladderRangeDeg: 20,
  });
  drawRollScale(g, cx, cy, r.rollDeg, r.slipBall, {
    radius: 172,
    color: WHITE,
    pointer: WHITE,
    marks: [10, 20, 30, 45, 60],
    slip: true,
    fixedScale: true,
  });
  // Aircraft symbol: black with white outline, centre square.
  for (const side of [-1, 1]) {
    const x0 = cx + side * 60;
    const x1 = cx + side * 140;
    polygon(g, [x0, cy - 6, x1, cy - 6, x1, cy + 6, x0 + side * 10, cy + 6, x0 + side * 10, cy + 26, x0, cy + 26], '#000', WHITE, 3);
  }
  fillRect(g, cx - 8, cy - 8, 16, 16, '#000');
  strokeRect(g, cx - 8, cy - 8, 16, 16, WHITE, 3);

  // Speed tape with the readout box.
  const sx = 70;
  const sy = 100;
  const sw = 96;
  const sh = 380;
  const pxPerKt = 3.8;
  const centre = Math.max(r.iasKt, 30);
  drawTape(g, sx, sy, sw, sh, r.iasKt, {
    background: TAPE,
    tick: WHITE,
    label: WHITE,
    labelSize: 21,
    pxPerUnit: pxPerKt,
    step: 10,
    labelEvery: 2,
    tickSide: 'right',
    tickLength: 14,
    labelDivisor: 1,
    min: 30,
  });
  tapeBand(g, sx + sw - 10, sy, 10, sh, centre, pxPerKt, 0, r.stallSpeedKt, RED);
  // Minimum manoeuvring speed band (amber): up to the speed with a 1.3 g margin to the stall.
  tapeBand(g, sx + sw - 6, sy, 6, sh, centre, pxPerKt, r.stallSpeedKt, r.stallSpeedKt * Math.sqrt(1.3), AMBER);
  const vmoY = sy + sh / 2 + tapeOffset(r.maxSpeedKt, centre, pxPerKt);
  if (vmoY > sy) {
    clipped(g, sx + sw - 10, sy, 10, vmoY - sy, () => barberPole(g, sx + sw - 10, sy, 10, sh, RED));
  }
  polygon(g, [sx - 6, sy + sh / 2 - 26, sx + sw - 8, sy + sh / 2 - 26, sx + sw - 8, sy + sh / 2 - 10, sx + sw + 6, sy + sh / 2, sx + sw - 8, sy + sh / 2 + 10, sx + sw - 8, sy + sh / 2 + 26, sx - 6, sy + sh / 2 + 26], '#000', WHITE, 2.5);
  drumReadout(g, sx - 4, sy + sh / 2 - 24, sw - 6, 48, r.iasKt, { size: 30, color: WHITE, rollWidth: 22, step: 1, rollDigits: 1, fixedDigits: 2 });
  if (r.mach >= 0.4) {
    text(g, `.${padded(Math.round(r.mach * 1000), 3).slice(-3)}`, sx + sw / 2, sy + sh + 28, 24, WHITE, 'center', 'bold', true);
  } else {
    text(g, `GS ${Math.round(r.groundSpeedKt)}`, sx + sw / 2, sy + sh + 28, 20, WHITE, 'center', 'bold');
  }

  // Altitude tape with the readout box.
  const ax = 590;
  const aw = 96;
  const pxPerFt = 0.38;
  drawTape(g, ax, sy, aw, sh, r.altFt, {
    background: TAPE,
    tick: WHITE,
    label: WHITE,
    labelSize: 19,
    pxPerUnit: pxPerFt,
    step: 100,
    labelEvery: 2,
    tickSide: 'left',
    tickLength: 14,
    labelDivisor: 1,
    min: -2000,
  });
  polygon(g, [ax - 14, sy + sh / 2, ax, sy + sh / 2 - 12, ax, sy + sh / 2 - 26, ax + aw + 6, sy + sh / 2 - 26, ax + aw + 6, sy + sh / 2 + 26, ax, sy + sh / 2 + 26, ax, sy + sh / 2 + 12], '#000', WHITE, 2.5);
  drumReadout(g, ax, sy + sh / 2 - 24, aw + 4, 48, r.altFt, { size: 26, color: WHITE, rollWidth: 36, step: 20, rollDigits: 2, fixedDigits: 3 });
  text(g, 'STD', ax + aw / 2, sy + sh + 28, 22, GREEN, 'center', 'bold');

  // Vertical speed indicator.
  const vx = 712;
  polygon(g, [vx, sy + 20, vx + 34, sy + 50, vx + 34, sy + sh - 50, vx, sy + sh - 20], 'rgba(70,74,82,0.6)');
  const vsScale: DialScale = [
    [-6000, -160],
    [-2000, -120],
    [-1000, -80],
    [0, 0],
    [1000, 80],
    [2000, 120],
    [6000, 160],
  ];
  const vsY = (fpm: number) => sy + sh / 2 - dialAngle(vsScale, fpm);
  for (const fpm of [-6000, -2000, -1000, -500, 500, 1000, 2000, 6000]) {
    line(g, vx + 2, vsY(fpm), vx + 12, vsY(fpm), WHITE, 2);
  }
  for (const fpm of [-6000, -2000, -1000, 1000, 2000, 6000]) {
    text(g, String(Math.abs(fpm) / 1000), vx + 22, vsY(fpm), 15, WHITE, 'center', 'bold');
  }
  line(g, vx + 70, sy + sh / 2, vx + 4, vsY(r.vsFpm), WHITE, 3.5);
  if (Math.abs(r.vsFpm) >= 400) {
    text(g, String(Math.round(r.vsFpm / 50) * 50), vx + 20, r.vsFpm > 0 ? sy - 2 : sy + sh + 8, 18, WHITE, 'center', 'bold');
  }

  // Heading arc at the bottom.
  const hx = cx;
  const hy = 800;
  const hr = 250;
  clipped(g, 180, 500, 400, 100, () => {
    g.fillStyle = 'rgba(70,74,82,0.6)';
    g.beginPath();
    g.arc(hx, hy, hr, 0, Math.PI * 2);
    g.fill();
    drawRose(g, hx, hy, hr, r.headingDeg, { color: WHITE, labelSize: 20, letters: false, tickInner: 16 });
  });
  polygon(g, [hx, hy - hr + 2, hx - 10, hy - hr - 16, hx + 10, hy - hr - 16], WHITE);
  const track = clamp((((r.trackDeg - r.headingDeg + 540) % 360) - 180), -25, 25);
  const [tx, ty] = polar(hx, hy, hr - 2, track);
  const [tx2, ty2] = polar(hx, hy, hr - 24, track);
  line(g, tx, ty, tx2, ty2, MAGENTA, 3);
  text(g, `${headingReadout(r.headingDeg)} H`, hx + 120, 580, 18, GREEN, 'left', 'bold');

  // FMA: three boxes, empty.
  for (const x of [190, 316, 442]) {
    strokeRect(g, x, 8, 120, 52, '#444', 2);
  }
}

function nd(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 800, 600, '#000');
  const cx = 400;
  const cy = 520;
  const radius = 430;
  clipped(g, 0, 50, 800, 550, () => {
    g.save();
    g.beginPath();
    g.arc(cx, cy, radius + 40, Math.PI * 1.12, Math.PI * 1.88);
    g.lineTo(cx, cy);
    g.closePath();
    g.clip();
    drawRose(g, cx, cy, radius, r.headingDeg, { color: WHITE, labelSize: 22, letters: false, tickInner: 20 });
    g.restore();
    dialArc(g, cx, cy, radius, -42, 42, WHITE, 2.5);
    dialArc(g, cx, cy, radius / 2, -46, 46, '#9aa0a8', 1.5);
  });
  // Heading box and pointer, track line.
  fillRect(g, cx - 50, 6, 100, 38, '#000');
  strokeRect(g, cx - 50, 6, 100, 38, WHITE, 2);
  text(g, headingReadout(r.headingDeg), cx, 26, 26, WHITE, 'center', 'bold', true);
  text(g, 'HDG', cx - 90, 26, 18, GREEN, 'center', 'bold');
  text(g, 'MAG', cx + 92, 26, 18, GREEN, 'center', 'bold');
  polygon(g, [cx, cy - radius + 2, cx - 11, cy - radius - 18, cx + 11, cy - radius - 18], WHITE);
  const track = (((r.trackDeg - r.headingDeg + 540) % 360) - 180);
  g.save();
  g.translate(cx, cy);
  g.rotate((track * Math.PI) / 180);
  line(g, 0, -30, 0, -radius, WHITE, 2);
  g.restore();
  // Own aircraft triangle.
  polygon(g, [cx, cy - 30, cx - 16, cy + 10, cx + 16, cy + 10], null, WHITE, 3);
  text(g, '20', cx - radius / 2 * 0.67 - 20, cy - radius / 2 * 0.74, 18, WHITE, 'center', 'bold');
  text(g, 'GS', 14, 24, 18, WHITE, 'left', 'bold');
  text(g, String(Math.round(r.groundSpeedKt)), 50, 24, 24, WHITE, 'left', 'bold', true);
  text(g, 'TAS', 112, 24, 18, WHITE, 'left', 'bold');
  text(g, String(Math.round(r.tasKt)), 156, 24, 24, WHITE, 'left', 'bold', true);
  text(g, `TRK ${headingReadout(r.trackDeg)}`, 786, 24, 18, MAGENTA, 'right', 'bold');
}

function eicas(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  fillRect(g, 0, 0, 800, 600, '#000');
  const sign = r.tatC >= 0 ? '+' : '';
  text(g, 'TAT', 18, 26, 18, WHITE, 'left', 'bold');
  text(g, `${sign}${Math.round(r.tatC)}c`, 64, 26, 20, GREEN, 'left', 'bold', true);
  for (const x of [130, 330]) {
    drawN1Dial(g, x, 170, 86, r.engineRpm, N1_SCALE, { arc: WHITE, needle: WHITE, readout: WHITE, box: WHITE, redline: RED }, 28);
    // Thrust lever command: the N1 the lever is set to, as a green reference line on the arc.
    const leverN1 = 20 + r.throttle * (104 - 20);
    const angle = dialAngle(N1_SCALE, leverN1);
    const [x0, y0] = polar(x, 170, 70, angle);
    const [x1, y1] = polar(x, 170, 96, angle);
    line(g, x0, y0, x1, y1, GREEN, 4);
  }
  text(g, 'N1', 230, 270, 22, CYAN, 'center', 'bold');

  // Gear: one box, DOWN in green, UP in white, crosshatched while in transit.
  const gx = 470;
  const gy = 330;
  text(g, 'GEAR', gx + 50, gy - 18, 18, CYAN, 'center', 'bold');
  if (r.gear.state === 'transit' || r.gear.unsafe) {
    strokeRect(g, gx, gy, 100, 40, WHITE, 2.5);
    clipped(g, gx, gy, 100, 40, () => {
      for (let x = gx - 40; x < gx + 120; x += 12) {
        line(g, x, gy + 40, x + 40, gy, WHITE, 1.5);
      }
    });
  } else if (r.gear.state === 'down') {
    strokeRect(g, gx, gy, 100, 40, GREEN, 2.5);
    text(g, 'DOWN', gx + 50, gy + 20, 24, GREEN, 'center', 'bold');
  } else {
    strokeRect(g, gx, gy, 100, 40, WHITE, 2.5);
    text(g, 'UP', gx + 50, gy + 20, 24, WHITE, 'center', 'bold');
  }

  // Flap indicator: vertical bar with the selected setting.
  const fx = 640;
  const fy = 300;
  const fh = 180;
  text(g, 'FLAPS', fx + 14, fy - 18, 18, CYAN, 'center', 'bold');
  strokeRect(g, fx, fy, 28, fh, WHITE, 2);
  fillRect(g, fx + 2, fy + 2, 24, (fh - 4) * clamp(r.flaps.position, 0, 1), WHITE);
  const selected = spec.flaps[r.flaps.selectedIndex];
  const selY = fy + fh * clamp(selected.position, 0, 1);
  line(g, fx - 10, selY, fx + 38, selY, r.flaps.inTransit ? MAGENTA : GREEN, 3);
  text(g, selected.label, fx + 46, selY, 24, r.flaps.inTransit ? MAGENTA : GREEN, 'left', 'bold');

  // Memos (white) and advisories (amber) the simulation can raise.
  const messages: [string, string][] = [];
  if (!r.onGround && r.spoilerLever > 0.02 && r.throttle > 0.6) {
    messages.push(['SPEEDBRAKE EXTENDED', AMBER]);
  }
  if (r.parkingBrake) {
    messages.push(['PARKING BRAKE SET', WHITE]);
  }
  if (r.spoilerLever > 0.02 && (r.onGround || r.throttle <= 0.6)) {
    messages.push(['SPEEDBRAKE', WHITE]);
  }
  messages.forEach(([message, color], i) => text(g, message, 470, 70 + i * 30, 21, color, 'left', 'bold'));
}

export const BOEING_PAINTERS: PainterSet = {
  pfd: { width: 800, height: 600, paint: pfd },
  nd: { width: 800, height: 600, paint: nd },
  eicas: { width: 800, height: 600, paint: eicas },
};
