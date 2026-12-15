/**
 * Keeps the engine in step with the open overlays (src/state/uiStore.ts): while any menu or
 * dialog is open the simulation is paused and the keyboard does not fly the aircraft. When the
 * last one closes the keyboard comes back and the pause state is restored, unless the overlay
 * was closed with "Resume" / "Fly" (`resumeOnClose`), which always lets the simulation run.
 */
import { uiStore } from '@/state/uiStore';

/** The engine methods this needs (an interface, so the unit tests can pass a fake). */
export interface PausableEngine {
  readonly paused: boolean;
  setPaused(paused: boolean): void;
  setKeyboardEnabled(enabled: boolean): void;
}

/** @returns the function that stops following the overlays. */
export function connectOverlaysToEngine(engine: PausableEngine): () => void {
  let pausedBefore = engine.paused;
  const apply = (open: boolean, wasOpen: boolean, resume: boolean) => {
    if (open && !wasOpen) {
      pausedBefore = engine.paused;
      engine.setPaused(true);
      engine.setKeyboardEnabled(false);
    } else if (!open && wasOpen) {
      engine.setKeyboardEnabled(true);
      engine.setPaused(resume ? false : pausedBefore);
    }
  };
  const initiallyOpen = uiStore.getState().overlays.length > 0;
  apply(initiallyOpen, false, false);
  return uiStore.subscribe((state, previous) => {
    apply(state.overlays.length > 0, previous.overlays.length > 0, state.resumeOnClose);
  });
}

/**
 * Whether the app opens on the main menu: always, except in end-to-end test runs (`?e2e=1`),
 * which fly at once unless the URL also asks for the menu (`menu=1`).
 */
export function opensOnMainMenu(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('e2e') !== '1' || params.get('menu') === '1';
}
