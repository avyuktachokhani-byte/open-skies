/**
 * What the HUD shows, as plain strings and tones, computed from the live telemetry. Pure (no
 * React, no DOM, no Cesium): the HUD components only lay these values out, and the unit tests
 * check them directly (tests/unit/ui/hudModel.test.ts).
 */
import type { FlightTelemetry } from '@/engine/flight/FlightSystem';
import {
  altitudeInUnits,
  formatHeading,
  formatMach,
  formatNumber,
  formatSpeed,
  formatVerticalSpeed,
  speedInUnits,
  unitLabels,
  type UnitSystem,
} from '@/lib/units';
import type { AircraftSpec } from '@/sim/types';

export type HudTone = 'normal' | 'good' | 'warn' | 'danger' | 'dim';

export interface HudFlag {
  text: string;
  tone: HudTone;
}

export interface HudWarning extends HudFlag {
  /** Stable key (also the test id suffix). */
  id: 'stall' | 'overspeed' | 'pull-up' | 'terrain' | 'obstacle' | 'gear' | 'estimated';
}

export interface HudModel {
  /** Indicated airspeed in the chosen unit, digits only. */
  speed: string;
  speedUnit: string;
  /** Ground speed with its unit, "GS 103 kt". */
  groundSpeed: string;
  /** "M 0.78" for jets from Mach 0.4 upwards; null otherwise. */
  mach: string | null;
  /** Altitude above mean sea level, digits only. */
  altitude: string;
  altitudeUnit: string;
  /** "AGL 1,950 ft"; "AGL ---" while the ground is unknown. */
  agl: string;
  /** "+500 fpm" */
  verticalSpeed: string;
  verticalSpeedTone: HudTone;
  /** "090" */
  heading: string;
  /** 0..100 */
  throttlePercent: number;
  throttle: string;
  flaps: HudFlag;
  gear: HudFlag;
  brakes: HudFlag;
  /** null when the type has no spoilers. */
  spoilers: HudFlag | null;
  /** Most urgent first. */
  warnings: HudWarning[];
}

/** Jets also show their Mach number from this Mach upwards. */
const MACH_DISPLAY_FROM = 0.4;
/** Vertical speeds smaller than this (m/s, about 100 fpm) are shown in the normal tone. */
const VS_CALM_MS = 0.5;
/** Sinking faster than this near the ground colours the vertical speed amber (about 1 000 fpm). */
const VS_WARN_SINK_MS = 5;

export function gearFlag(gearRetractable: boolean, gearPos: number, leverDown: boolean): HudFlag {
  if (!gearRetractable) {
    return { text: 'FIXED', tone: 'dim' };
  }
  if (gearPos >= 0.999) {
    return { text: 'DOWN', tone: 'good' };
  }
  if (gearPos <= 0.001) {
    return { text: 'UP', tone: leverDown ? 'warn' : 'normal' };
  }
  return { text: 'TRANSIT', tone: 'warn' };
}

export function brakeFlag(parkingBrake: boolean, brake: number): HudFlag {
  if (parkingBrake) {
    return { text: 'PARK', tone: 'warn' };
  }
  if (brake > 0.05) {
    return { text: 'ON', tone: 'warn' };
  }
  return { text: 'OFF', tone: 'dim' };
}

/** null when the type has no spoilers. */
export function spoilerFlag(hasSpoilers: boolean, spoilerPos: number): HudFlag | null {
  if (!hasSpoilers) {
    return null;
  }
  if (spoilerPos <= 0.02) {
    return { text: 'RET', tone: 'dim' };
  }
  return { text: `EXT ${Math.round(spoilerPos * 100)}%`, tone: 'warn' };
}

/**
 * The placarded label of the flap detent the lever is in, with an arrow while the flaps are
 * still travelling to it.
 */
export function flapFlag(spec: AircraftSpec, flapIndex: number, flapPos: number): HudFlag {
  const detent = spec.flaps[Math.min(Math.max(Math.round(flapIndex), 0), spec.flaps.length - 1)];
  if (detent === undefined) {
    return { text: '—', tone: 'dim' };
  }
  const travelling = Math.abs(detent.position - flapPos) > 0.01;
  const arrow = travelling ? (detent.position > flapPos ? ' ↓' : ' ↑') : '';
  return { text: `${detent.label}${arrow}`, tone: travelling ? 'warn' : flapIndex === 0 ? 'dim' : 'normal' };
}

const HAZARD_WARNINGS: Record<NonNullable<FlightTelemetry['hazard']>, HudWarning> = {
  'pull-up': { id: 'pull-up', text: 'PULL UP', tone: 'danger' },
  terrain: { id: 'terrain', text: 'TERRAIN AHEAD', tone: 'danger' },
  obstacle: { id: 'obstacle', text: 'OBSTACLE AHEAD', tone: 'danger' },
  gear: { id: 'gear', text: 'TOO LOW — GEAR', tone: 'warn' },
};

