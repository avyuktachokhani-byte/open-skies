'use client';

import { useId, type CSSProperties } from 'react';
import styles from './ui.module.css';

export interface SliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  /** Text shown next to the label and read out as the value (default: the number). */
  format?: (value: number) => string;
  hint?: string;
  disabled?: boolean;
  testId?: string;
}

/** A labelled range input with a 44 px hit area and its value shown beside the label. */
export function Slider({ label, value, min = 0, max = 1, step = 0.01, onChange, format, hint, disabled, testId }: SliderProps) {
  const id = useId();
  const text = format ? format(value) : String(value);
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <label htmlFor={id} className={styles.fieldLabel}>
          {label}
        </label>
        <output htmlFor={id} className={styles.fieldValue}>
          {text}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className={styles.slider}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={text}
        disabled={disabled}
        data-testid={testId}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint !== undefined ? <span className={styles.fieldHint}>{hint}</span> : null}
    </div>
  );
}
