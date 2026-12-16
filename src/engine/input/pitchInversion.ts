/**
 * Settings > Controls > Invert pitch, for every pitch input the engine has: the pitch keys
 * (keyboard.ts), the game controllers' sticks (gamepad.ts) and the on-screen stick (touch.ts).
 * Trim is never flipped. The Engine applies it at start and in `applySettings`, so one setting
 * reaches all three devices through the engine's settings path.
 */

/** An input device whose pitch the setting flips. */
export interface PitchInvertible {
  setInvertPitch(invert: boolean): void;
}

export function applyInvertPitch(devices: readonly PitchInvertible[], invert: boolean): void {
  for (const device of devices) device.setInvertPitch(invert);
}
