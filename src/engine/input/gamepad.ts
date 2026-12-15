/**
 * Game controllers through the Gamepad API: polled once per rendered frame (the API has no
 * input events, only connect / disconnect), mapped by gamepadMapping.ts, written to the
 * controls once per physics step.
 *
 *  - Hot-plug: every poll compares the connected controllers with the last poll, so a pad that
 *    is plugged in, unplugged or woken up mid-flight is picked up without a page reload; the
 *    connect / disconnect events only make that happen a frame sooner. Browsers report a pad
 *    only after one of its buttons has been pressed on the page (a privacy rule).
 *  - Several controllers at once: their deflections add up, any of them can press a button.
 *  - Held positions (stick, rudder, brake, trim) go through the DirectInputMixer, so a pad at
 *    rest does not cancel the touch stick. The throttle is a lever: the right stick moves it.
 *  - While disabled (a menu or dialog is open) nothing reaches the aircraft, but the readings
 *    are still made, so the settings screen can show the sticks moving, and a button held
 *    while the menu closes does not fire when it closes.
 *  - Settings > Controls > Invert pitch flips the sticks' pitch on its way to the aircraft
 *    (`setInvertPitch`), as it flips the pitch keys and the on-screen stick.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { DirectInputMixer } from './directInput';
import type { ControlState } from './controls';
import { DOUBLE_TAP_MS, THROTTLE_RATE_PER_S } from './keyboard';
import {
  IDLE_READING,
  combineReadings,
  controllerName,
  isActive,
  isStandard,
  newPresses,
  readPad,
  type GamepadLike,
  type GamepadPressAction,
  type PadReading,
} from './gamepadMapping';

/** One connected controller, for the settings screen. */
export interface GamepadInfo {
  index: number;
  /** The browser's id string. */
  id: string;
  /** Short name ("Xbox Wireless Controller"). */
  name: string;
  /** True when the pad reports the standard layout; otherwise only its main stick is used. */
  standard: boolean;
}

/** Low-frequency controller state for React (changes on connect / disconnect / enable only). */
export interface GamepadStatus {
  /** False when the browser has no Gamepad API (or it is blocked). */
  supported: boolean;
  pads: GamepadInfo[];
  /** False while a menu or dialog is open (inputs are read but not applied). */
  enabled: boolean;
}

/** Where gamepads come from: `navigator.getGamepads()` in the browser, a fake in tests. */
export type GamepadSource = () => readonly (GamepadLike | null | undefined)[];

/** The parts of the Engine the gamepad drives (an interface so tests can pass fakes). */
export interface GamepadDeps {
  mixer: Pick<DirectInputMixer, 'set' | 'release'>;
  controls: Pick<ControlState, 'adjustThrottle' | 'parkingBrake' | 'setParkingBrake'>;
  /** One-shot actions (the same as the keys: Engine.performAction). */
  onPress: (action: GamepadPressAction) => void;
  /** null: the browser has no Gamepad API. Defaults to navigator.getGamepads. */
  source?: GamepadSource | null;
  /** Milliseconds, monotonic. Defaults to performance.now. */
  now?: () => number;
}

/** Mixer source name of the gamepads. */
export const GAMEPAD_SOURCE = 'gamepad';

function browserSource(): GamepadSource | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  return () => {
    try {
      return navigator.getGamepads();
    } catch {
      // A permissions policy can forbid the API in an iframe.
      return [];
    }
  };
}

function samePads(a: readonly GamepadInfo[], b: readonly GamepadInfo[]): boolean {
  return (
    a.length === b.length &&
    a.every((pad, i) => pad.index === b[i].index && pad.id === b[i].id && pad.standard === b[i].standard)
  );
}

export class GamepadInput {
  /** React reads this (useStore); written only when something listed in GamepadStatus changes. */
  readonly status: StoreApi<GamepadStatus>;

  private readonly source: GamepadSource | null;
  private readonly now: () => number;
  private enabled = true;
  private invertPitch = false;
  private reading: PadReading = IDLE_READING;
  private heldBefore: ReadonlySet<GamepadPressAction> = new Set();
  private brakeBefore = false;
  private lastBrakePressMs = Number.NEGATIVE_INFINITY;
  private lastAction: GamepadPressAction | 'brake' | null = null;

  constructor(private readonly deps: GamepadDeps) {
    this.source = deps.source === undefined ? browserSource() : deps.source;
    this.now = deps.now ?? (() => performance.now());
    this.status = createStore<GamepadStatus>()(() => ({ supported: this.source !== null, pads: [], enabled: true }));
  }

  /** The combined reading of every controller at the last poll (shaped, before enabling). */
  get current(): PadReading {
    return this.reading;
  }

