/**
 * Instrument maths: how far needles turn, where tapes and horizons sit, what the flap and gear
 * indicators show. Pure (no DOM, no three.js) and unit-tested (tests/unit/cockpit/math.test.ts).
 *
 * Dial angles are DEGREES CLOCKWISE FROM 12 O'CLOCK, the way instrument makers draw dials.
 * Screen offsets are pixels with +y DOWN (canvas convention).
 */
import type { FlapSetting } from '@/sim/types';

export const KT_PER_MS = 3600 / 1852;
export const FT_PER_M = 1 / 0.3048;
export const FPM_PER_MS = 60 / 0.3048;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Wraps degrees to [0, 360). */
export function wrap360(deg: number): number {
  const wrapped = deg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/** Wraps degrees to (-180, 180]. */
export function wrap180(deg: number): number {
  const wrapped = wrap360(deg);
  return wrapped > 180 ? wrapped - 360 : wrapped;
}

// ---------------------------------------------------------------------------------------------
// Analog dials
// ---------------------------------------------------------------------------------------------

/** A dial as (value, angle) stops, strictly increasing in value; linear between stops, clamped outside. */
export type DialScale = readonly (readonly [value: number, angleDeg: number])[];

export function dialAngle(scale: DialScale, value: number): number {
  const v = Number.isFinite(value) ? value : scale[0][0];
  if (v <= scale[0][0]) {
    return scale[0][1];
  }
  for (let i = 1; i < scale.length; i += 1) {
    const [v1, a1] = scale[i];
    if (v <= v1) {
      const [v0, a0] = scale[i - 1];
      return a0 + ((v - v0) / (v1 - v0)) * (a1 - a0);
    }
  }
  return scale[scale.length - 1][1];
}

/**
 * Cessna 172S airspeed indicator (knots IAS): rest at 12 o'clock, 40 kt at 1 o'clock and
 * 200 kt just short of 12 o'clock again, linear in between (as the Cessna dial is printed).
 */
export const C172_ASI_SCALE: DialScale = [
  [0, 0],
  [40, 30],
  [200, 340],
];

/** Cessna 172S ASI arcs, knots IAS ([POH] 172S: white 40–85, green 48–129, yellow 129–163, red line 163). */
export const C172_ASI_ARCS = {
  white: [40, 85],
  green: [48, 129],
  yellow: [129, 163],
  redLine: 163,
} as const;

/** Vertical speed indicator, feet per minute: 0 at 9 o'clock, +-2000 fpm at about +-170 degrees, finer near zero. */
export const VSI_SCALE: DialScale = [
  [-2000, -260],
  [-1500, -220],
  [-1000, -180],
  [-500, -135],
  [0, -90],
  [500, -45],
  [1000, 0],
  [1500, 40],
  [2000, 80],
];

/** Cessna 172S tachometer, RPM: 0 at 7:30, 3500 at 4:30 (270 degree sweep). Green 2100–2700, red line 2700. */
export const C172_TACH_SCALE: DialScale = [
  [0, -135],
  [3500, 135],
];
export const C172_TACH_ARCS = { green: [2100, 2700], redLine: 2700 } as const;

/** The three altimeter pointers (100 ft, 1 000 ft and 10 000 ft), dial degrees. */
export function altimeterNeedles(altFt: number): { hundreds: number; thousands: number; tenThousands: number } {
  const alt = Number.isFinite(altFt) ? altFt : 0;
  return {
    hundreds: wrap360((alt / 1000) * 360),
    thousands: wrap360((alt / 10_000) * 360),
    tenThousands: wrap360((alt / 100_000) * 360),
  };
}

/** Standard-rate turn (3 degrees per second) tilts the turn coordinator's aircraft symbol to the "L"/"R" mark. */
export const STANDARD_RATE_DPS = 3;
export const TURN_COORDINATOR_MARK_DEG = 20;

/** Bank of the turn coordinator's aircraft symbol, degrees (positive = right wing down), limited to twice the mark. */
export function turnCoordinatorBank(turnRateDps: number): number {
  const rate = Number.isFinite(turnRateDps) ? turnRateDps : 0;
  return clamp((rate / STANDARD_RATE_DPS) * TURN_COORDINATOR_MARK_DEG, -2 * TURN_COORDINATOR_MARK_DEG, 2 * TURN_COORDINATOR_MARK_DEG);
}

/**
 * Inclinometer ball position, -1 (full left) .. 1 (full right), from the sideslip angle: the
 * ball moves to the side the relative wind comes from (beta > 0: wind from the right).
 * Eight degrees of sideslip puts it against the stop.
 */
export function slipBallOffset(betaDeg: number): number {
  return clamp((Number.isFinite(betaDeg) ? betaDeg : 0) / 8, -1, 1);
}

/** Rate of change of heading, degrees per second, from the body rates [p, q, r] and the attitude. */
export function turnRateDps(omega: readonly number[], pitchDeg: number, rollDeg: number): number {
  const phi = (rollDeg * Math.PI) / 180;
  const theta = clamp((pitchDeg * Math.PI) / 180, -1.5, 1.5);
  const rate = (omega[1] * Math.sin(phi) + omega[2] * Math.cos(phi)) / Math.cos(theta);
  return Number.isFinite(rate) ? (rate * 180) / Math.PI : 0;
}

// ---------------------------------------------------------------------------------------------
// Attitude, tapes, heading
// ---------------------------------------------------------------------------------------------

/**
 * Where the horizon sits for an attitude: the picture is rotated by -roll about the centre of
 * the instrument and the horizon is moved DOWN by pitch * pxPerDeg (nose up shows more sky).
 */
export function horizonTransform(
  pitchDeg: number,
  rollDeg: number,
  pxPerDeg: number,
): { rotationRad: number; offsetPx: number } {
  return {
    rotationRad: (-(Number.isFinite(rollDeg) ? rollDeg : 0) * Math.PI) / 180,
    offsetPx: (Number.isFinite(pitchDeg) ? pitchDeg : 0) * pxPerDeg,
  };
}

export interface TapeTick {
  value: number;
  /** Pixels from the tape's centre line, +y down (higher values are drawn above). */
  y: number;
  major: boolean;
}

/**
 * The ticks of a vertical tape that shows `value` on its centre line.
 * @param halfHeightPx half the visible height of the tape.
 * @param pxPerUnit pixels per unit of the tape.
 * @param step value between ticks; every `majorEvery`-th tick is major.
 * @param min ticks below this are not drawn (an airspeed tape stops at its bottom value).
 */
export function tapeTicks(
  value: number,
  halfHeightPx: number,
  pxPerUnit: number,
  step: number,
  majorEvery = 2,
  min = Number.NEGATIVE_INFINITY,
): TapeTick[] {
  const ticks: TapeTick[] = [];
  const v = Number.isFinite(value) ? value : 0;
  const span = halfHeightPx / pxPerUnit;
  const first = Math.ceil((v - span) / step);
  const last = Math.floor((v + span) / step);
  for (let i = first; i <= last; i += 1) {
    const tickValue = i * step;
    if (tickValue < min) {
      continue;
    }
    ticks.push({ value: tickValue, y: (v - tickValue) * pxPerUnit, major: i % majorEvery === 0 });
  }
  return ticks;
}

/** Pixel offset from the centre of a tape for a value (+y down): the place a bug or a band edge is drawn. */
export function tapeOffset(value: number, centreValue: number, pxPerUnit: number): number {
  return (centreValue - value) * pxPerUnit;
}

export interface HeadingTick {
  headingDeg: number;
  /** Degrees from the lubber line, positive to the right. */
  offsetDeg: number;
  major: boolean;
}

/** Ticks of a heading scale (rose or tape) within +-`halfRangeDeg` of the lubber line. */
export function headingTicks(headingDeg: number, halfRangeDeg: number, step = 5, majorEvery = 2): HeadingTick[] {
  const ticks: HeadingTick[] = [];
  const h = wrap360(headingDeg);
  const first = Math.ceil((h - halfRangeDeg) / step);
  const last = Math.floor((h + halfRangeDeg) / step);
  for (let i = first; i <= last; i += 1) {
    const value = i * step;
    ticks.push({ headingDeg: wrap360(value), offsetDeg: value - h, major: i % majorEvery === 0 });
  }
  return ticks;
}

/** Compass-card label for a heading tick: N / E / S / W at the cardinal points, else tens of degrees. */
export function compassLabel(headingDeg: number): string {
  const h = Math.round(wrap360(headingDeg));
  switch (h) {
    case 0:
      return 'N';
    case 90:
      return 'E';
    case 180:
      return 'S';
    case 270:
      return 'W';
    default:
      return String(Math.round(h / 10));
  }
}

/** Heading as the three digits pilots read: 0 is "360". */
export function headingReadout(headingDeg: number): string {
  const h = Math.round(wrap360(headingDeg));
  return String(h === 0 ? 360 : h).padStart(3, '0');
}

// ---------------------------------------------------------------------------------------------
// Flaps and gear
// ---------------------------------------------------------------------------------------------

/** Flaps closer than this (normalised travel) to a detent count as being at it. */
export const FLAP_AT_DETENT_TOLERANCE = 0.01;

export interface FlapIndication {
  /** Detent the lever / switch selects. */
  selectedIndex: number;
  selectedLabel: string;
  /** Detent the flaps actually are at, or null while they travel between detents. */
  actualIndex: number | null;
  /** Actual flap travel, 0 (up) .. 1 (full). */
  position: number;
  /** True while the flaps have not reached the selected detent. */
  inTransit: boolean;
}

export function flapIndication(flaps: readonly FlapSetting[], selectedIndex: number, flapPos: number): FlapIndication {
  const index = clamp(Math.round(Number.isFinite(selectedIndex) ? selectedIndex : 0), 0, flaps.length - 1);
  const position = clamp(Number.isFinite(flapPos) ? flapPos : 0, 0, 1);
  let actualIndex: number | null = null;
  for (let i = 0; i < flaps.length; i += 1) {
    // If two detents were ever closer together than the tolerance, the selected one wins.
    if (Math.abs(flaps[i].position - position) <= FLAP_AT_DETENT_TOLERANCE && (actualIndex === null || i === index)) {
      actualIndex = i;
    }
  }
  return {
    selectedIndex: index,
    selectedLabel: flaps[index]?.label ?? '',
    actualIndex,
    position,
    inTransit: Math.abs(flaps[index].position - position) > FLAP_AT_DETENT_TOLERANCE,
  };
}

/**
 * Diamond three-light flap indicator (UP green, middle and LDG white): the light of the detent
 * the flaps are at; while they travel, the two lights either side of the actual position.
 */
export function flapLights(flaps: readonly FlapSetting[], flapPos: number): boolean[] {
  const lights = flaps.map(() => false);
  const position = clamp(Number.isFinite(flapPos) ? flapPos : 0, 0, 1);
  for (let i = 0; i < flaps.length; i += 1) {
    if (Math.abs(flaps[i].position - position) <= FLAP_AT_DETENT_TOLERANCE) {
      lights[i] = true;
      return lights;
    }
  }
  for (let i = 1; i < flaps.length; i += 1) {
    if (position < flaps[i].position) {
      lights[i - 1] = true;
      lights[i] = true;
      return lights;
    }
  }
  lights[flaps.length - 1] = true;
  return lights;
}

/**
 * The physical lever detents for a flap setting list. Airbus "1" and "1+F" are one lever
 * position (the computer chooses 1+F below 100 kt), so settings whose label starts with the
 * previous detent's label followed by "+" share that detent.
 * @returns for every flap setting, the index of the lever detent it uses, and the detent labels.
 */
export function flapLeverDetents(flaps: readonly FlapSetting[]): { detentOf: number[]; labels: string[] } {
  const detentOf: number[] = [];
  const labels: string[] = [];
  for (let i = 0; i < flaps.length; i += 1) {
    const label = flaps[i].label;
    const previous = labels[labels.length - 1];
    if (previous !== undefined && label.startsWith(`${previous}+`)) {
      detentOf.push(labels.length - 1);
    } else {
      labels.push(label);
      detentOf.push(labels.length - 1);
    }
  }
  return { detentOf, labels };
}

export type GearState = 'down' | 'up' | 'transit' | 'fixed';

/** Gear closer than this to its end of travel counts as locked there. */
export const GEAR_LOCK_TOLERANCE = 0.001;

export interface GearIndication {
  state: GearState;
  /** Down-and-locked lights (three greens). */
  green: boolean;
  /** Gear not locked where the lever says (red "UNLK" / "GEAR UNSAFE" / crosshatched box). */
  unsafe: boolean;
  /** Gear lever position. */
  leverDown: boolean;
  /** 0 = up and locked, 1 = down and locked. */
  position: number;
}

export function gearIndication(retractable: boolean, gearPos: number, leverDown: boolean): GearIndication {
  if (!retractable) {
    return { state: 'fixed', green: false, unsafe: false, leverDown: true, position: 1 };
  }
  const position = clamp(Number.isFinite(gearPos) ? gearPos : 1, 0, 1);
  const down = position >= 1 - GEAR_LOCK_TOLERANCE;
  const up = position <= GEAR_LOCK_TOLERANCE;
  const state: GearState = down ? 'down' : up ? 'up' : 'transit';
  return {
    state,
    green: down,
    unsafe: state === 'transit' || (down && !leverDown) || (up && leverDown),
    leverDown,
    position,
  };
}

// ---------------------------------------------------------------------------------------------
// Engines and levers
// ---------------------------------------------------------------------------------------------

/** Airbus thrust lever angles, degrees: IDLE 0, CL 25, FLX/MCT 35, TOGA 45. */
export const AIRBUS_TLA = { idle: 0, climb: 25, flexMct: 35, toga: 45 } as const;

/**
 * Thrust lever angle from the lever position 0..1. Airbus levers with the autothrust off command
 * thrust directly, so the lever position is spread over IDLE..TOGA.
 */
export function thrustLeverAngleDeg(throttle: number, travelDeg: number): number {
  return clamp(Number.isFinite(throttle) ? throttle : 0, 0, 1) * travelDeg;
}

/** N1 dial (Airbus E/WD and Boeing EICAS round gauges): 0 % at 7:30, 110 % at about 3 o'clock. */
export const N1_SCALE: DialScale = [
  [0, -135],
  [110, 90],
];

/** The type's propeller RPM or N1 percent as a fraction of its maximum dial value. */
export function engineFraction(value: number, max: number): number {
  return clamp((Number.isFinite(value) ? value : 0) / max, 0, 1);
}
