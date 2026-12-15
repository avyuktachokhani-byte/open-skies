/** The two handling modes as the menu and the settings screen explain them. */
import type { HandlingMode } from '@/sim/types';

export interface HandlingOption {
  value: HandlingMode;
  label: string;
  /** Second line inside the choice. */
  detail: string;
  /** One sentence on what the mode does. */
  explanation: string;
}

export const HANDLING_OPTIONS: readonly HandlingOption[] = [
  {
    value: 'assisted',
    label: 'Assisted',
    detail: 'Recommended',
    explanation:
      'The stick sets pitch and bank rates and the aircraft holds its attitude when you let go, trims itself and keeps out of the stall.',
  },
  {
    value: 'realistic',
    label: 'Realistic',
    detail: 'For pilots',
    explanation:
      'The controls move the control surfaces directly: you trim, coordinate the turns and avoid the stall yourself.',
  },
];

export function handlingOption(mode: HandlingMode): HandlingOption {
  return HANDLING_OPTIONS.find((option) => option.value === mode) ?? HANDLING_OPTIONS[0];
}
