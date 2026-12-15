/**
 * When the on-screen flight controls are on screen. Pure: unit-tested in tests/unit/input.
 *
 * The player's choice (Settings, Controls, "On-screen flight controls"):
 *   auto    shown when the device's main pointer is a finger (phones, tablets); a computer's
 *           mouse or trackpad means a keyboard is at hand
 *   always  shown everywhere (touch-screen laptops, or to fly with the mouse)
 *   never   hidden everywhere (a tablet with a keyboard or a gamepad)
 * Even when wanted they step aside while something else needs the screen or the fingers: the
 * main menu before the first flight, any menu or dialog, the full-screen world map, the teleport
 * dialog, and while a text field has focus (the phone's keyboard is up, e.g. for chat).
 */
import type { TouchControlsChoice } from '@/state/settingsStore';

/** The media query that tells a finger-driven device: its primary pointer is coarse. */
export const COARSE_POINTER_QUERY = '(pointer: coarse)';

/** Whether the player wants the controls on this device, before anything else is considered. */
export function touchControlsWanted(choice: TouchControlsChoice, coarsePointer: boolean): boolean {
  return choice === 'always' || (choice === 'auto' && coarsePointer);
}

export interface TouchScreenState {
  choice: TouchControlsChoice;
  coarsePointer: boolean;
  /** A flight has started (the main menu was left at least once). */
  started: boolean;
  /** A menu or dialog is open (uiStore overlays). */
  overlayOpen: boolean;
  mapOpen: boolean;
  teleportOpen: boolean;
  /** A text field has focus. */
  typing: boolean;
}

export function touchControlsShown(state: TouchScreenState): boolean {
  return (
    touchControlsWanted(state.choice, state.coarsePointer) &&
    state.started &&
    !state.overlayOpen &&
    !state.mapOpen &&
    !state.teleportOpen &&
    !state.typing
  );
}
