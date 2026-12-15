'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import styles from './touch.module.css';

interface ButtonFaceProps {
  icon: ReactNode;
  /** Short visible caption ("FLAPS"). */
  caption: string;
  /** Present setting, shown under the caption ("10°", "DOWN"). */
  value?: string;
}

function ButtonFace({ icon, caption, value }: ButtonFaceProps) {
  return (
    <>
      <span className={styles.buttonIcon}>{icon}</span>
      <span className={styles.buttonCaption}>{caption}</span>
      {value !== undefined ? <span className={styles.buttonValue}>{value}</span> : null}
    </>
  );
}

/** Ignore the click that follows a pointer press this soon after it (ms). */
const CLICK_AFTER_POINTER_MS = 1000;

export interface TapButtonProps extends ButtonFaceProps {
  /** Accessible name. */
  label: string;
  onPress: () => void;
  /** For toggles: whether it is on (aria-pressed). */
  pressed?: boolean;
  disabled?: boolean;
  testId: string;
}

/**
 * A button that acts the moment a finger touches it (pointerdown), like a switch in a cockpit,
 * rather than on release: a tap while another finger holds the stick must not be lost to the
 * browser's gesture handling. Keyboard and assistive-technology activation (a click with no
 * pointer press before it) works as on any button.
 */
export function TapButton({ label, onPress, pressed, disabled = false, testId, icon, caption, value }: TapButtonProps) {
  const pointerPressMs = useRef(Number.NEGATIVE_INFINITY);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    // No focus ring and no text selection from a finger; the press is handled here.
    event.preventDefault();
    pointerPressMs.current = performance.now();
    if (!disabled) {
      onPress();
    }
  };

  const onClick = () => {
    if (performance.now() - pointerPressMs.current < CLICK_AFTER_POINTER_MS || disabled) {
      return;
    }
    onPress();
  };

  return (
    <button
      type="button"
      className={styles.button}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      <ButtonFace icon={icon} caption={caption} value={value} />
    </button>
  );
}

export interface HoldButtonProps extends ButtonFaceProps {
  label: string;
  /** true when the first finger (or key) goes down, false when the last one lets go. */
  onHold: (held: boolean) => void;
  testId: string;
  className?: string;
}

/**
 * A button that acts for as long as it is held (wheel brakes, rudder). Several fingers may
 * hold it; it lets go when the last one lifts, leaves the screen or is cancelled, when the
 * window loses focus, and when the button goes away. Space / Enter hold it from the keyboard.
 */
export function HoldButton({ label, onHold, testId, className, icon, caption, value }: HoldButtonProps) {
  const pointers = useRef(new Set<number>());
  const keyHeld = useRef(false);
  const [held, setHeld] = useState(false);
  const onHoldRef = useRef(onHold);

  useEffect(() => {
    onHoldRef.current = onHold;
  });

  const heldRef = useRef(false);

  const update = () => {
    const now = pointers.current.size > 0 || keyHeld.current;
    if (now !== heldRef.current) {
      heldRef.current = now;
      onHoldRef.current(now);
      setHeld(now);
    }
  };

  useEffect(() => {
    const pointerSet = pointers.current;
    const releaseAll = () => {
      pointerSet.clear();
      keyHeld.current = false;
      if (heldRef.current) {
        heldRef.current = false;
        onHoldRef.current(false);
        setHeld(false);
      }
    };
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('blur', releaseAll);
      if (heldRef.current) {
        heldRef.current = false;
        onHoldRef.current(false);
      }
    };
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.add(event.pointerId);
    update();
  };

  const onPointerEnd = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointers.current.delete(event.pointerId)) {
      update();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      keyHeld.current = true;
      update();
    }
  };

  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      keyHeld.current = false;
      update();
    }
  };

  const onBlur = () => {
    if (keyHeld.current) {
      keyHeld.current = false;
      update();
    }
  };

  return (
    <button
      type="button"
      className={`${styles.button} ${className ?? ''}`}
      aria-label={label}
      title={label}
      aria-pressed={held}
      data-testid={testId}
      data-held={held}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={onBlur}
    >
      <ButtonFace icon={icon} caption={caption} value={value} />
    </button>
  );
}
