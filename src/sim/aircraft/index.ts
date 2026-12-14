/**
 * The flyable aircraft: published data (./data) joined with the tuned flight-model
 * coefficients (./models).
 */

import { AIRCRAFT_IDS, type AircraftId, type AircraftSpec } from '../types';
import { AIRCRAFT_DATA } from './data';
import { AIRCRAFT_MODELS } from './models';

function build(): Record<AircraftId, AircraftSpec> {
  const out = {} as Record<AircraftId, AircraftSpec>;
  for (const id of AIRCRAFT_IDS) out[id] = { ...AIRCRAFT_DATA[id], model: AIRCRAFT_MODELS[id] };
  return out;
}

export const AIRCRAFT: Record<AircraftId, AircraftSpec> = build();
