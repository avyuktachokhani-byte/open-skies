/**
 * Keeps the engine in step with the open overlays (src/state/uiStore.ts): while any menu or
 * dialog is open the simulation is paused and the keyboard does not fly the aircraft. When the
 * last one closes the keyboard comes back and the pause state is restored, unless the overlay
 * was closed with "Resume" / "Fly" (`resumeOnClose`), which always lets the simulation run.
 */
import type { AircraftId, HandlingMode } from '@/sim/types';
import { INITIAL_UI_STATE, openMainMenu, uiStore } from '@/state/uiStore';

/** The engine methods this needs (an interface, so the unit tests can pass a fake). */
export interface PausableEngine {
  readonly paused: boolean;
  setPaused(paused: boolean): void;
  setKeyboardEnabled(enabled: boolean): void;
}

/**
 * @returns the function that stops following the overlays. If an overlay is holding the engine
 * at that moment (paused, keyboard off), it is handed back as it was before the overlay opened,
 * so that stopping and connecting again (React's development double mount) leaves no stray pause.
 */
export function connectOverlaysToEngine(engine: PausableEngine): () => void {
  let pausedBefore = engine.paused;
  let holding = false;
  const apply = (open: boolean, wasOpen: boolean, resume: boolean) => {
    if (open && !wasOpen) {
      pausedBefore = engine.paused;
      engine.setPaused(true);
      engine.setKeyboardEnabled(false);
      holding = true;
    } else if (!open && wasOpen) {
      holding = false;
      engine.setKeyboardEnabled(true);
      engine.setPaused(resume ? false : pausedBefore);
    }
  };
  const initiallyOpen = uiStore.getState().overlays.length > 0;
  apply(initiallyOpen, false, false);
  const unsubscribe = uiStore.subscribe((state, previous) => {
    apply(state.overlays.length > 0, previous.overlays.length > 0, state.resumeOnClose);
  });
  return () => {
    unsubscribe();
    if (holding) {
      holding = false;
      engine.setKeyboardEnabled(true);
      engine.setPaused(pausedBefore);
    }
  };
}

/** The engines whose menus have been set up (the UI state belongs to one engine at a time). */
const uiSetUpFor = new WeakSet<object>();

/**
 * GameUi's start: the first time for an engine, the menus start afresh (the main menu over the
 * held aircraft, or straight into flight for e2e runs: opensOnMainMenu); after that, mounting
 * again for the same engine (React's development double mount, fast refresh) keeps the menus as
 * they are, so nothing a component set in between (a share link's join step) is lost. Either way
 * the engine follows the overlays until the returned function is called, which hands it back.
 */
export function mountGameUi(
  engine: PausableEngine,
  search: string,
  current: () => { aircraftId: AircraftId; handlingMode: HandlingMode },
): () => void {
  if (!uiSetUpFor.has(engine)) {
    uiSetUpFor.add(engine);
    uiStore.setState(INITIAL_UI_STATE);
    if (opensOnMainMenu(search)) {
      openMainMenu('aircraft', current());
    } else {
      uiStore.setState({ started: true });
    }
  }
  return connectOverlaysToEngine(engine);
}

/**
 * Whether the app opens on the main menu: always, except in end-to-end test runs (`?e2e=1`),
 * which fly at once unless the URL also asks for the menu (`menu=1`).
 */
export function opensOnMainMenu(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('e2e') !== '1' || params.get('menu') === '1';
}
