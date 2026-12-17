/** Tuned flight-model coefficients for every flyable aircraft, keyed by `AircraftId`. */

import type { FlightModelParams } from '../../modelParams';
import type { AircraftId } from '../../types';
import { A320NEO_MODEL } from './a320neo';
import { A359_MODEL } from './a359';
import { B789_MODEL } from './b789';
import { C172S_MODEL } from './c172s';
import { DA62_MODEL } from './da62';
import { F16C_MODEL } from './f16c';
import { F35A_MODEL } from './f35a';
import { FA18E_MODEL } from './fa18e';
import { SU27_MODEL } from './su27';
import { TYPHOON_MODEL } from './typhoon';

export const AIRCRAFT_MODELS: Record<AircraftId, FlightModelParams> = {
  c172s: C172S_MODEL,
  da62: DA62_MODEL,
  a320neo: A320NEO_MODEL,
  b789: B789_MODEL,
  a359: A359_MODEL,
  f16c: F16C_MODEL,
  fa18e: FA18E_MODEL,
  f35a: F35A_MODEL,
  typhoon: TYPHOON_MODEL,
  su27: SU27_MODEL,
};
