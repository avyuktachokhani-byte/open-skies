/**
 * Turns raw analogue positions (a finger on the on-screen stick, a gamepad thumbstick or
 * trigger) into control deflection. Pure: no DOM.
 *
 *  - Dead zone: a thumbstick never rests at exactly 0 and a finger never lands exactly on the
 *    centre, so a small circle around the centre counts as "centred". The dead zone is RADIAL
 *    (measured on the stick's distance from centre, not per axis), so a diagonal push does not
 *    snap to the axes, and the output is rescaled so that it starts from 0 at the dead zone's
 *    edge instead of jumping.
 *  - Expo: deflection = (1 - k) * d + k * d^3. Small movements give finer control than a
 *    straight line, full deflection still gives full deflection, and the curve is monotonic for
 *    any 0 <= k <= 1 (so the controls never reverse).
 */

export interface StickShape {
  /** Fraction of full travel, measured from the centre, that reads as centred. 0..<1. */
  deadZone: number;
  /** Expo blend k, 0 (linear) .. 1 (pure cube). */
  expo: number;
}

/** The on-screen stick: a finger is precise, so a small dead zone and a moderate expo. */
export const TOUCH_STICK_SHAPE: StickShape = { deadZone: 0.06, expo: 0.35 };
/** Gamepad thumbsticks: worn pads drift up to about 0.1-0.15 at rest. */
export const GAMEPAD_STICK_SHAPE: StickShape = { deadZone: 0.15, expo: 0.4 };
/** Gamepad right stick used as the throttle rate. */
export const GAMEPAD_THROTTLE_SHAPE: StickShape = { deadZone: 0.25, expo: 0.3 };
/** Analogue triggers rest at 0 but some report a few percent. */
export const GAMEPAD_TRIGGER_DEAD_ZONE = 0.06;

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** The expo curve on -1..1 (sign kept). */
export function expoCurve(value: number, expo: number): number {
  const v = Math.min(Math.max(finite(value), -1), 1);
  const k = Math.min(Math.max(finite(expo), 0), 1);
  return (1 - k) * v + k * v * v * v;
}

/** A 0..1 magnitude after a dead zone, rescaled so that it starts at 0 at the dead zone's edge. */
export function deadZoneMagnitude(magnitude: number, deadZone: number): number {
  const m = Math.min(Math.max(finite(magnitude), 0), 1);
  const dz = Math.min(Math.max(finite(deadZone), 0), 0.95);
  return m <= dz ? 0 : (m - dz) / (1 - dz);
}

/**
 * A two-axis stick position (-1..1 each, any sign convention) shaped by a radial dead zone and
 * expo. Positions outside the unit circle (square-gated pads, fingers past the rim) are pulled
 * back onto it. @returns the shaped [x, y].
 */
export function shapeStick(x: number, y: number, shape: StickShape): [number, number] {
  const fx = finite(x);
  const fy = finite(y);
  const raw = Math.hypot(fx, fy);
  if (raw === 0) {
    return [0, 0];
  }
  const magnitude = deadZoneMagnitude(Math.min(raw, 1), shape.deadZone);
  if (magnitude === 0) {
    return [0, 0];
  }
  const shaped = expoCurve(magnitude, shape.expo);
  return [(fx / raw) * shaped, (fy / raw) * shaped];
}

/** One axis (-1..1) with a dead zone and expo. */
export function shapeAxis(value: number, shape: StickShape): number {
  const v = finite(value);
  const magnitude = deadZoneMagnitude(Math.abs(v), shape.deadZone);
  return Math.sign(v) * expoCurve(magnitude, shape.expo);
}

/** An analogue trigger (0..1) with a dead zone, linear after it. */
export function shapeTrigger(value: number, deadZone = GAMEPAD_TRIGGER_DEAD_ZONE): number {
  return deadZoneMagnitude(value, deadZone);
}

/** Where the on-screen stick's knob is, and what it commands. */
export interface TouchStickReading {
  /** Knob offset from the centre in pixels, limited to the travel circle (for drawing). */
  knobX: number;
  knobY: number;
  /** -1..1, + = roll right. */
  roll: number;
  /** -1..1, + = nose up. Dragging DOWN pulls the stick back, as on a real control stick. */
  pitch: number;
}

/**
 * The on-screen stick: a finger `dx`, `dy` CSS pixels from where it landed (right / down
 * positive), on a stick whose full deflection is `travelPx` from the centre.
 */
export function touchStickReading(dx: number, dy: number, travelPx: number, shape: StickShape = TOUCH_STICK_SHAPE): TouchStickReading {
  const travel = travelPx > 0 ? travelPx : 1;
  const fx = finite(dx);
  const fy = finite(dy);
  const distance = Math.hypot(fx, fy);
  const scale = distance > travel ? travel / distance : 1;
  const knobX = fx * scale;
  const knobY = fy * scale;
  const [roll, pitch] = shapeStick(knobX / travel, knobY / travel, shape);
  // Normalise -0 so callers and tests can compare with 0.
  return { knobX, knobY, roll: roll + 0, pitch: pitch + 0 };
}
