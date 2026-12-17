/**
 * Public entry point of the flight simulation.
 *
 *   const model = createFlightModel('c172s');
 *   const levers = model.reset(spawn, env);
 *   model.step(1 / 120, input, env, 'assisted');
 *   const t = model.telemetry(env, reusedTelemetryObject);
 */

import { AIRCRAFT } from './aircraft';
import { RigidBodyFlightModel, type FlightModelOptions } from './flightModel';
import type { AircraftId, FlightModel } from './types';

export * from './types';
export * from './atmosphere';
export { AIRCRAFT } from './aircraft';
export { RigidBodyFlightModel, type FlightModelOptions, type TrimRequest, type TrimResult } from './flightModel';
export { cleanStallCasMs, cruiseSafeSpeedMs, levelTrim, throttleDetent, type LevelTrimOptions } from './performance';
export type { FlightModelParams } from './modelParams';

/** Create the flight model of a type. `options.massKg` overrides the default mass. */
export function createFlightModel(id: AircraftId, options?: FlightModelOptions): FlightModel {
  return new RigidBodyFlightModel(AIRCRAFT[id], options);
}
