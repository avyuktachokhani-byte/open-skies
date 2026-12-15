/**
 * Which menu / dialog is open, and the main menu's choices so far. React-only state (the
 * Engine never reads it); src/components/menu/OverlayController.tsx turns it into engine
 * commands: while any overlay is open the simulation is paused and the keyboard does not fly.
 *
 * Overlays form a stack: Settings opened from the pause menu returns to the pause menu when it
 * closes, Settings opened from the main menu returns to the main menu, and so on. Only the top
 * one is shown and interactive.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { AircraftId, HandlingMode } from '@/sim/types';

export type MenuStep = 'aircraft' | 'location' | 'session';
export const MENU_STEPS: readonly MenuStep[] = ['aircraft', 'location', 'session'];

export type SettingsTab = 'graphics' | 'units' | 'controls' | 'audio';
export const SETTINGS_TABS: readonly SettingsTab[] = ['graphics', 'units', 'controls', 'audio'];

export type Overlay =
  | { kind: 'main-menu' }
  | { kind: 'pause' }
  | { kind: 'settings'; tab: SettingsTab }
  | { kind: 'controls-help' }
  /** About & credits (src/components/credits). */
  | { kind: 'credits' };

export type OverlayKind = Overlay['kind'];

/**
 * A place to fly to: one of the 50 landmarks (src/data/landmarks.ts), or anything else with
 * coordinates (search results, a friend's position...).
 */
export interface FlightPlace {
  kind: 'landmark' | 'place';
  /** Stable id: the landmark id, or the provider's id for a place. */
  id: string;
  /** What the menu and the HUD's arrival card call it. */
  name: string;
  /** Second line for lists ("Paris, France"). */
  detail?: string;
  latDeg: number;
  lonDeg: number;
  /** Heading chosen for this place (src/lib/approach.ts), degrees true. */
  suggestedHeadingDeg?: number;
  /** Start distance chosen for this place (a landmark's suggested view; src/lib/approach.ts), metres. */
  suggestedDistanceM?: number;
  /** Start height above the ground chosen for this place (a landmark's suggested view), metres. */
  suggestedAglM?: number;
}

/** Where to fly: a place, or "where I am" (keep the present position; only once flying). */
export type FlightTarget = FlightPlace | { kind: 'here' };

export const HERE: FlightTarget = { kind: 'here' };

/** What the player has chosen in the main menu so far. */
export interface MenuDraft {
  step: MenuStep;
  aircraftId: AircraftId;
  handlingMode: HandlingMode;
  /** null until a place is chosen. */
  target: FlightTarget | null;
  /** Id of the chosen way to fly on the last step ('solo', or a mode from menu/slots.ts). */
  session: string;
}

export interface UiState {
  /** Open overlays, bottom to top. Empty while flying. */
  overlays: Overlay[];
  /** True once a flight has been started (Fly pressed, or the main menu skipped with ?e2e=1). */
  started: boolean;
  menu: MenuDraft;
  /** Set while the aircraft is being placed at a chosen place (the HUD's loading card names it). */
  destination: string | null;
  /**
   * The start distance and height of that placement (the loading card quotes them); null: the
   * default 3 km and 600 m.
   */
  destinationApproach: { distanceM: number; aglM: number } | null;
  /**
   * What happens to the pause state when the last overlay closes: true = the simulation runs
   * (Resume, Fly); false = it goes back to how it was before the overlay opened.
   */
  resumeOnClose: boolean;
}

export const INITIAL_MENU_DRAFT: MenuDraft = {
  step: 'aircraft',
  aircraftId: 'c172s',
  handlingMode: 'assisted',
  target: null,
  session: 'solo',
};

export const INITIAL_UI_STATE: UiState = {
  overlays: [],
  started: false,
  menu: INITIAL_MENU_DRAFT,
  destination: null,
  destinationApproach: null,
  resumeOnClose: false,
};

export const uiStore = createStore<UiState>()(() => INITIAL_UI_STATE);

/** React hook: `const top = useUiStore(topOverlay)`. */
export function useUiStore<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}

/** The overlay that is shown, or null while flying. */
export function topOverlay(state: UiState): Overlay | null {
  return state.overlays.at(-1) ?? null;
}

/** True when any overlay is open. */
export function anyOverlayOpen(state: UiState): boolean {
  return state.overlays.length > 0;
}

/** Opens an overlay on top of the open ones (an overlay of the same kind on top is replaced). */
export function openOverlay(overlay: Overlay): void {
  uiStore.setState((state) => {
    const below = topOverlay(state)?.kind === overlay.kind ? state.overlays.slice(0, -1) : state.overlays;
    return { overlays: [...below, overlay], resumeOnClose: false };
  });
}

/**
 * Closes the top overlay. The main menu cannot be closed before the first flight (there is
 * nothing to go back to). @returns false when nothing was closed.
 */
export function closeOverlay(): boolean {
  const state = uiStore.getState();
  const top = topOverlay(state);
  if (top === null || (top.kind === 'main-menu' && !state.started && state.overlays.length === 1)) {
    return false;
  }
  uiStore.setState({ overlays: state.overlays.slice(0, -1) });
  return true;
}

/** Closes every overlay. `resume`: let the simulation run afterwards even if it was paused before. */
export function closeAllOverlays(resume: boolean): void {
  uiStore.setState({ overlays: [], resumeOnClose: resume });
}

/**
 * Opens the main menu at a step, starting from the current aircraft and handling mode.
 * `keepPosition` (only once flying): "Where I am" is preselected, for changing the aircraft
 * without moving; otherwise the place chosen last time stays selected.
 */
export function openMainMenu(
  step: MenuStep,
  current: { aircraftId: AircraftId; handlingMode: HandlingMode },
  options: { keepPosition?: boolean } = {},
): void {
  uiStore.setState((state) => ({
    menu: {
      ...state.menu,
      step,
      aircraftId: current.aircraftId,
      handlingMode: current.handlingMode,
      target: state.started && options.keepPosition === true ? HERE : state.menu.target,
    },
  }));
  openOverlay({ kind: 'main-menu' });
}

/** Changes some of the main menu's choices. */
export function updateMenuDraft(patch: Partial<MenuDraft>): void {
  uiStore.setState((state) => ({ menu: { ...state.menu, ...patch } }));
}