  /** The last one-shot action a controller triggered (tests, settings screen). */
  get lastPressed(): GamepadPressAction | 'brake' | null {
    return this.lastAction;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Settings > Controls > Invert pitch. false (default): pushing a stick forward lowers the nose,
   * like a control column; true: forward raises it. Pitch trim (the shoulder buttons) is not flipped.
   */
  setInvertPitch(invert: boolean): void {
    this.invertPitch = invert;
  }

  get pitchInverted(): boolean {
    return this.invertPitch;
  }

  /** The pitch the aircraft gets from the last poll: `current.pitch`, flipped when Invert pitch is on. */
  get appliedPitch(): number {
    return (this.invertPitch ? -this.reading.pitch : this.reading.pitch) + 0;
  }

  /** false while a menu is open: readings stop reaching the aircraft and held positions are released. */
  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.deps.mixer.release(GAMEPAD_SOURCE);
    }
    this.status.setState({ enabled });
  }

  /**
   * Reads every controller (once per rendered frame, also while paused, so Start can resume)
   * and fires the actions of buttons pressed since the last poll.
   */
  poll(): void {
    const pads = this.connectedPads();
    this.updatePadList(pads);
    const reading = pads.length === 0 ? IDLE_READING : combineReadings(pads.map(readPad));
    const presses = newPresses(this.heldBefore, reading.held);
    const brakePressed = reading.brake && !this.brakeBefore;
    this.heldBefore = reading.held;
    this.brakeBefore = reading.brake;
    this.reading = reading;
    if (!this.enabled) {
      return;
    }
    if (brakePressed) {
      this.brakeTapped(this.now());
      this.lastAction = 'brake';
    }
    for (const action of presses) {
      this.lastAction = action;
      this.deps.onPress(action);
    }
  }

  /** Writes the held positions and moves the throttle by `dt` seconds' worth (once per physics step). */
  step(dt: number): void {
    if (!this.enabled) {
      return;
    }
    const reading = this.reading;
    this.deps.mixer.set(GAMEPAD_SOURCE, {
      pitch: this.appliedPitch,
      roll: reading.roll,
      yaw: reading.yaw,
      brake: reading.brake ? 1 : 0,
      trim: reading.trim,
    });
    if (reading.throttleRate !== 0) {
      this.deps.controls.adjustThrottle(reading.throttleRate * THROTTLE_RATE_PER_S * dt);
    }
  }

  /** True when any controller is being moved or pressed. */
  get active(): boolean {
    return isActive(this.reading);
  }

  /**
   * Listens for connect / disconnect so the list updates a frame sooner.
   * @returns the function that stops listening.
   */
  attach(target: Window): () => void {
    const onChange = () => this.updatePadList(this.connectedPads());
    target.addEventListener('gamepadconnected', onChange);
    target.addEventListener('gamepaddisconnected', onChange);
    return () => {
      target.removeEventListener('gamepadconnected', onChange);
      target.removeEventListener('gamepaddisconnected', onChange);
      this.deps.mixer.release(GAMEPAD_SOURCE);
    };
  }

  private connectedPads(): GamepadLike[] {
    if (this.source === null) {
      return [];
    }
    const pads: GamepadLike[] = [];
    for (const pad of this.source()) {
      if (pad !== null && pad !== undefined && pad.connected) {
        pads.push(pad);
      }
    }
    return pads;
  }

  private updatePadList(pads: readonly GamepadLike[]): void {
    const list = pads.map((pad) => ({
      index: pad.index,
      id: pad.id,
      name: controllerName(pad.id),
      standard: isStandard(pad),
    }));
    if (!samePads(list, this.status.getState().pads)) {
      this.status.setState({ pads: list });
      if (list.length === 0) {
        // The last pad went away mid-deflection: centre what it held.
        this.reading = IDLE_READING;
        this.heldBefore = new Set();
        this.brakeBefore = false;
        this.deps.mixer.release(GAMEPAD_SOURCE);
      }
    }
  }

  /** Like the B key: a press releases a set parking brake; two presses in quick succession set it. */
  private brakeTapped(nowMs: number): void {
    const controls = this.deps.controls;
    if (controls.parkingBrake) {
      controls.setParkingBrake(false);
      this.lastBrakePressMs = Number.NEGATIVE_INFINITY;
    } else if (nowMs - this.lastBrakePressMs <= DOUBLE_TAP_MS) {
      controls.setParkingBrake(true);
      this.lastBrakePressMs = Number.NEGATIVE_INFINITY;
    } else {
      this.lastBrakePressMs = nowMs;
    }
  }
}
