/** Tuned flight-model coefficients for every flyable aircraft, keyed by `AircraftId`. */

import type { FlightModelParams } from '../../modelParams';
import type { AircraftId } from '../../types';
import { A320NEO_MODEL } from './a320neo';
import { A359_MODEL } from './a359';
import { B789_MODEL } from './b789';
import { C172S_MODEL } from './c172s';
import { DA62_MODEL } from './da62';

export const AIRCRAFT_MODELS: Record<AircraftId, FlightModelParams> = {
  c172s: C172S_MODEL,
  da62: DA62_MODEL,
  a320neo: A320NEO_MODEL,
  b789: B789_MODEL,
  a359: A359_MODEL,
};
