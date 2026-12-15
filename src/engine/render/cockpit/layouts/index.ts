/** The cockpit layout of every flyable type. */
import type { AircraftId } from '@/sim/types';
import { A320NEO_COCKPIT } from './a320neo';
import { A359_COCKPIT } from './a359';
import { B789_COCKPIT } from './b789';
import { C172S_COCKPIT } from './c172s';
import { DA62_COCKPIT } from './da62';
import type { CockpitLayout } from './types';

export const COCKPIT_LAYOUTS: Readonly<Record<AircraftId, CockpitLayout>> = {
  c172s: C172S_COCKPIT,
  da62: DA62_COCKPIT,
  a320neo: A320NEO_COCKPIT,
  b789: B789_COCKPIT,
  a359: A359_COCKPIT,
};
