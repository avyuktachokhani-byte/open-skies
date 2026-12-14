'use client';

import { useState } from 'react';
import { sceneryBanner } from '@/engine/world/modes';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import { useWorldStore } from '@/state/worldStore';
import { useEngine } from './EngineContext';
import styles from './shell.module.css';

/**
 * Says, in plain language, when real scenery is not showing (the servers it comes from could not
 * be reached) and offers to try again. Dismissing it collapses it to a small chip that brings it
 * back, so the information is always one tap away. A new failure re-opens it.
 */
export function SceneryBanner() {
  const engine = useEngine();
  const mode = useWorldStore((state) => state.mode);
  const notice = useWorldStore((state) => state.notice);
  const hydrated = useSettingsStore((state) => state.hydrated);
  const dismissedForGood = useSettingsStore((state) => state.sceneryBannerDismissed);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  if (mode === null || !hydrated) {
    return null;
  }
  const banner = sceneryBanner(mode, notice);
  if (banner === null) {
    return null;
  }

  const expanded = notice !== null ? dismissedNotice !== notice.message : !dismissedForGood;

  if (!expanded) {
    return (
      <button
        type="button"
        className={styles.bannerChip}
        data-testid="scenery-chip"
        aria-expanded={false}
        onClick={() => {
          setDismissedNotice(null);
          updateSettings({ sceneryBannerDismissed: false });
        }}
      >
        <WarningGlyph />
        {banner.chip}
      </button>
    );
  }

  const retry = () => {
    if (engine === null || retrying) {
      return;
    }
    setRetrying(true);
    engine.world
      .retryScenery()
      .catch((error: unknown) => {
        console.warn('Trying real scenery again failed.', error);
      })
      .finally(() => setRetrying(false));
  };

  return (
    <section className={styles.banner} role="status" aria-label="Scenery notice" data-testid="scenery-banner">
      <WarningGlyph />
      <div className={styles.bannerBody}>
        <h2 className={styles.bannerTitle}>{banner.title}</h2>
        <p className={styles.bannerText}>{banner.body}</p>
        {banner.canRetry && engine !== null ? (
          <button
            type="button"
            className={styles.bannerRetry}
            data-testid="scenery-retry"
            disabled={retrying}
            onClick={retry}
          >
            {retrying ? 'Trying again…' : 'Try again'}
          </button>
        ) : null}
      </div>
      <button
        type="button"
        className={styles.bannerDismiss}
        aria-label="Hide scenery notice"
        onClick={() => {
          if (notice !== null) {
            setDismissedNotice(notice.message);
          }
          updateSettings({ sceneryBannerDismissed: true });
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </section>
  );
}

function WarningGlyph() {
  return (
    <svg className={styles.bannerIcon} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 2 20h20L12 3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M12 10v5M12 17.5v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
