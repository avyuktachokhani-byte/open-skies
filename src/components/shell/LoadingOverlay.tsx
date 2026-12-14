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
      </div>
    </div>
  );
}
