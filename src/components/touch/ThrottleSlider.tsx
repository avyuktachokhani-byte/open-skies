'use client';

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Engine } from '@/engine/Engine';
import { gateThrottle, throttleAtY, throttleGate, throttleHandleText, throttleValueText } from './throttleMath';
import styles from './touch.module.css';

/** Keyboard steps: arrows 5 %, Page Up / Down 25 %. */
const SMALL_STEP = 0.05;
const LARGE_STEP = 0.25;

interface Drag {
  pointerId: number;
  /**
   * Pixels added to the finger's position: non-zero when the finger took hold of the handle
   * itself (kept in pixels, so a finger past the end of the track still reaches 0 or 1).
   */
  offsetPx: number;
  /** Side of the MIL detent the stroke started on: it cannot cross it (see throttleGate). */
  gate: -1 | 0 | 1;
}

/**
 * The throttle lever as a vertical slider: up = more power. Touching the handle drags it from
 * where it is; touching elsewhere on the track moves the lever there. It shows the lever's
 * real position, so keys and gamepads moving the throttle move it too. Keyboard: arrows,
 * Page Up / Down, Home (idle), End (full).
 *
 * Afterburning types (`detent` set): the track shows the MIL detent and the afterburner zone above
 * it. A drag, a tap or a key press that starts below MIL stops at MIL, and one that starts in the
 * afterburner stops at MIL on the way down; the next one, starting at MIL, goes through.
 */
export function ThrottleSlider({ engine, throttle, detent }: { engine: Engine; throttle: number; detent: number | null }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The value under the finger while dragging (the sampled engine value lags a little). */
  const [dragValue, setDragValue] = useState<number | null>(null);

  const shown = dragValue ?? throttle;
  const percent = Math.round(shown * 100);
  const handle = throttleHandleText(shown, detent);

  const valueAt = (clientY: number): number => {
    const track = trackRef.current;
    if (track === null) {
      return shown;
    }
    const rect = track.getBoundingClientRect();
    const inset = (handleRef.current?.offsetHeight ?? 0) / 2;
    return throttleAtY(clientY, rect.top, rect.height, inset);
  };

  /** Where on the screen the handle's centre is for a lever position (the inverse of valueAt). */
  const yOf = (value: number): number => {
    const track = trackRef.current;
    if (track === null) {
      return 0;
    }
    const rect = track.getBoundingClientRect();
    const inset = (handleRef.current?.offsetHeight ?? 0) / 2;
    return rect.top + inset + (1 - value) * (rect.height - 2 * inset);
  };

  const set = (value: number, gate: -1 | 0 | 1) => {
    const clamped = gateThrottle(value, detent, gate);
    engine.controls.setThrottle(clamped);
    setDragValue(clamped);
    return clamped;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== null || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const touched = valueAt(event.clientY);
    const track = trackRef.current;
    const handleHalf = (handleRef.current?.offsetHeight ?? 0) / 2;
    const travel = track === null ? 1 : Math.max(1, track.clientHeight - 2 * handleHalf);
    const current = engine.controls.throttle;
    // On the handle (or within a few pixels of it): grab it where it is, no jump.
    const onHandle = Math.abs(touched - current) * travel <= handleHalf + 6;
    const offsetPx = onHandle ? yOf(current) - event.clientY : 0;
    const gate = throttleGate(current, detent);
    drag.current = { pointerId: event.pointerId, offsetPx, gate };
    set(onHandle ? current : touched, gate);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) {
      return;
    }
    set(valueAt(event.clientY + current.offsetPx), current.gate);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null || drag.current.pointerId !== event.pointerId) {
      return;
    }
    drag.current = null;
    setDragValue(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = engine.controls.throttle;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = current + SMALL_STEP;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = current - SMALL_STEP;
        break;
      case 'PageUp':
        next = current + LARGE_STEP;
        break;
      case 'PageDown':
        next = current - LARGE_STEP;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 1;
        break;
    }
    if (next === null) {
      return;
    }
    // The flight keys listen on the window: Page Up / Down are throttle keys there too.
    event.preventDefault();
    event.stopPropagation();
    engine.controls.setThrottle(gateThrottle(next, detent, throttleGate(current, detent)));
    setDragValue(null);
  };

  return (
    <div className={styles.throttle}>
      <div
        ref={trackRef}
        className={styles.throttleTrack}
        role="slider"
        tabIndex={0}
        aria-label="Throttle"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={throttleValueText(shown, detent)}
        data-testid="touch-throttle"
        data-value={percent}
        data-dragging={dragValue !== null}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onKeyDown={onKeyDown}
        style={{ '--throttle': shown } as CSSProperties}
      >
        {detent !== null ? (
          <div className={styles.throttleAb} style={{ '--detent': detent } as CSSProperties} aria-hidden="true">
            <span className={styles.throttleAbLabel}>AB</span>
            <span className={styles.throttleMilLabel}>MIL</span>
          </div>
        ) : null}
        <div className={styles.throttleFill} aria-hidden="true" />
        <div ref={handleRef} className={styles.throttleHandle} data-unit={handle.percent ? 'percent' : 'none'} aria-hidden="true">
          {handle.text}
        </div>
      </div>
      <span className={styles.throttleLabel} aria-hidden="true">
        THR
      </span>
    </div>
  );
}
