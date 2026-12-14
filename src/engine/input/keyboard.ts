/**
 * Keyboard input: held keys -> smoothed stick / throttle / brake in a ControlState, key
 * presses -> one-shot actions. See bindings.ts for the key list and the reasoning behind the
 * defaults, smoothing.ts for how deflection is shaped.
 *
 * The class itself is DOM-free (events are passed in as plain objects) so it is unit-tested
 * in Node; `attach` wires it to a window.
 *
 * Rules
 *  - Keys are identified by `event.code` (physical position), never by the produced character.
 *  - Nothing reacts while the player is typing in a text field.
 *  - With Alt or Meta held the event belongs to the browser / OS and is ignored.
 *  - With Ctrl held, hold actions (stick, throttle...) still work, because Ctrl IS the
 *    throttle-down key, and the browser shortcut is suppressed where the browser allows it;
 *    one-shot actions are NOT fired, so Ctrl+R still reloads and Ctrl+P still prints.
 *  - Losing focus (window blur, tab hidden) releases every key: the key-up would never arrive.
 */
import type { HandlingMode } from '@/sim/types';
import {
  buildKeyMap,
  isHoldAction,
  resolveBindings,
  type HoldAction,
  type InputAction,
  type KeyBindingOverrides,
  type PressAction,
} from './bindings';
import type { ControlState } from './controls';
import { AxisSmoother, PITCH_SMOOTHING, ROLL_SMOOTHING, YAW_SMOOTHING, speedAuthority } from './smoothing';

/** The parts of a KeyboardEvent this module reads. */
export interface KeyEventLike {
  code: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  /** Milliseconds, monotonic (when the event arrived). */
  timeStamp: number;
  target?: unknown;
}

export interface KeyboardFlightContext {
  /** Indicated airspeed, m/s. */
  iasMs: number;
  /** Speed up to which full keyboard deflection is allowed with realistic handling, m/s. */
  referenceSpeedMs: number;
  handlingMode: HandlingMode;
}

/** Throttle lever travel per second while a throttle key is held. */
export const THROTTLE_RATE_PER_S = 0.5;
/** Two presses of the brake key within this time set the parking brake. */
export const DOUBLE_TAP_MS = 350;

/** True when a key event's target is a place where the player types text. */
export function isTypingTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) {
    return false;
  }
  const element = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (element.isContentEditable === true) {
    return true;
  }
  if (typeof element.tagName !== 'string') {
    return false;
  }
  const tag = element.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (tag !== 'INPUT') {
    return false;
  }
  // Buttons, checkboxes and sliders are not text entry.
  const type = typeof element.type === 'string' ? element.type.toLowerCase() : 'text';
  return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(type);
}

export class KeyboardInput {
  private keyMap = buildKeyMap(resolveBindings());
  private invertPitch = false;
  /** Number of held keys per hold action (two keys may be bound to one action). */
  private readonly held = new Map<HoldAction, Set<string>>();
  private readonly pitch = new AxisSmoother(PITCH_SMOOTHING);
  private readonly roll = new AxisSmoother(ROLL_SMOOTHING);
  private readonly yaw = new AxisSmoother(YAW_SMOOTHING);
  private lastBrakeDownMs = Number.NEGATIVE_INFINITY;

  /**
   * @param controls where held keys are written.
   * @param onPress called once per press of a one-shot action key.
   */
  constructor(
    private readonly controls: ControlState,
    private readonly onPress: (action: PressAction) => void,
  ) {}

  /** Applies the player's key choices (settings `keyBindings`). Held keys are released. */
  setBindings(overrides: KeyBindingOverrides): void {
    this.keyMap = buildKeyMap(resolveBindings(overrides));
    this.releaseAll();
  }

  /** false (default): W pushes the nose down and S pulls it up. true: the other way round. */
  setInvertPitch(invert: boolean): void {
    this.invertPitch = invert;
  }

  /** @returns true when the key is ours and the browser's default action should be suppressed. */
  handleKeyDown(event: KeyEventLike): boolean {
    if (event.altKey === true || event.metaKey === true || isTypingTarget(event.target)) {
      return false;
    }
    const actions = this.keyMap.get(event.code);
    if (actions === undefined) {
      return false;
    }
    let handled = false;
    for (const action of actions) {
      if (isHoldAction(action)) {
        handled = true;
        if (event.repeat !== true) {
          this.press(action, event);
        }
      } else if (event.ctrlKey !== true) {
        handled = true;
        if (event.repeat !== true) {
          this.onPress(action);
        }
      }
    }
    return handled;
  }

