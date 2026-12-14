'use client';

import { useEffect, useRef, useState } from 'react';
import type { Engine } from '@/engine/Engine';

export interface UseTelemetryOptions<T> {
  /** Highest number of React updates per second. Default 10. */
  hz?: number;
  /** Two values that compare equal do not re-render. Default: Object.is. */
  equal?: (previous: T | null, next: T) => boolean;
}

/**
 * Reads high-frequency engine values (telemetry, frame stats) into React without putting them
 * through React state at frame rate (brief, Architecture 5). A requestAnimationFrame loop
 * samples `select(engine)` at most `hz` times a second and re-renders only when the selected
 * value changed. `select` may be a new function on every render; the latest one is used.
 *
 * @returns the latest selected value, or null until the engine exists.
 */
export function useTelemetry<T>(
  engine: Engine | null,
  select: (engine: Engine) => T,
  options: UseTelemetryOptions<T> = {},
): T | null {
  const [value, setValue] = useState<T | null>(null);
  const selectRef = useRef(select);
  const equalRef = useRef(options.equal ?? Object.is);
  const latestRef = useRef<T | null>(null);
  const hz = options.hz ?? 10;

  useEffect(() => {
    selectRef.current = select;
    equalRef.current = options.equal ?? Object.is;
  });

  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    const intervalMs = 1000 / Math.max(hz, 0.5);
    let handle = 0;
    let lastMs = Number.NEGATIVE_INFINITY;
    const tick = (nowMs: number) => {
      handle = requestAnimationFrame(tick);
      if (nowMs - lastMs < intervalMs || engine.disposed) {
        return;
      }
      lastMs = nowMs;
      const next = selectRef.current(engine);
      if (!equalRef.current(latestRef.current, next)) {
        latestRef.current = next;
        setValue(next);
      }
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [engine, hz]);

  return engine === null ? null : value;
}
