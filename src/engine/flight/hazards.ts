/**
 * Ground-proximity warnings for the HUD (a much simplified GPWS). Pure.
 *
 *  'pull-up'   sinking fast with the ground only seconds away
 *  'terrain'   the flight path runs into terrain within a few seconds
 *  'obstacle'  the flight path runs into a building / structure within a few seconds
 *  'gear'      low and descending with retractable gear still up
 *
 * A normal approach must stay quiet: with the gear down (or fixed) and a modest sink rate,
 * meeting the ground ahead at about the height of the ground below is a landing, not a hazard.
 */

export type Hazard = 'pull-up' | 'terrain' | 'obstacle' | 'gear';

export interface HazardInput {
  onGround: boolean;
  crashed: boolean;
  /** Height above the surface, metres; null when the ground is unknown. */
  aglM: number | null;
  /** Positive up, m/s. */
  verticalSpeedMs: number;
  /** Speed along the flight path, m/s. */
  speedMs: number;
  gearRetractable: boolean;
  /** 0 = up, 1 = down and locked. */
  gearPos: number;
  /** Distance along the flight path to the first thing in the way; null when it is clear. */
  aheadDistanceM: number | null;
  /** Collision source of that hit ('terrain', or a building / landmark / fixture source). */
  aheadSource: string | null;
  /** Height of the hit point above the surface under the aircraft, metres; null when unknown. */
  aheadRiseM: number | null;
}

/** The look-ahead ray reaches this many seconds along the flight path. */
export const LOOK_AHEAD_S = 8;
/** 'pull-up': closer than this many seconds to the ground at the present sink rate... */
export const PULL_UP_TIME_S = 6;
/** ...while sinking faster than this (about 800 ft/min). */
export const PULL_UP_SINK_MS = 4;
/** A descent slower than this, gear down, towards level ground is an approach. */
export const APPROACH_SINK_MS = 5;
/** Ground ahead within this height of the ground below counts as "the same ground". */
export const APPROACH_RISE_M = 10;
/** 'gear': below this height... */
export const GEAR_WARNING_AGL_M = 150;
/** ...and descending faster than this. */
export const GEAR_WARNING_SINK_MS = 0.5;

export function assessHazard(input: HazardInput): Hazard | null {
  if (input.onGround || input.crashed) {
    return null;
  }
  const sink = -input.verticalSpeedMs;
  const gearDown = !input.gearRetractable || input.gearPos > 0.99;

  if (input.aglM !== null && sink > PULL_UP_SINK_MS && input.aglM < sink * PULL_UP_TIME_S) {
    return 'pull-up';
  }

  if (input.aheadDistanceM !== null && input.speedMs > 1 && input.aheadDistanceM < input.speedMs * LOOK_AHEAD_S) {
    const structure = input.aheadSource !== null && input.aheadSource !== 'terrain';
    const approach =
      !structure &&
      gearDown &&
      sink > 0 &&
      sink <= APPROACH_SINK_MS &&
      input.aheadRiseM !== null &&
      input.aheadRiseM < APPROACH_RISE_M;
    if (!approach) {
      return structure ? 'obstacle' : 'terrain';
    }
  }

  if (!gearDown && input.aglM !== null && input.aglM < GEAR_WARNING_AGL_M && sink > GEAR_WARNING_SINK_MS) {
    return 'gear';
  }
  return null;
}
