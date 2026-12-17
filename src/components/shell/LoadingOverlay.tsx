'use client';

import { useWorldStore } from '@/state/worldStore';
import type { BootStage } from '@/state/worldStore';
import styles from './shell.module.css';

const STAGE_TEXT: Record<BootStage, string> = {
  idle: 'Starting',
  engine: 'Loading the flight engine',
  viewer: 'Starting the 3D renderer',
  scenery: 'Connecting to scenery',
  tiles: 'Loading the world',
  ready: 'Ready',
};

/** Covers the canvas until the first view of the world has loaded, with real progress. */
export function LoadingOverlay() {
  const stage = useWorldStore((state) => state.stage);
  const progress = useWorldStore((state) => state.progress);
  const ready = stage === 'ready';
  const percent = Math.round(progress * 100);

  return (
    <div
      className={styles.loading}
      data-testid="loading-overlay"
      data-ready={ready}
      aria-hidden={ready}
      inert={ready}
    >
      <div className={styles.loadingInner}>
        <p className={styles.wordmark}>Open Skies</p>
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label="Loading progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div className={styles.progressFill} style={{ transform: `scaleX(${progress})` }} />
        </div>
        <p className={styles.loadingStage} role="status">
          {STAGE_TEXT[stage]}
          <span className={styles.loadingPercent}>{percent}%</span>
        </p>
        {stage === 'idle' ? (
          // Server-rendered and revealed by CSS alone after a minute: if the page's scripts never
          // arrive (a dropped download), nothing else on the page can run to say so. Once the
          // scripts run, the stage leaves 'idle' within a frame and this is removed.
          <p className={styles.loadingSlow} data-testid="loading-slow">
            Still starting. If nothing changes, check your connection and{' '}
            <a className={styles.loadingReload} href="">
              reload the page
            </a>
            .
          </p>
        ) : null}
        <noscript>
          <p className={styles.loadingNoScript}>Open Skies needs JavaScript. Turn it on in your browser and reload the page.</p>
        </noscript>
      </div>
    </div>
  );
}
