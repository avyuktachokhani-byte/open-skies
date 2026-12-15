'use client';

import { useSyncExternalStore } from 'react';

/**
 * A device is "touch only" when none of its pointers is fine and none can hover: a phone or a
 * tablet without a mouse or trackpad. Its player has no keyboard to speak of, so key hints
 * ("M", "P to resume", "Esc resumes") are noise there. A touch-screen laptop, or a tablet with a
 * trackpad, still gets them.
 */
const FINE_POINTER_QUERY = '(any-pointer: fine)';
const HOVER_QUERY = '(any-hover: hover)';

/** Pure: whether key hints are shown, from the two media queries. */
export function keyboardHintsWanted(anyFinePointer: boolean, anyHover: boolean): boolean {
  return anyFinePointer || anyHover;
}

function subscribe(onChange: () => void): () => void {
  const queries = [window.matchMedia(FINE_POINTER_QUERY), window.matchMedia(HOVER_QUERY)];
  for (const query of queries) {
    query.addEventListener('change', onChange);
  }
  return () => {
    for (const query of queries) {
      query.removeEventListener('change', onChange);
    }
  };
}

function read(): boolean {
  return keyboardHintsWanted(window.matchMedia(FINE_POINTER_QUERY).matches, window.matchMedia(HOVER_QUERY).matches);
}

function readOnServer(): boolean {
  return true;
}

/** True unless the device is touch only: show keyboard shortcuts and key hints in the UI. */
export function useKeyboardHints(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer);
}
