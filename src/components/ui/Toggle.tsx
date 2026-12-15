'use client';

import styles from './ui.module.css';

export interface ToggleProps {
  label: string;
  /** Second line under the label. */
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
}

/** An on / off switch (role="switch"); the whole row is the touch target. */
export function Toggle({ label, description, checked, onChange, disabled, testId }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={styles.toggle}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.toggleText}>
        <span className={styles.fieldLabel}>{label}</span>
        {description !== undefined ? <span className={styles.fieldHint}>{description}</span> : null}
      </span>
      <span className={styles.toggleTrack} aria-hidden="true">
        <span className={styles.toggleThumb} />
      </span>
    </button>
  );
}
