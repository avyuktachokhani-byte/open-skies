'use client';

import { useId, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import styles from './ui.module.css';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Small second line inside the segment. */
  detail?: string;
}

export interface SegmentedProps<T extends string> {
  /** Visible label above the control; also the radio group's name. */
  label: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  hint?: string;
  /**
   * Lay the choices out in rows of this many (default: all in one row). For labels too long to
   * share one row in a narrow panel.
   */
  columns?: number;
  testId?: string;
}

/** A row of mutually exclusive choices (WAI-ARIA radio group: arrow keys move and select). */
export function Segmented<T extends string>({ label, options, value, onChange, hint, columns, testId }: SegmentedProps<T>) {
  const labelId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = options.findIndex((option) => option.value === value);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % options.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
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
        className={columns === undefined ? styles.segmented : `${styles.segmented} ${styles.segmentedRows}`}
        style={columns === undefined ? undefined : ({ '--segment-columns': columns } as CSSProperties)}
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
              className={styles.segment}
              data-value={option.value}
              onClick={() => onChange(option.value)}
            >
              {option.label}
              {option.detail !== undefined ? <span className={styles.segmentDetail}>{option.detail}</span> : null}
            </button>
          );
        })}
      </div>
      {hint !== undefined ? <span className={styles.fieldHint}>{hint}</span> : null}
    </div>
  );
}
