'use client';

import { useCallback, useEffect, useRef, type KeyboardEvent, type RefObject, type SyntheticEvent } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Focusable, visible elements inside `root`, in tab order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !element.closest('[inert]') && element.getClientRects().length > 0,
  );
}

export interface ModalOptions {
  /** Escape (when nothing inside handled it first). Omit for a modal that cannot be dismissed. */
  onEscape?: () => void;
  /** What gets focus when the modal opens; default: the first focusable element, else the container. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** false while the modal is covered by another one: it neither traps focus nor answers keys. */
  active?: boolean;
}

export interface ModalHandlers {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onKeyUp: (event: KeyboardEvent<HTMLElement>) => void;
  /** Spread on the backdrop: pointer input stops here and never reaches the flight controls. */
  onPointerDown: (event: SyntheticEvent) => void;
  onWheel: (event: SyntheticEvent) => void;
}

/**
 * Modal behaviour for a container element (dialogs, the main menu):
 *  - focus moves in when it opens and back to where it was when it closes;
 *  - Tab and Shift+Tab cycle inside, and focus that escapes (a click outside) is brought back;
 *  - Escape calls `onEscape`;
 *  - key events never travel past the container, so window listeners (the flight keyboard,
 *    the "Escape opens the pause menu" shortcut) do not see typing inside it.
 * Spread the returned handlers on the container.
 */
export function useModal(containerRef: RefObject<HTMLElement | null>, options: ModalOptions = {}): ModalHandlers {
  const { active = true } = options;
  const onEscapeRef = useRef(options.onEscape);
  const initialFocusRef = useRef(options.initialFocus);
  useEffect(() => {
    onEscapeRef.current = options.onEscape;
    initialFocusRef.current = options.initialFocus;
  });

  // Focus in on open, back out on close.
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const container = containerRef.current;
    if (container === null) {
      return undefined;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!container.contains(document.activeElement)) {
      const preferred = initialFocusRef.current?.current ?? focusableIn(container)[0] ?? container;
      preferred.focus({ preventScroll: true });
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Node && !container.contains(target)) {
        (focusableIn(container)[0] ?? container).focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      // Give focus back unless it has already moved somewhere meaningful (another modal).
      const now = document.activeElement;
      const lost = now === null || now === document.body || container.contains(now);
      if (lost && previous !== null && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      event.stopPropagation();
      const container = containerRef.current;
      if (!active || container === null) {
        return;
      }
      if (event.key === 'Escape') {
        if (!event.isDefaultPrevented() && onEscapeRef.current !== undefined) {
          event.preventDefault();
          onEscapeRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const focusable = focusableIn(container);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || current === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [active, containerRef],
  );

  const onKeyUp = useCallback((event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation();
  }, []);

  const stop = useCallback((event: SyntheticEvent) => {
    event.stopPropagation();
  }, []);

  return { onKeyDown, onKeyUp, onPointerDown: stop, onWheel: stop };
}
