'use client';

import { useId, useRef, type KeyboardEvent } from 'react';
import styles from './ui.module.css';

export interface RadioListOption<T extends string> {
  value: T;
  label: string;
  /** What choosing it does, under the label. */
  description: string;
}

export interface RadioListProps<T extends string> {
  /** Visible label above the list; also the radio group's name. */
  label: string;
  options: readonly RadioListOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testId?: string;
}

/**
 * A vertical list of mutually exclusive choices with a line of explanation each (WAI-ARIA radio
 * group: arrow keys move and select). For choices that need more words than a Segmented row holds.
 */
export function RadioList<T extends string>({ label, options, value, onChange, testId }: RadioListProps<T>) {
  const labelId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = options.findIndex((option) => option.value === value);
    let next: number;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      next = (index + 1) % options.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      next = (index - 1 + options.length) % options.length;
    } else {
      return;
    }
    event.preventDefault();
    onChange(options[next].value);
    groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className={styles.field}>
      <span id={labelId} className={styles.fieldLabel}>
        {label}
      </span>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={labelId}
        className={styles.radioList}
        data-testid={testId}
        onKeyDown={onKeyDown}
      >
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className={styles.radioOption}
              data-value={option.value}
              onClick={() => onChange(option.value)}
            >
              <span className={styles.radioMark} aria-hidden="true" />
              <span className={styles.radioText}>
                <span className={styles.radioLabel}>{option.label}</span>
                <span className={styles.fieldHint}>{option.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
