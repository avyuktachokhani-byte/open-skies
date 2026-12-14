/**
 * Shared scaffolding for the flight-model acceptance tests: unit constants, environments, and
 * the "test pilots" (small feedback laws that fly the aircraft through its public inputs only,
 * exactly as a human or the input layer would).
 */

import { AIRCRAFT, RigidBodyFlightModel } from '@/sim';
import type { AircraftId, ControlInput, Environment, GroundPlane, HandlingMode, Telemetry, Vec3 } from '@/sim';

export const DT = 1 / 120;
export const KT = 1852 / 3600;
export const FT = 0.3048;
export const FPM = 0.3048 / 60;
export const DEG = Math.PI / 180;

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function env(ground: GroundPlane | null = null, windNED: Vec3 = [0, 0, 0], turbulence = 0): Environment {
  return { windNED, turbulence, ground, isaDeltaK: 0 };
}

export function groundPlane(latDeg: number, lonDeg: number, height = 0, slopeNorth = 0, slopeEast = 0): GroundPlane {
  return { lat: latDeg * DEG, lon: lonDeg * DEG, height, slopeNorth, slopeEast };
}

export function controls(over: Partial<ControlInput> = {}): ControlInput {
  return { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, flapIndex: 0, gearDown: true, spoiler: 0, pitchTrim: 0, ...over };
}

/** The concrete model, optionally at a given mass (the published figures are quoted at MTOW / MLW). */
export function modelOf(id: AircraftId, massKg?: number): RigidBodyFlightModel {
  return new RigidBodyFlightModel(AIRCRAFT[id], { massKg });
}

/** Step the model for `seconds`, calling `each` (if given) before every step with fresh telemetry. */
export function fly(
  model: RigidBodyFlightModel,
  seconds: number,
  input: ControlInput,
  environment: Environment,
  mode: HandlingMode,
  each?: (t: Telemetry, time: number) => boolean | void,
): Telemetry {
  const t = model.telemetry(environment);
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    if (each) {
      model.telemetry(environment, t);
      if (each(t, i * DT) === false) break;
    }
    model.step(DT, input, environment, mode);
    if (model.state.crashed !== null) break;
  }
  return model.telemetry(environment, t);
}

/** Realistic mode: keep the wings level and the yaw rate damped with small aileron / rudder inputs. */
export function keepWingsLevel(model: RigidBodyFlightModel, t: Telemetry, input: ControlInput): void {
  input.roll = clamp(-2 * t.rollDeg * DEG - 1.0 * model.state.omega[0], -1, 1);
  input.yaw = clamp(-2 * model.state.omega[2], -1, 1);
}

/** Assisted mode: stick demand that holds a height above mean sea level. */
export function altitudeHoldStick(t: Telemetry, targetMslM: number): number {
  return clamp(0.01 * (targetMslM - t.altMslM) - 0.08 * t.verticalSpeedMs, -0.5, 0.5);
}

/** Smallest signed difference a - b between two headings, degrees. */
export function headingDelta(aDeg: number, bDeg: number): number {
  return ((aDeg - bDeg + 540) % 360) - 180;
}

export function isJet(id: AircraftId): boolean {
  return AIRCRAFT[id].published.engine.kind === 'turbofan';
}
