'use client';

import { useState } from 'react';
import { sceneryBanner, type WorldMode } from '@/engine/world/modes';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import { useWorldStore } from '@/state/worldStore';
import styles from './shell.module.css';

const CHIP_LABEL: Record<WorldMode, string> = {
  google: 'Scenery: photorealistic',
  ion: 'Scenery: basic terrain',
  offline: 'Scenery: offline globe',
};

/**
 * Explains, in plain language, why photorealistic scenery is not showing (missing keys or a
 * failover). Dismissing it collapses it to a small chip that brings it back, so the
 * information is always one tap away. A new failover re-opens it.
 */
export function SceneryBanner() {
  const mode = useWorldStore((state) => state.mode);
  const notice = useWorldStore((state) => state.notice);
  const keys = useWorldStore((state) => state.keys);
  const hydrated = useSettingsStore((state) => state.hydrated);
  const dismissedForGood = useSettingsStore((state) => state.sceneryBannerDismissed);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);

  if (mode === null || !hydrated) {
    return null;
  }
  const banner = sceneryBanner(mode, keys, notice);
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
        {CHIP_LABEL[mode]}
      </button>
    );
  }

  return (
    <section className={styles.banner} role="status" aria-label="Scenery notice" data-testid="scenery-banner">
      <WarningGlyph />
      <div className={styles.bannerBody}>
        <h2 className={styles.bannerTitle}>{banner.title}</h2>
        <p className={styles.bannerText}>{banner.body}</p>
        {banner.missingKeys.length > 0 ? (
          <p className={styles.bannerKeys}>
            Not set:{' '}
            {banner.missingKeys.map((name) => (
              <code key={name}>{name}</code>
            ))}
          </p>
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
