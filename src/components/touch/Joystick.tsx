'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Engine } from '@/engine/Engine';
import { touchStickReading } from '@/engine/input/axisShaping';
import styles from './touch.module.css';

/** Full deflection is this share of the stick area's width away from where the finger landed. */
const TRAVEL_SHARE = 0.34;

interface Grip {
  pointerId: number;
  x0: number;
  y0: number;
  travelPx: number;
}

/**
 * The on-screen control stick (pitch and roll). Put a finger anywhere on it and drag: the
 * stick deflects by how far the finger has moved from where it landed (so touching off-centre
 * does not jerk the aircraft), drag down = pull back = nose up, and it springs back to the
 * centre when the finger lifts. Shaping (dead zone, expo): engine/input/axisShaping.ts.
 *
 * The knob is moved by writing its transform directly, not through React state, so it follows
 * the finger at the display's frame rate.
 */
export function Joystick({ engine }: { engine: Engine }) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const grip = useRef<Grip | null>(null);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const zone = zoneRef.current;
    const onBlur = () => {
      if (grip.current !== null) {
        grip.current = null;
        knobRef.current?.style.removeProperty('transform');
        zone?.removeAttribute('data-pitch');
        zone?.removeAttribute('data-roll');
        engine.touch.releaseStick();
        setHeld(false);
      }
    };
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      if (grip.current !== null) {
        engine.touch.releaseStick();
      }
    };
  }, [engine]);

  const place = (dx: number, dy: number, travelPx: number) => {
    const reading = touchStickReading(dx, dy, travelPx);
    if (knobRef.current !== null) {
      knobRef.current.style.transform = `translate(${reading.knobX.toFixed(1)}px, ${reading.knobY.toFixed(1)}px)`;
    }
    zoneRef.current?.setAttribute('data-pitch', reading.pitch.toFixed(3));
    zoneRef.current?.setAttribute('data-roll', reading.roll.toFixed(3));
    engine.touch.setStick(reading.pitch, reading.roll);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (grip.current !== null || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const travelPx = Math.max(24, event.currentTarget.clientWidth * TRAVEL_SHARE);
    grip.current = { pointerId: event.pointerId, x0: event.clientX, y0: event.clientY, travelPx };
    setHeld(true);
    place(0, 0, travelPx);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = grip.current;
    if (current === null || current.pointerId !== event.pointerId) {
      return;
    }
    place(event.clientX - current.x0, event.clientY - current.y0, current.travelPx);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (grip.current === null || grip.current.pointerId !== event.pointerId) {
      return;
    }
    grip.current = null;
    knobRef.current?.style.removeProperty('transform');
    zoneRef.current?.removeAttribute('data-pitch');
    zoneRef.current?.removeAttribute('data-roll');
    engine.touch.releaseStick();
    setHeld(false);
  };

  return (
    <div
      ref={zoneRef}
      className={styles.stick}
      role="group"
      aria-roledescription="control stick"
      aria-label="Control stick: drag up for nose down, down for nose up, sideways to roll"
      data-testid="touch-stick"
      data-held={held}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
    >
      <div className={styles.stickBase} aria-hidden="true">
        <div ref={knobRef} className={styles.stickKnob} />
      </div>
    </div>
  );
}
