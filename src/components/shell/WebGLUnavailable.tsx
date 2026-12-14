'use client';

import styles from './shell.module.css';

interface Props {
  onRetry: () => void;
}

/** Full-screen explanation shown instead of the game when the browser cannot create a WebGL context. */
export function WebGLUnavailable({ onRetry }: Props) {
  return (
    <div className={styles.screen} role="alert" data-testid="webgl-unavailable">
      <div className={styles.card}>
        <svg className={styles.cardIcon} viewBox="0 0 24 24" aria-hidden="true" data-tone="warn">
          <rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8 21h8M12 17v4M4 4l16 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <h1 className={styles.cardTitle}>3D graphics are not available</h1>
        <p className={styles.cardText}>
          Open Skies draws the world with WebGL, and this browser could not start it. Nothing is wrong with your
          flight; the browser or device is blocking 3D graphics.
        </p>
        <ul className={styles.cardList}>
          <li>Update your browser to its latest version (Chrome, Edge, Firefox or Safari).</li>
          <li>
            Turn on hardware acceleration in the browser settings (in Chrome and Edge: Settings, System, &ldquo;Use
            graphics acceleration when available&rdquo;), then restart the browser.
          </li>
          <li>Update your graphics driver, or switch off any setting or extension that disables WebGL.</li>
          <li>If none of that helps, try another browser or another device.</li>
        </ul>
        <button type="button" className={styles.primaryButton} onClick={onRetry}>
          Check again
        </button>
      </div>
    </div>
  );
}
