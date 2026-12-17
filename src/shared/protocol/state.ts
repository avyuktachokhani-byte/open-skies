import { z } from 'zod';
import { AIRCRAFT_IDS, type AircraftId } from '@/sim/types';
import { ALT_MAX_M, ALT_MIN_M, SIM_TIME_MAX_MS, SPEED_MAX_MS } from './limits';

/**
 * What every player publishes 15 times per second.
 * Angles in degrees, heights ellipsoidal metres, velocity in the local NED frame.
 */
export interface PlayerState {
  /** Geodetic latitude, degrees, −90…90. */
  lat: number;
  /** Longitude, degrees, −180…180. */
  lon: number;
  /** Ellipsoidal height of the CG, metres, −500…30 000. */
  alt: number;
  /** True heading, degrees, 0…360. */
  heading: number;
  /** Pitch, degrees, positive nose up, −90…90. */
  pitch: number;
  /** Roll, degrees, positive right wing down, −180…180. */
  roll: number;
  /** Velocity north / east / down, m/s; magnitude at most SPEED_MAX_MS. */
  vn: number;
  ve: number;
  vd: number;
  aircraft: AircraftId;
  /** Gear position, 0 = up, 1 = down and locked. */
  gear: number;
  /** Flap position, 0 = up, 1 = full. */
  flaps: number;
  /** Thrust lever, 0…1. */
  throttle: number;
  onGround: boolean;
  /**
   * Sender's simulation timestamp, milliseconds on a clock that advances with simulated time.
   * Receivers interpolate on this timeline, so it must be the time the pose is valid for.
   */
  t: number;
}

const range = (min: number, max: number) => z.number().min(min).max(max);
const unit = range(0, 1);

/**
 * The state on the wire: a fixed-order array, so 15 Hz traffic carries no key names.
 * [lat, lon, alt, heading, pitch, roll, vn, ve, vd, aircraftIndex, gear, flaps, throttle, onGround, t]
 */
export const WireStateSchema = z
  .tuple([
    range(-90, 90),
    range(-180, 180),
    range(ALT_MIN_M, ALT_MAX_M),
    range(0, 360),
    range(-90, 90),
    range(-180, 180),
    range(-SPEED_MAX_MS, SPEED_MAX_MS),
    range(-SPEED_MAX_MS, SPEED_MAX_MS),
    range(-SPEED_MAX_MS, SPEED_MAX_MS),
    z
      .number()
      .int()
      .min(0)
      .max(AIRCRAFT_IDS.length - 1),
    unit,
    unit,
    unit,
    z.union([z.literal(0), z.literal(1)]),
    range(0, SIM_TIME_MAX_MS),
  ])
  .refine((s) => s[6] * s[6] + s[7] * s[7] + s[8] * s[8] <= SPEED_MAX_MS * SPEED_MAX_MS, {
    message: `speed above ${SPEED_MAX_MS} m/s`,
  });

export type WireState = z.infer<typeof WireStateSchema>;

function round(value: number, scale: number): number {
  return Math.round(value * scale) / scale;
}

/**
 * Encodes a state for the wire, rounding to what a receiver can use: about a millimetre of
 * position, a hundredth of a degree, a centimetre per second, a microsecond of timestamp.
 * (Coarser position or time would show up as acceleration noise in the receiver's spline.)
 */
export function stateToWire(s: PlayerState): WireState {
  return [
    round(s.lat, 1e8),
    round(s.lon, 1e8),
    round(s.alt, 1e3),
    round(s.heading, 1e2),
    round(s.pitch, 1e2),
    round(s.roll, 1e2),
    round(s.vn, 1e2),
    round(s.ve, 1e2),
    round(s.vd, 1e2),
    Math.max(0, AIRCRAFT_IDS.indexOf(s.aircraft)),
    round(s.gear, 1e2),
    round(s.flaps, 1e2),
    round(s.throttle, 1e2),
    s.onGround ? 1 : 0,
    round(s.t, 1e3),
  ];
}

export function stateFromWire(w: WireState): PlayerState {
  return {
    lat: w[0],
    lon: w[1],
    alt: w[2],
    heading: w[3],
    pitch: w[4],
    roll: w[5],
    vn: w[6],
    ve: w[7],
    vd: w[8],
    aircraft: AIRCRAFT_IDS[w[9]],
    gear: w[10],
    flaps: w[11],
    throttle: w[12],
    onGround: w[13] === 1,
    t: w[14],
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Forces a locally produced state into the ranges the server accepts (wraps heading and
 * longitude, clamps the rest, scales an over-limit velocity down), so that a glitch in the
 * local simulation can never get this client flagged for sending invalid messages.
 */
export function clampPlayerState(s: PlayerState): PlayerState {
  let vn = finite(s.vn);
  let ve = finite(s.ve);
  let vd = finite(s.vd);
  const speed = Math.hypot(vn, ve, vd);
  // The margin keeps the rounded wire values inside the limit as well.
  const limit = SPEED_MAX_MS - 0.05;
  if (speed > limit) {
    const k = limit / speed;
    vn *= k;
    ve *= k;
    vd *= k;
  }
  const lon = finite(s.lon);
  const heading = finite(s.heading);
  return {
    lat: clamp(finite(s.lat), -90, 90),
    lon: lon >= -180 && lon <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180,
    alt: clamp(finite(s.alt), ALT_MIN_M, ALT_MAX_M),
    heading: heading >= 0 && heading < 360 ? heading : ((heading % 360) + 360) % 360,
    pitch: clamp(finite(s.pitch), -90, 90),
    roll: clamp(finite(s.roll), -180, 180),
    vn,
    ve,
    vd,
    aircraft: AIRCRAFT_IDS.includes(s.aircraft) ? s.aircraft : AIRCRAFT_IDS[0],
    gear: clamp(finite(s.gear), 0, 1),
    flaps: clamp(finite(s.flaps), 0, 1),
    throttle: clamp(finite(s.throttle), 0, 1),
    onGround: s.onGround === true,
    t: clamp(finite(s.t), 0, SIM_TIME_MAX_MS),
  };
}
