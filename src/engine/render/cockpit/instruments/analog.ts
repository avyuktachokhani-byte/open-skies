/**
 * Classic round gauges of the Cessna 172S "six-pack" panel (Cessna 172S Information Manual,
 * section 7, instrument panel): airspeed indicator, attitude indicator, altimeter, turn
 * coordinator, heading indicator, vertical speed indicator, tachometer, the flap position
 * indicator beside the flap lever and the magnetic compass on the windshield centre strip.
 *
 * Each dial is drawn in a 200 x 200 design box (centre 100, 100; face radius 96).
 */
import type { AircraftSpec } from '@/sim/types';
import {
  altimeterNeedles,
  C172_ASI_ARCS,
  C172_ASI_SCALE,
  C172_TACH_ARCS,
  C172_TACH_SCALE,
  clamp,
  dialAngle,
  horizonTransform,
  turnCoordinatorBank,
  TURN_COORDINATOR_MARK_DEG,
  VSI_SCALE,
  wrap360,
} from './math';
import { circle, clippedCircle, dialArc, fillRect, line, needle, polar, polygon, text, tick, type Ctx, type PainterSet } from './draw';
import type { InstrumentReadings } from './readings';

const C = 100;
const FACE_R = 96;
const WHITE = '#f2f2ee';
const FACE = '#101112';
const ORANGE = '#ff9d1c';

function face(g: Ctx): void {
  circle(g, C, C, 100, '#050505');
  circle(g, C, C, FACE_R, FACE);
}

function hub(g: Ctx): void {
  circle(g, C, C, 7, '#222', '#555', 1.5);
}

function paintAsi(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const scale = C172_ASI_SCALE;
  const a = (kt: number) => dialAngle(scale, kt);
  dialArc(g, C, C, 76, a(C172_ASI_ARCS.white[0]), a(C172_ASI_ARCS.white[1]), WHITE, 6);
  dialArc(g, C, C, 84, a(C172_ASI_ARCS.green[0]), a(C172_ASI_ARCS.green[1]), '#1fbf3a', 8);
  dialArc(g, C, C, 84, a(C172_ASI_ARCS.yellow[0]), a(C172_ASI_ARCS.yellow[1]), '#f2d21b', 8);
  tick(g, C, C, 76, 92, a(C172_ASI_ARCS.redLine), '#e8261b', 5);
  for (let kt = 40; kt <= 200; kt += 5) {
    const major = kt % 10 === 0;
    tick(g, C, C, major ? 74 : 82, 92, a(kt), WHITE, major ? 3 : 1.6);
  }
  for (let kt = 40; kt <= 200; kt += 20) {
    const [x, y] = polar(C, C, 58, a(kt));
    text(g, String(kt), x, y, 15, WHITE, 'center', 'bold');
  }
  text(g, 'AIRSPEED', C, C - 22, 10, WHITE);
  text(g, 'KNOTS', C, C + 26, 10, WHITE);
  needle(g, C, C, a(r.iasKt), 88, 6, WHITE, 14);
  hub(g);
}

