/**
 * Shared helpers for the aircraft data files.
 *
 * Manufacturer drawings (airport-planning documents, POH three-views) dimension an aircraft
 * PARKED ON ITS GEAR: stations are measured aft of the nose tip and heights above the ground.
 * The simulation wants everything in the BODY frame (x forward, y right, z DOWN, metres,
 * origin at the nominal CG). `bodyPoint` / `gearContact` do that conversion so that every
 * coordinate in the data files stays traceable to a published "station / height" pair.
 *
 * Height of a body point (x, z) above the ground when parked at pitch theta (nose up positive)
 * with the CG at height h:   H = h + x sin(theta) - z cos(theta)
 */

import type { Vec3 } from '../../types';

/** How the aircraft sits on the ground at rest, and where the nominal CG is. */
export interface GroundStance {
  /** Nominal CG, metres aft of the nose tip (measured along the fuselage reference line). */
  cgStationM: number;
  /** Height of the nominal CG above the ground with the aircraft parked, metres. */
  cgHeightM: number;
  /** Fuselage reference line pitch when parked, degrees, positive nose up. */
  groundPitchDeg: number;
  /**
   * Strut + tyre compression at rest, metres (same value for every leg). `GearPoint.pos` is the
   * tyre contact point with the strut FULLY EXTENDED, i.e. this far below the parked position
   * along body +z. A flight model that sizes each leg's spring so that it compresses by this
   * amount under its static load reproduces the published ground clearances and attitude.
   */
  gearStaticDeflectionM: number;
}

/**
 * Published landing-gear dimensions plus the parked stance, exported next to every
 * `AircraftData` so tests (and the 3D model generator) can check geometry against them.
 */
export interface AircraftDimensions {
  /** PUBLISHED nose-gear to main-gear distance, metres. */
  wheelbaseM: number;
  /** PUBLISHED main-gear track, centre of left leg (bogie) to centre of right leg, metres. */
  trackM: number;
  /** Nose-gear axle, metres aft of the nose tip. */
  noseGearStationM: number;
  stance: GroundStance;
}

const DEG = Math.PI / 180;

function mm(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * Body-frame coordinates of a point given the way drawings give it: station aft of the nose
 * tip, lateral offset (positive right) and height above the ground with the aircraft parked.
 */
export function bodyPoint(stance: GroundStance, stationM: number, yM: number, heightM: number): Vec3 {
  const theta = stance.groundPitchDeg * DEG;
  const x = stance.cgStationM - stationM;
  const z = (stance.cgHeightM + x * Math.sin(theta) - heightM) / Math.cos(theta);
  return [mm(x), mm(yM), mm(z)];
}

/**
 * Body-frame tyre contact point of a gear leg at FULL EXTENSION: the point that touches the
 * ground when parked (height 0), moved `gearStaticDeflectionM` further along body +z.
 */
export function gearContact(stance: GroundStance, stationM: number, yM: number): Vec3 {
  const p = bodyPoint(stance, stationM, yM, 0);
  return [p[0], p[1], mm(p[2] + stance.gearStaticDeflectionM)];
}

/**
 * Normalised high-lift position (0 = clean, 1 = landing configuration) for aircraft whose
 * first detent moves the leading-edge slats only. The slats carry 20 % of the travel and the
 * trailing-edge flaps 80 %, so every detent has a distinct, strictly increasing position.
 * Both arguments are fractions (0..1) of the full slat / flap deflection.
 */
export function highLiftPosition(slatFraction: number, flapFraction: number): number {
  return mm(0.2 * slatFraction + 0.8 * flapFraction);
}

/** Speed of sound in the ISA stratosphere (216.65 K, 36 089 ft to 65 617 ft), knots. */
export const ISA_STRATOSPHERE_SOUND_SPEED_KT = 573.57;

/** True airspeed, knots (rounded), for a Mach number at an ISA altitude at or above 36 089 ft. */
export function stratosphereKtas(mach: number): number {
  return Math.round(mach * ISA_STRATOSPHERE_SOUND_SPEED_KT);
}

// ---- unit conversions for figures published in imperial / technical units ------------------------

/** Pounds to kilograms (exact). */
export const LB_TO_KG = 0.45359237;
/** Pound-force to kilonewtons. */
export const LBF_TO_KN = 0.0044482216152605;
/** Kilogram-force to kilonewtons (exact). */
export const KGF_TO_KN = 0.00980665;
/** Feet to metres (exact). */
export const FT_TO_M = 0.3048;
/** Kilometres per hour to knots (exact). */
export const KMH_TO_KT = 1 / 1.852;

const KNOT_MS = 1852 / 3600;
const SEA_LEVEL_DENSITY = 1.225;
const STANDARD_GRAVITY = 9.80665;

/**
 * Speed (knots; at sea level ISA true = calibrated airspeed) at which a wing of `wingAreaM2`
 * carries `massKg` in 1-g level flight at lift coefficient `cl`. Used for the DERIVED 1-g
 * minimum speeds of the fighters: V = sqrt(2 m g / (rho0 S CL)).
 */
export function oneGSpeedKt(massKg: number, wingAreaM2: number, cl: number): number {
  return Math.sqrt((2 * massKg * STANDARD_GRAVITY) / (SEA_LEVEL_DENSITY * wingAreaM2 * cl)) / KNOT_MS;
}
