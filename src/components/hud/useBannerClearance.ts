'use client';

import { useEffect } from 'react';

/** The shell's scenery notice (src/components/shell/SceneryBanner.tsx): the full banner or its chip. */
const BANNER_SELECTOR = '[data-testid="scenery-banner"], [data-testid="scenery-chip"]';
const ROOT_SELECTOR = '[data-testid="game-root"]';

/**
 * Publishes where the scenery notice ends as the CSS variable `--banner-bottom` (pixels from the
 * top of the game, 0px while there is none) on the game root, the same way the shell publishes
 * `--credits-height`. The notice sits at the top centre above the HUD and can be one line or
 * several (it wraps on phones, and grows a "Try again" button); the HUD's top readouts and the
 * toolbar use the variable to stay below it instead of being covered.
 */
export function useBannerClearance(): void {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(ROOT_SELECTOR);
    if (root === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    let observed: HTMLElement | null = null;
    const publish = () => {
      const bottom = observed === null ? 0 : Math.ceil(observed.getBoundingClientRect().bottom - root.getBoundingClientRect().top);
      root.style.setProperty('--banner-bottom', `${Math.max(bottom, 0)}px`);
    };
    const resize = new ResizeObserver(publish);
    const track = () => {
      const banner = root.querySelector<HTMLElement>(BANNER_SELECTOR);
      if (banner !== observed) {
        if (observed !== null) {
          resize.unobserve(observed);
        }
        observed = banner;
        if (banner !== null) {
          resize.observe(banner);
        }
      }
      publish();
    };
    // The banner and the chip replace each other as direct children of the root.
    const mutations = new MutationObserver(track);
    mutations.observe(root, { childList: true });
    window.addEventListener('resize', publish);
    track();
    return () => {
      mutations.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', publish);
      root.style.removeProperty('--banner-bottom');
    };
  }, []);
}