function paintAttitude(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const pxPerDeg = 2.6;
  const { rotationRad, offsetPx } = horizonTransform(clamp(r.pitchDeg, -40, 40), r.rollDeg, pxPerDeg);
  clippedCircle(g, C, C, FACE_R - 1, () => {
    g.save();
    g.translate(C, C);
    g.rotate(rotationRad);
    // The bank scale and pointer are on the sky card and turn with it.
    g.save();
    g.translate(0, offsetPx);
    fillRect(g, -300, -300, 600, 300, '#2f7fd4');
    fillRect(g, -300, 0, 600, 300, '#6b4424');
    line(g, -300, 0, 300, 0, WHITE, 2.5);
    for (const deg of [-20, -10, 10, 20]) {
      const y = -deg * pxPerDeg;
      line(g, -22, y, 22, y, WHITE, 2);
      text(g, String(Math.abs(deg)), -32, y, 10, WHITE, 'center', 'bold');
      text(g, String(Math.abs(deg)), 32, y, 10, WHITE, 'center', 'bold');
    }
    for (const deg of [-15, -5, 5, 15]) {
      const y = -deg * pxPerDeg;
      line(g, -10, y, 10, y, WHITE, 1.6);
    }
    g.restore();
    // Bank pointer on the inner card.
    polygon(g, [0, -70, -7, -58, 7, -58], WHITE);
    g.restore();
  });
  // Fixed bank scale on the case: 10, 20, 30, 60 and 90 degrees, 45-degree triangles.
  dialArc(g, C, C, 86, -90, 90, '#aaa', 1);
  for (const mark of [10, 20, 30, 60, 90]) {
    for (const side of [-1, 1]) {
      tick(g, C, C, 80, 94, side * mark, WHITE, mark >= 30 ? 3.5 : 2);
    }
  }
  for (const side of [-1, 1]) {
    const [x, y] = polar(C, C, 84, side * 45);
    circle(g, x, y, 3, WHITE);
  }
  polygon(g, [C, 6, C - 8, 18, C + 8, 18], ORANGE);
  // Miniature aircraft (fixed to the case).
  g.lineCap = 'round';
  line(g, C - 52, C, C - 16, C, ORANGE, 6);
  line(g, C + 16, C, C + 52, C, ORANGE, 6);
  line(g, C - 16, C, C - 8, C + 10, ORANGE, 5);
  line(g, C + 16, C, C + 8, C + 10, ORANGE, 5);
  line(g, C - 8, C + 10, C + 8, C + 10, ORANGE, 5);
  g.lineCap = 'butt';
  circle(g, C, C, 4, ORANGE);
  // Lower case: the stand of the miniature aircraft.
  polygon(g, [C - 40, 190, C - 14, C + 36, C + 14, C + 36, C + 40, 190], '#1c1c1c');
}

function paintAltimeter(g: Ctx, r: InstrumentReadings): void {
  face(g);
  for (let i = 0; i < 50; i += 1) {
    const major = i % 5 === 0;
    tick(g, C, C, major ? 76 : 84, 93, i * 7.2, WHITE, major ? 3 : 1.6);
  }
  for (let i = 0; i < 10; i += 1) {
    const [x, y] = polar(C, C, 63, i * 36);
    text(g, String(i), x, y, 18, WHITE, 'center', 'bold');
  }
  text(g, 'ALT', C, C - 34, 10, WHITE);
  text(g, '100 FEET', C - 30, C + 6, 8, WHITE);
  // Kollsman window: standard pressure (the simulation flies the ISA atmosphere).
  fillRect(g, C + 30, C - 9, 44, 18, '#000');
  text(g, '29.92', C + 52, C, 12, WHITE, 'center', 'bold', true);
  const needles = altimeterNeedles(r.altFt);
  // 10 000 ft pointer: thin needle with a triangle at the dial edge.
  g.save();
  g.translate(C, C);
  g.rotate((needles.tenThousands * Math.PI) / 180);
  line(g, 0, 0, 0, -80, WHITE, 1.6);
  polygon(g, [0, -92, -6, -78, 6, -78], WHITE);
  g.restore();
  needle(g, C, C, needles.thousands, 52, 11, WHITE, 8);
  needle(g, C, C, needles.hundreds, 86, 6, WHITE, 16);
  hub(g);
}