  handleKeyUp(event: KeyEventLike): void {
    for (const keys of this.held.values()) {
      keys.delete(event.code);
    }
  }

  /** Releases every key and centres the keyboard's share of the controls. */
  releaseAll(): void {
    this.held.clear();
    this.pitch.reset();
    this.roll.reset();
    this.yaw.reset();
    this.controls.setKeyboardAxes(0, 0, 0);
    this.controls.setKeyboardBrake(0);
    this.controls.setKeyboardTrim(0);
  }

  /** Advances the smoothed deflections by one physics step and writes them to the controls. */
  update(dt: number, context: KeyboardFlightContext): void {
    const limited = context.handlingMode === 'realistic';
    const authority = (smoothing: typeof PITCH_SMOOTHING) =>
      limited ? speedAuthority(context.iasMs, context.referenceSpeedMs, smoothing) : 1;

    const pitchKeys = this.direction('pitchUp', 'pitchDown') * (this.invertPitch ? -1 : 1);
    this.controls.setKeyboardAxes(
      this.pitch.update(dt, pitchKeys, authority(PITCH_SMOOTHING)),
      this.roll.update(dt, this.direction('rollRight', 'rollLeft'), authority(ROLL_SMOOTHING)),
      this.yaw.update(dt, this.direction('yawRight', 'yawLeft'), authority(YAW_SMOOTHING)),
    );

    const throttle = this.direction('throttleUp', 'throttleDown');
    if (throttle !== 0) {
      this.controls.adjustThrottle(throttle * THROTTLE_RATE_PER_S * dt);
    }
    this.controls.setKeyboardBrake(this.isHeld('brake') ? 1 : 0);
    this.controls.setKeyboardTrim(this.direction('trimUp', 'trimDown'));
  }

  /**
   * Listens on a window. @returns the function that stops listening and releases every key.
   */
  attach(target: Window): () => void {
    const onKeyDown = (event: KeyboardEvent) => {
      // The arrival time, not event.timeStamp: synthesised events (automation, some remote
      // desktops) carry a zero time stamp, which would turn every press into a double tap.
      const keyEvent: KeyEventLike = {
        code: event.code,
        repeat: event.repeat,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        target: event.target,
        timeStamp: target.performance.now(),
      };
      if (this.handleKeyDown(keyEvent)) {
        event.preventDefault();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => this.handleKeyUp(event);
    const onBlur = () => this.releaseAll();
    const onVisibility = () => {
      if (target.document.visibilityState !== 'visible') {
        this.releaseAll();
      }
    };
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('blur', onBlur);
    target.document.addEventListener('visibilitychange', onVisibility);
    return () => {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', onBlur);
      target.document.removeEventListener('visibilitychange', onVisibility);
      this.releaseAll();
    };
  }

  private press(action: HoldAction, event: KeyEventLike): void {
    let keys = this.held.get(action);
    if (keys === undefined) {
      keys = new Set();
      this.held.set(action, keys);
    }
    keys.add(event.code);
    if (action === 'brake') {
      this.brakeTapped(event.timeStamp);
    }
  }

  /** B: a tap releases a set parking brake; a double tap sets it. Holding always brakes. */
  private brakeTapped(nowMs: number): void {
    if (this.controls.parkingBrake) {
      this.controls.setParkingBrake(false);
      this.lastBrakeDownMs = Number.NEGATIVE_INFINITY;
    } else if (nowMs - this.lastBrakeDownMs <= DOUBLE_TAP_MS) {
      this.controls.setParkingBrake(true);
      this.lastBrakeDownMs = Number.NEGATIVE_INFINITY;
    } else {
      this.lastBrakeDownMs = nowMs;
    }
  }

  private isHeld(action: HoldAction): boolean {
    return (this.held.get(action)?.size ?? 0) > 0;
  }

  /** +1 when only `positive` is held, -1 when only `negative` is, else 0. */
  private direction(positive: HoldAction, negative: HoldAction): number {
    return (this.isHeld(positive) ? 1 : 0) - (this.isHeld(negative) ? 1 : 0);
  }
}

export type { InputAction };
