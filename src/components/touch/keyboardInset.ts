'use client';

import { useEffect } from 'react';
import { isTypingTarget } from '@/engine/input/keyboard';

/**
 * The phone's on-screen keyboard. Browsers draw it over the page without making the page
 * shorter (iOS Safari always; Chrome on Android unless the page opts in), so a chat box near the
 * bottom of the screen ends up under it. What does shrink is the visual viewport
 * (`window.visualViewport`): the part of the page still visible.
 *
 * `useKeyboardInset` publishes how far the keyboard reaches up from the bottom of the game as the
 * CSS variable `--keyboard-inset` on the game root (0px while it is down), the same way the shell
 * publishes `--credits-height`; panels with text fields (the multiplayer chat) end above it.
 */

/** Smaller gaps are the browser's own toolbars sliding in and out, not a keyboard. */
export const MIN_KEYBOARD_PX = 80;

/**
 * Pixels of the game hidden under the keyboard: from the bottom of the visible area (the visual
 * viewport's top plus its height, in page pixels) down to the bottom of the game.
 */
export function keyboardInset(gameBottom: number, visibleTop: number, visibleHeight: number): number {
  if (![gameBottom, visibleTop, visibleHeight].every(Number.isFinite)) {
    return 0;
  }
  const hidden = Math.round(gameBottom - (visibleTop + visibleHeight));
  return hidden >= MIN_KEYBOARD_PX ? hidden : 0;
}

const ROOT_SELECTOR = '[data-testid="game-root"]';

export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.querySelector<HTMLElement>(ROOT_SELECTOR);
    if (viewport === null || root === null) {
      return undefined;
    }
    let last = -1;
    let frame = 0;
    const publish = () => {
      const inset = keyboardInset(root.getBoundingClientRect().bottom, viewport.offsetTop, viewport.height);
      if (inset === last) {
        return;
      }
      last = inset;
      root.style.setProperty('--keyboard-inset', `${inset}px`);
      // The keyboard opens after the field took focus, and the panel then shrinks above it:
      // bring the field back into view inside the panel once the new layout is in.
      const focused = document.activeElement;
      if (inset > 0 && focused instanceof HTMLElement && isTypingTarget(focused) && root.contains(focused)) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => focused.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      }
    };
    viewport.addEventListener('resize', publish);
    viewport.addEventListener('scroll', publish);
    publish();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', publish);
      viewport.removeEventListener('scroll', publish);
      root.style.removeProperty('--keyboard-inset');
    };
  }, []);
}