function paintTurnCoordinator(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const mark = TURN_COORDINATOR_MARK_DEG;
  for (const side of [-1, 1]) {
    // Wings-level and standard-rate marks.
    tick(g, C, C, 70, 88, side * 90, WHITE, 4);
    tick(g, C, C, 70, 88, side * (90 + mark), WHITE, 4);
  }
  text(g, 'L', C - 70, C + 40, 14, WHITE, 'center', 'bold');
  text(g, 'R', C + 70, C + 40, 14, WHITE, 'center', 'bold');
  text(g, 'TURN COORDINATOR', C, C - 50, 9, WHITE);
  text(g, '2 MIN', C, C + 30, 9, WHITE);
  text(g, 'NO PITCH', C, C + 76, 7, WHITE);
  text(g, 'INFORMATION', C, C + 85, 7, WHITE);
  // Inclinometer: curved tube with the ball.
  g.save();
  g.beginPath();
  g.arc(C, C - 20, 90, ((90 - 24) * Math.PI) / 180, ((90 + 24) * Math.PI) / 180);
  g.strokeStyle = '#d8d4c4';
  g.lineWidth = 18;
  g.stroke();
  g.restore();
  line(g, C - 10, C + 60, C - 10, C + 78, '#000', 1.5);
  line(g, C + 10, C + 60, C + 10, C + 78, '#000', 1.5);
  const ballAngle = 90 - clamp(r.slipBall, -1, 1) * 20;
  const bx = C + 90 * Math.cos((ballAngle * Math.PI) / 180);
  const by = C - 20 + 90 * Math.sin((ballAngle * Math.PI) / 180);
  circle(g, bx, by, 8, '#111');
  // The miniature aircraft banks with the rate of turn.
  g.save();
  g.translate(C, C);
  g.rotate((turnCoordinatorBank(r.turnRateDps) * Math.PI) / 180);
  g.lineCap = 'round';
  line(g, -66, 0, 66, 0, WHITE, 6);
  circle(g, 0, 0, 10, WHITE);
  line(g, 0, -10, 0, -22, WHITE, 4);
  line(g, -16, 6, 16, 6, WHITE, 4);
  g.lineCap = 'butt';
  g.restore();
}

function paintHeadingIndicator(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const heading = wrap360(r.headingDeg);
  for (let deg = 0; deg < 360; deg += 5) {
    const angle = deg - heading;
    const major = deg % 10 === 0;
    tick(g, C, C, major ? 76 : 84, 94, angle, WHITE, major ? 2.6 : 1.4);
    if (deg % 30 === 0) {
      const labels: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      const label = labels[deg] ?? String(deg / 10);
      const [x, y] = polar(C, C, 62, angle);
      g.save();
      g.translate(x, y);
      g.rotate((angle * Math.PI) / 180);
      text(g, label, 0, 0, 17, WHITE, 'center', 'bold');
      g.restore();
    }
  }
  // Case marks every 45 degrees and the lubber line.
  for (const angle of [45, 90, 135, 180, 225, 270, 315]) {
    tick(g, C, C, 96, 100, angle, ORANGE, 3);
  }
  polygon(g, [C, 8, C - 6, 0, C + 6, 0], ORANGE);
  line(g, C, 4, C, 22, ORANGE, 3);
  // Fixed aircraft symbol.
  g.lineCap = 'round';
  line(g, C, C - 30, C, C + 30, ORANGE, 5);
  line(g, C - 28, C - 4, C + 28, C - 4, ORANGE, 5);
  line(g, C - 12, C + 24, C + 12, C + 24, ORANGE, 4);
  g.lineCap = 'butt';
}

function paintVsi(g: Ctx, r: InstrumentReadings): void {
  face(g);
  for (let fpm = -2000; fpm <= 2000; fpm += 100) {
    const major = fpm % 500 === 0;
    tick(g, C, C, major ? 74 : 84, 93, dialAngle(VSI_SCALE, fpm), WHITE, major ? 3 : 1.4);
  }
  for (const fpm of [-2000, -1500, -1000, -500, 0, 500, 1000, 1500, 2000]) {
    const [x, y] = polar(C, C, 60, dialAngle(VSI_SCALE, fpm));
    const label = fpm === 0 ? '0' : String(Math.abs(fpm) / 1000).replace(/^0\./, '.');
    text(g, label, x, y, 15, WHITE, 'center', 'bold');
  }
  text(g, 'UP', C - 40, C - 30, 10, WHITE, 'center', 'bold');
  text(g, 'DOWN', C - 38, C + 30, 10, WHITE, 'center', 'bold');
  text(g, 'VERTICAL SPEED', C + 18, C - 14, 7, WHITE);
  text(g, '1000 FT PER MIN', C + 18, C + 14, 7, WHITE);
  needle(g, C, C, dialAngle(VSI_SCALE, clamp(r.vsFpm, -2100, 2100)), 88, 6, WHITE, 14);
  hub(g);
}

