/** Every instrument painter family, by the id a layout's surface names (layouts/types.ts PainterId). */
import type { PainterId } from '../layouts/types';
import { AIRBUS_PAINTERS } from './airbus';
import { ANALOG_PAINTERS } from './analog';
import { BOEING_PAINTERS } from './boeing';
import type { PainterSet } from './draw';
import { G1000_PAINTERS } from './g1000';

export const PAINTERS: Readonly<Record<PainterId, PainterSet>> = {
  analog: ANALOG_PAINTERS,
  g1000: G1000_PAINTERS,
  airbus: AIRBUS_PAINTERS,
  boeing: BOEING_PAINTERS,
};
