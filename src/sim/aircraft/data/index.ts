/**
 * Published figures and airframe geometry for every flyable aircraft, keyed by `AircraftId`
 * (five civil types, then the five fighters; see AIRCRAFT_IDS in ../../types).
 *
 * `AIRCRAFT_DATA[id]` is the `AircraftData` (everything in an `AircraftSpec` except the
 * flight-model parameters). `AIRCRAFT_DIMENSIONS[id]` carries the published wheelbase and
 * track plus the parked stance the geometry was built from.
 */

import type { AircraftData, AircraftId } from '../../types';
import { A320NEO_DATA, A320NEO_DIMENSIONS } from './a320neo';
import { A359_DATA, A359_DIMENSIONS } from './a359';
import { B789_DATA, B789_DIMENSIONS } from './b789';
import { C172S_DATA, C172S_DIMENSIONS } from './c172s';
import { DA62_DATA, DA62_DIMENSIONS } from './da62';
import { F16C_DATA, F16C_DIMENSIONS } from './f16c';
import { F35A_DATA, F35A_DIMENSIONS } from './f35a';
import { FA18E_DATA, FA18E_DIMENSIONS } from './fa18e';
import type { AircraftDimensions } from './stance';
import { SU27_DATA, SU27_DIMENSIONS } from './su27';
import { TYPHOON_DATA, TYPHOON_DIMENSIONS } from './typhoon';

export const AIRCRAFT_DATA: Record<AircraftId, AircraftData> = {
  c172s: C172S_DATA,
  da62: DA62_DATA,
  a320neo: A320NEO_DATA,
  b789: B789_DATA,
  a359: A359_DATA,
  f16c: F16C_DATA,
  fa18e: FA18E_DATA,
  f35a: F35A_DATA,
  typhoon: TYPHOON_DATA,
  su27: SU27_DATA,
};

export const AIRCRAFT_DIMENSIONS: Record<AircraftId, AircraftDimensions> = {
  c172s: C172S_DIMENSIONS,
  da62: DA62_DIMENSIONS,
  a320neo: A320NEO_DIMENSIONS,
  b789: B789_DIMENSIONS,
  a359: A359_DIMENSIONS,
  f16c: F16C_DIMENSIONS,
  fa18e: FA18E_DIMENSIONS,
  f35a: F35A_DIMENSIONS,
  typhoon: TYPHOON_DIMENSIONS,
  su27: SU27_DIMENSIONS,
};

export { A320NEO_DATA, A320NEO_DIMENSIONS } from './a320neo';
export { A359_DATA, A359_DIMENSIONS } from './a359';
export { B789_DATA, B789_DIMENSIONS } from './b789';
export { C172S_DATA, C172S_DIMENSIONS } from './c172s';
export { DA62_DATA, DA62_DIMENSIONS } from './da62';
export { F16C_DATA, F16C_DIMENSIONS } from './f16c';
export { F35A_DATA, F35A_DIMENSIONS } from './f35a';
export { FA18E_DATA, FA18E_DIMENSIONS } from './fa18e';
export { SU27_DATA, SU27_DIMENSIONS } from './su27';
export { TYPHOON_DATA, TYPHOON_DIMENSIONS } from './typhoon';
export {
  bodyPoint,
  gearContact,
  highLiftPosition,
  oneGSpeedKt,
  stratosphereKtas,
  ISA_STRATOSPHERE_SOUND_SPEED_KT,
  type AircraftDimensions,
  type GroundStance,
} from './stance';