function paintTachometer(g: Ctx, r: InstrumentReadings): void {
  face(g);
  const a = (rpm: number) => dialAngle(C172_TACH_SCALE, rpm);
  dialArc(g, C, C, 84, a(C172_TACH_ARCS.green[0]), a(C172_TACH_ARCS.green[1]), '#1fbf3a', 8);
  tick(g, C, C, 76, 93, a(C172_TACH_ARCS.redLine), '#e8261b', 5);
  for (let rpm = 0; rpm <= 3500; rpm += 100) {
    const major = rpm % 500 === 0;
    tick(g, C, C, major ? 74 : 83, 92, a(rpm), WHITE, major ? 3 : 1.4);
  }
  for (let rpm = 0; rpm <= 3500; rpm += 500) {
    const [x, y] = polar(C, C, 60, a(rpm));
    text(g, String(rpm / 100), x, y, 16, WHITE, 'center', 'bold');
  }
  text(g, 'RPM', C, C - 26, 11, WHITE, 'center', 'bold');
  text(g, 'HUNDREDS', C, C + 30, 8, WHITE);
  needle(g, C, C, a(clamp(r.engineRpm, 0, 3500)), 88, 6, WHITE, 14);
  hub(g);
}

/** Flap position indicator (60 x 200 design box): detent labels from the aircraft data, pointer at the actual flap angle. */
function paintFlapIndicator(g: Ctx, r: InstrumentReadings, spec: AircraftSpec): void {
  fillRect(g, 0, 0, 60, 200, '#141516');
  const flaps = spec.flaps;
  const maxDeg = flaps[flaps.length - 1].deg;
  const y = (deg: number) => 26 + (deg / maxDeg) * 150;
  line(g, 44, y(0), 44, y(maxDeg), WHITE, 2);
  for (const flap of flaps) {
    line(g, 38, y(flap.deg), 52, y(flap.deg), WHITE, 2.5);
    text(g, flap.label === 'UP' ? '0°' : flap.label, 22, y(flap.deg), 13, WHITE, 'center', 'bold');
  }
  text(g, 'FLAPS', 30, 192, 11, WHITE, 'center', 'bold');
  const actualDeg = r.flaps.position * maxDeg;
  polygon(g, [44, y(actualDeg), 58, y(actualDeg) - 7, 58, y(actualDeg) + 7], ORANGE);
}

/** Magnetic compass (200 x 100): the card is read from behind, so numbers run the "wrong" way. */
function paintCompass(g: Ctx, r: InstrumentReadings): void {
  fillRect(g, 0, 0, 200, 100, '#0b0b0b');
  const heading = wrap360(r.headingDeg);
  const pxPerDeg = 2.4;
  for (let deg = -60; deg <= 60; deg += 5) {
    const value = Math.round((heading + deg) / 5) * 5;
    const x = 100 - (value - heading) * pxPerDeg;
    const major = value % 10 === 0;
    line(g, x, 66, x, major ? 52 : 58, WHITE, major ? 2 : 1.2);
    if (value % 30 === 0) {
      const v = wrap360(value);
      const labels: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      text(g, labels[v] ?? String(v / 10), x, 36, 20, WHITE, 'center', 'bold');
    }
  }
  fillRect(g, 0, 74, 200, 26, '#1a1a1a');
  line(g, 100, 8, 100, 90, '#e8261b', 3);
}

export const ANALOG_PAINTERS: PainterSet = {
  asi: { width: 200, height: 200, paint: paintAsi },
  ai: { width: 200, height: 200, paint: paintAttitude },
  alt: { width: 200, height: 200, paint: paintAltimeter },
  tc: { width: 200, height: 200, paint: paintTurnCoordinator },
  hi: { width: 200, height: 200, paint: paintHeadingIndicator },
  vsi: { width: 200, height: 200, paint: paintVsi },
  tach: { width: 200, height: 200, paint: paintTachometer },
  flaps: { width: 60, height: 200, paint: paintFlapIndicator },
  compass: { width: 200, height: 100, paint: paintCompass },
};
