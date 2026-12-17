/**
 * Pure helpers that pose the moving parts of a fighter exterior (src/data/modelManifest.ts,
 * `fighter` block): mixed control-surface angles, nozzle petals, the afterburner flame and the
 * canopy. Shared by the player's renderer (live SimState / Telemetry) and the remote renderer
 * (network state: lever, gear and flaps only).
 */
import type { ModelNozzle, ModelSurface } from '@/data/modelManifest';
import { AIRCRAFT } from '@/sim/aircraft';
import { commandedPowerLevel } from '@/sim/fighter/engine';
import type { FlightModelParams } from '@/sim/modelParams';
import type { AircraftId } from '@/sim/types';

/** The commands a fighter surface mixes (manifest header: signs and units). */
export interface SurfaceCommands {
  /** -1..1, positive nose up (SimState.elevator). */
  pitch: number;
  /** -1..1, positive roll right (SimState.aileron). */
  roll: number;
  /** -1..1, positive nose right (SimState.rudder). */
  yaw: number;
  /** Flap angle of the current detent, degrees (flapDegrees). */
  flapDeg: number;
  /** Speedbrake extension 0..1 (SimState.spoilerPos). */
  speedbrake: number;
  /** Leading-edge flap angle, degrees (Telemetry.lefDeg). */
  lefDeg: number;
}

export const NEUTRAL_COMMANDS: Readonly<SurfaceCommands> = { pitch: 0, roll: 0, yaw: 0, flapDeg: 0, speedbrake: 0, lefDeg: 0 };

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(Math.max(value, lo), hi);
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** Hinge angle of a surface, degrees: the sum of its gains times the commands, clamped to its travel. */
export function surfaceAngleDeg(surface: ModelSurface, c: SurfaceCommands): number {
  const g = surface.gains;
  const deg =
    (g.pitch ?? 0) * finite(c.pitch) +
    (g.roll ?? 0) * finite(c.roll) +
    (g.yaw ?? 0) * finite(c.yaw) +
    (g.flap ?? 0) * finite(c.flapDeg) +
    (g.speedbrake ?? 0) * finite(c.speedbrake) +
    (g.lef ?? 0) * finite(c.lefDeg);
  return clamp(deg, surface.minDeg, surface.maxDeg);
}

/**
 * Petal angle of a nozzle, degrees (positive opens), for an opening 0..1 (Telemetry.nozzle).
 * Without an opening (a flight model that does not report one) the petals stay in the modelled
 * rest pose.
 */
export function nozzlePetalDeg(nozzle: ModelNozzle, opening: number | undefined): number {
  if (opening === undefined || !Number.isFinite(opening)) {
    return 0;
  }
  return (clamp(opening, 0, 1) - nozzle.restOpening) * nozzle.degPerUnit;
}

/** What the afterburner flame node shows this frame. */
export interface FlameState {
  show: boolean;
  /** Scale along the plume (the node's -Z axis). */
  length: number;
  /** Scale across the plume. */
  radius: number;
}

export const FLAME_OFF: Readonly<FlameState> = { show: false, length: 1, radius: 1 };

/**
 * The flame burns only while the afterburner is lit (design.md 3.6); its length grows from a
 * minimum-reheat plume (45 %) to the full modelled plume at maximum afterburner, with a small
 * flicker so the shock diamonds do not look painted on.
 */
export function flameState(afterburner: 'off' | 'lighting' | 'lit' | undefined, fraction: number | undefined, timeS: number): FlameState {
  if (afterburner !== 'lit') {
    return FLAME_OFF;
  }
  const f = clamp(finite(fraction ?? 0), 0, 1);
  const flicker = 1 + 0.03 * Math.sin(timeS * 41) + 0.02 * Math.sin(timeS * 67 + 1.3);
  return { show: true, length: (0.45 + 0.55 * f) * flicker, radius: (0.85 + 0.15 * f) * (2 - flicker) };
}

/**
 * Nozzle opening for a power level 0..100 (design.md 3.4, schematic): open at idle, nearly closed
 * at MIL (50), opening again through the afterburner range.
 */
export function nozzleForPowerLevel(powerLevel: number): number {
  const p = clamp(finite(powerLevel), 0, 100);
  return p <= 50 ? 0.15 + 0.6 * Math.max(0, 1 - p / 25) : 0.15 + (0.85 * (p - 50)) / 50;
}

/** The MIL detent of a type's throttle lever, or null for a type without an afterburner. */
export function leverDetentOf(id: AircraftId): number | null {
  // The engine parameters are the flight model's; the lever detent is the one value the views
  // share with it (design.md 3.5: controls, touch slider and this renderer read it the same way).
  const engine = (AIRCRAFT[id].model as FlightModelParams).engine;
  return engine.kind === 'afterburning-turbofan' ? engine.leverDetent : null;
}

/** Engine state of a remote fighter, derived from its transmitted lever (the wire carries no engine state). */
export interface RemoteEngineState {
  afterburner: 'off' | 'lit';
  afterburnerFraction: number;
  nozzle: number | undefined;
}

/**
 * A remote aircraft's afterburner is lit iff its lever is beyond the type's MIL detent
 * (design.md, out of scope list: no AB flag on the wire). The nozzle follows the steady-state
 * power level of the lever; both ignore the spool lag, which the remote end does not know.
 */
export function remoteEngineState(id: AircraftId, throttle: number): RemoteEngineState {
  const detent = leverDetentOf(id);
  if (detent === null) {
    return { afterburner: 'off', afterburnerFraction: 0, nozzle: undefined };
  }
  const p = commandedPowerLevel(clamp(finite(throttle), 0, 1), detent);
  const lit = p > 50;
  return { afterburner: lit ? 'lit' : 'off', afterburnerFraction: lit ? (p - 50) / 50 : 0, nozzle: nozzleForPowerLevel(p) };
}

/**
 * Canopy opening 0..1. The canopy is closed whenever the engine runs; it opens only on the
 * ground, stationary, with the engine stopped (core speed below 5 %).
 */
export function canopyOpening(onGround: boolean, groundSpeedMs: number, engineRpmPct: number): number {
  return onGround && groundSpeedMs < 0.3 && engineRpmPct < 5 ? 1 : 0;
}
