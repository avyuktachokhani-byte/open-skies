'use client';

import styles from './shell.module.css';

interface Props {
  /** What went wrong, in plain language. */
  message: string;
  onRetry: () => void;
}

/** Full-screen error with a retry button. Used for boot failures, renderer failures and UI crashes. */
export function FatalError({ message, onRetry }: Props) {
  return (
    <div className={styles.screen} role="alert" data-testid="fatal-error">
      <div className={styles.card}>
        <svg className={styles.cardIcon} viewBox="0 0 24 24" aria-hidden="true" data-tone="danger">
          <path d="M12 3 2 20h20L12 3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 10v5M12 17.5v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <h1 className={styles.cardTitle}>Open Skies stopped</h1>
        <p className={styles.cardText}>{message}</p>
        <p className={styles.cardText}>
          Trying again restarts the 3D world. If it keeps happening, reload the page or close other tabs that use
          3D graphics.
        </p>
        <button type="button" className={styles.primaryButton} onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}
