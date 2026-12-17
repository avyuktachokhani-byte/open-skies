/**
 * What the HUD shows, as plain strings and tones, computed from the live telemetry. Pure (no
 * React, no DOM, no Cesium): the HUD components only lay these values out, and the unit tests
 * check them directly (tests/unit/ui/hudModel.test.ts).
 */
import type { FlightTelemetry } from '@/engine/flight/FlightSystem';
import {
  altitudeInUnits,
  formatAoa,
  formatHeading,
  formatLoadFactor,
  formatMach,
  formatNumber,
  formatSpeed,
  formatVerticalSpeed,
  speedInUnits,
  unitLabels,
  type UnitSystem,
} from '@/lib/units';
import type { FlightModelParams } from '@/sim/modelParams';
import type { AircraftSpec } from '@/sim/types';

export type HudTone = 'normal' | 'good' | 'warn' | 'danger' | 'dim';

export interface HudFlag {
  text: string;
  tone: HudTone;
}

export interface HudWarning extends HudFlag {
  /** Stable key (also the test id suffix). */
  id: 'stall' | 'over-g' | 'overspeed' | 'pull-up' | 'terrain' | 'obstacle' | 'gear' | 'estimated';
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
  /** "4.5 G" for fighters (one decimal); null for the other types. */
  gLoad: string | null;
  /** "α 12°" for fighters; null for the other types. */
  aoa: string | null;
  /** Fighters: afterburner state (flag `AB` while lit, `AB…` while lighting); null for the others. */
  afterburner: 'off' | 'lighting' | 'lit' | null;
  /** Types with a brake parachute: true while it is streamed (flag `CHUTE`). */
  chute: boolean;
  /** 0..100 */
  throttlePercent: number;
  /** Lever position of the MIL detent, 0..100 (the throttle bar's tick); null without one. */
  throttleDetentPercent: number | null;
  /** "62%"; afterburning types: "80%" of MIL below the detent, "MIL" at it, "AB 40%" above. */
  throttle: string;
  flaps: HudFlag;
  gear: HudFlag;
  brakes: HudFlag;
  /** null when the type has no spoilers (label "SPD BRK" on fighters, "SPLR" otherwise). */
  spoilers: HudFlag | null;
  spoilerLabel: string;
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

/** Share of the load-factor limits at which the over-g warning comes on. */
const OVER_G_FRACTION = 0.95;

/**
 * Fighters: the load factor is within 5 % of (or past) a limit of the flight-control system, in
 * flight (the limits the model flies to: the published ones, or the flagged estimate where no
 * negative limit is published).
 */
export function isOverG(telemetry: FlightTelemetry, spec: AircraftSpec): boolean {
  const fighter = (spec.model as FlightModelParams).fighter;
  if (fighter === undefined || telemetry.onGround || !Number.isFinite(telemetry.gLoad)) {
    return false;
  }
  const { gLimitPos, gLimitNeg } = fighter.control;
  return telemetry.gLoad > OVER_G_FRACTION * gLimitPos || telemetry.gLoad < OVER_G_FRACTION * gLimitNeg;
}

/**
 * Active warnings, most urgent first: low altitude (the ground-proximity hazards), stall (red
 * when stalled, amber while the stall warner sounds), over-g (fighters), overspeed, and a note
 * when the spawn height had to be estimated. Nothing while crashed: the crash overlay says it all.
 */
export function hudWarnings(telemetry: FlightTelemetry, spawnEstimated: boolean, spec?: AircraftSpec): HudWarning[] {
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
  if (spec !== undefined && isOverG(telemetry, spec)) {
    warnings.push({ id: 'over-g', text: 'OVER G', tone: 'danger' });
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
  const jet = spec.published.engine.kind !== 'piston';
  const mach = jet && telemetry.mach >= MACH_DISPLAY_FROM ? formatMach(telemetry.mach) : null;
  const fighter = (spec.model as FlightModelParams).fighter !== undefined;
  const detent = telemetry.leverDetent ?? null;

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
    gLoad: fighter ? formatLoadFactor(telemetry.gLoad) : null,
    aoa: fighter ? formatAoa(telemetry.alphaDeg) : null,
    afterburner: fighter ? (telemetry.afterburner ?? 'off') : null,
    chute: telemetry.dragChute === 'deployed',
    throttlePercent,
    throttleDetentPercent: detent === null ? null : Math.round(detent * 100),
    throttle: throttleText(telemetry.throttle, detent),
    flaps: flapFlag(spec, telemetry.flapIndex, telemetry.flapPos),
    gear: gearFlag(spec.geometry.gearRetractable, telemetry.gearPos, telemetry.gearLeverDown),
    brakes: brakeFlag(telemetry.parkingBrake, telemetry.brake),
    spoilers: spoilerFlag(spec.hasSpoilers, telemetry.spoilerPos),
    spoilerLabel: fighter ? 'SPD BRK' : 'SPLR',
    warnings: hudWarnings(telemetry, spawnEstimated, spec),
  };
}

/**
 * Throttle text: the lever in percent; with a MIL detent, percent of MIL below it, "MIL" at it
 * and "AB n%" (share of the afterburner range) above it.
 */
export function throttleText(lever: number, detent: number | null): string {
  const value = Math.min(Math.max(Number.isFinite(lever) ? lever : 0, 0), 1);
  if (detent === null) {
    return `${Math.round(value * 100)}%`;
  }
  if (Math.abs(value - detent) < 5e-4) {
    return 'MIL';
  }
  if (value < detent) {
    return `${Math.round((100 * value) / detent)}%`;
  }
  return `AB ${Math.round((100 * (value - detent)) / (1 - detent))}%`;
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
    a.gLoad === b.gLoad &&
    a.aoa === b.aoa &&
    a.afterburner === b.afterburner &&
    a.chute === b.chute &&
    a.throttlePercent === b.throttlePercent &&
    a.throttleDetentPercent === b.throttleDetentPercent &&
    a.throttle === b.throttle &&
    a.spoilerLabel === b.spoilerLabel &&
    flagsEqual(a.flaps, b.flaps) &&
    flagsEqual(a.gear, b.gear) &&
    flagsEqual(a.brakes, b.brakes) &&
    flagsEqual(a.spoilers, b.spoilers) &&
    a.warnings.length === b.warnings.length &&
    a.warnings.every((warning, index) => flagsEqual(warning, b.warnings[index]) && warning.id === b.warnings[index].id)
  );
}