/**
 * Active warnings, most urgent first: low altitude (the ground-proximity hazards), stall (red
 * when stalled, amber while the stall warner sounds), overspeed, and a note when the spawn
 * height had to be estimated. Nothing while crashed: the crash overlay says it all.
 */
export function hudWarnings(telemetry: FlightTelemetry, spawnEstimated: boolean): HudWarning[] {
  const warnings: HudWarning[] = [];
  if (telemetry.crashed !== null) {
    return warnings;
  }
  if (telemetry.hazard !== null) {
    warnings.push(HAZARD_WARNINGS[telemetry.hazard]);
  }
  if (telemetry.stalled) {
    warnings.push({ id: 'stall', text: 'STALL', tone: 'danger' });
  } else if (telemetry.stallWarning && !telemetry.onGround) {
    // The stall warner fires a few knots above the stall, like the real horn / stick shaker.
    warnings.push({ id: 'stall', text: 'STALL WARNING', tone: 'warn' });
  }
  if (telemetry.overspeed) {
    warnings.push({ id: 'overspeed', text: 'OVERSPEED', tone: 'danger' });
  }
  if (spawnEstimated) {
    warnings.push({ id: 'estimated', text: 'GROUND HEIGHT UNKNOWN', tone: 'warn' });
  }
  return warnings;
}

export function buildHudModel(
  telemetry: FlightTelemetry,
  spec: AircraftSpec,
  units: UnitSystem,
  spawnEstimated: boolean,
): HudModel {
  const labels = unitLabels(units);
  const jet = spec.published.engine.kind === 'turbofan';
  const mach = jet && telemetry.mach >= MACH_DISPLAY_FROM ? formatMach(telemetry.mach) : null;

  const vs = telemetry.verticalSpeedMs;
  const lowAndSinking = telemetry.aglM !== null && telemetry.aglM < 300 && -vs > VS_WARN_SINK_MS;
  const throttlePercent = Math.round(Math.min(Math.max(telemetry.throttle, 0), 1) * 100);

  return {
    speed: formatNumber(speedInUnits(Math.max(telemetry.iasMs, 0), units)),
    speedUnit: labels.speed,
    groundSpeed: `GS ${formatSpeed(Math.max(telemetry.groundSpeedMs, 0), units)}`,
    mach,
    altitude: formatNumber(altitudeInUnits(telemetry.altMslM, units)),
    altitudeUnit: labels.altitude,
    agl:
      telemetry.aglM === null
        ? `AGL --- ${labels.altitude}`
        : `AGL ${formatNumber(altitudeInUnits(Math.max(telemetry.aglM, 0), units))} ${labels.altitude}`,
    verticalSpeed: formatVerticalSpeed(vs, units),
    verticalSpeedTone: lowAndSinking ? 'warn' : Math.abs(vs) < VS_CALM_MS ? 'dim' : 'normal',
    heading: formatHeading(telemetry.headingDeg),
    throttlePercent,
    throttle: `${throttlePercent}%`,
    flaps: flapFlag(spec, telemetry.flapIndex, telemetry.flapPos),
    gear: gearFlag(spec.geometry.gearRetractable, telemetry.gearPos, telemetry.gearLeverDown),
    brakes: brakeFlag(telemetry.parkingBrake, telemetry.brake),
    spoilers: spoilerFlag(spec.hasSpoilers, telemetry.spoilerPos),
    warnings: hudWarnings(telemetry, spawnEstimated),
  };
}

/** True when two models would render the same (the HUD skips React updates otherwise). */
export function sameHudModel(a: HudModel | null, b: HudModel): boolean {
  if (a === null) {
    return false;
  }
  const flagsEqual = (x: HudFlag | null, y: HudFlag | null) =>
    x === y || (x !== null && y !== null && x.text === y.text && x.tone === y.tone);
  return (
    a.speed === b.speed &&
    a.speedUnit === b.speedUnit &&
    a.groundSpeed === b.groundSpeed &&
    a.mach === b.mach &&
    a.altitude === b.altitude &&
    a.altitudeUnit === b.altitudeUnit &&
    a.agl === b.agl &&
    a.verticalSpeed === b.verticalSpeed &&
    a.verticalSpeedTone === b.verticalSpeedTone &&
    a.heading === b.heading &&
    a.throttlePercent === b.throttlePercent &&
    flagsEqual(a.flaps, b.flaps) &&
    flagsEqual(a.gear, b.gear) &&
    flagsEqual(a.brakes, b.brakes) &&
    flagsEqual(a.spoilers, b.spoilers) &&
    a.warnings.length === b.warnings.length &&
    a.warnings.every((warning, index) => flagsEqual(warning, b.warnings[index]) && warning.id === b.warnings[index].id)
  );
}
