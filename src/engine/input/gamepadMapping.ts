/**
 * What each part of a game controller does (the W3C Gamepad API "standard" layout, which
 * Xbox, PlayStation, Switch Pro and most other pads report in Chrome, Edge, Firefox and Safari).
 * Pure: works on plain objects shaped like `Gamepad`, so it is unit-tested with fakes.
 *
 *   Left stick              pitch and roll: push forward = nose down, pull back = nose up
 *   Left / right trigger    rudder left / right, analogue (also steers the nose wheel)
 *   Right stick up / down   throttle up / down; the lever moves while the stick is held, faster
 *                           the further it is pushed (a thumbstick springs back, so it cannot
 *                           hold a throttle position itself)
 *   A (Cross)               landing gear
 *   B (Circle)              wheel brakes while held; a press releases a set parking brake; two
 *                           presses in quick succession set it (as the B key)
 *   X (Square)              spoilers / speedbrake
 *   Y (Triangle)            switch view
 *   D-pad down / up         flaps down / up one notch
 *   LB / RB (L1 / R1)       pitch trim nose down / nose up while held (realistic handling only,
 *                           like the [ and ] keys)
 *   View / Back / Select    map
 *   Menu / Start / Options  pause / resume
 *
 * Why the rudder is on the triggers: a pilot's feet push one pedal or the other by a variable
 * amount, which is what two analogue triggers are; the right stick's vertical axis, which a
 * thumb holds steady easily, is left for the throttle. Its horizontal axis is not used.
 *
 * Controllers that do not report the standard layout (flight sticks, unusual pads) have
 * vendor-specific button and axis numbers; only their first two axes are used, as pitch and
 * roll, which is where every stick and pad we know of puts its main stick.
 */
import {
  GAMEPAD_STICK_SHAPE,
  GAMEPAD_THROTTLE_SHAPE,
  GAMEPAD_TRIGGER_DEAD_ZONE,
  shapeAxis,
  shapeStick,
  shapeTrigger,
} from './axisShaping';
import type { PressAction } from './bindings';

/** The parts of `GamepadButton` this module reads. */
export interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value: number;
}

/** The parts of `Gamepad` this module reads. */
export interface GamepadLike {
  readonly index: number;
  readonly id: string;
  readonly mapping: string;
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly GamepadButtonLike[];
}

/** Button numbers of the standard layout (https://w3c.github.io/gamepad/#remapping). */
export const STANDARD_BUTTONS = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  leftBumper: 4,
  rightBumper: 5,
  leftTrigger: 6,
  rightTrigger: 7,
  back: 8,
  start: 9,
  leftStick: 10,
  rightStick: 11,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
} as const;

/** Axis numbers of the standard layout: up and left are negative. */
export const STANDARD_AXES = { leftX: 0, leftY: 1, rightX: 2, rightY: 3 } as const;

/** A pressed / released button that triggers an action once per press. */
export const PRESS_BUTTONS: readonly { button: number; action: GamepadPressAction }[] = [
  { button: STANDARD_BUTTONS.a, action: 'gear' },
  { button: STANDARD_BUTTONS.x, action: 'spoilers' },
  { button: STANDARD_BUTTONS.y, action: 'view' },
  { button: STANDARD_BUTTONS.dpadDown, action: 'flapsDown' },
  { button: STANDARD_BUTTONS.dpadUp, action: 'flapsUp' },
  { button: STANDARD_BUTTONS.back, action: 'map' },
  { button: STANDARD_BUTTONS.start, action: 'pause' },
];

/** The one-shot actions a controller can trigger: key actions, plus the brake button's taps. */
export type GamepadPressAction = Extract<PressAction, 'gear' | 'spoilers' | 'view' | 'flapsDown' | 'flapsUp' | 'map' | 'pause'>;

/** A button that counts as pressed: digital buttons report `pressed`, analogue ones a value. */
const PRESS_THRESHOLD = 0.5;

/** Everything one controller asks for right now. */
export interface PadReading {
  /** -1..1, + = nose up (stick pulled back). */
  pitch: number;
  /** -1..1, + = roll right. */
  roll: number;
  /** -1..1, + = nose right. */
  yaw: number;
  /** -1..1 throttle lever rate demand, + = more throttle. */
  throttleRate: number;
  /** Wheel-brake button held. */
  brake: boolean;
  /** -1..1 pitch-trim rate, + = nose up. */
  trim: number;
  /** Buttons held now that trigger one-shot actions (edges are found by comparing readings). */
  held: ReadonlySet<GamepadPressAction>;
}

export const IDLE_READING: PadReading = {
  pitch: 0,
  roll: 0,
  yaw: 0,
  throttleRate: 0,
  brake: false,
  trim: 0,
  held: new Set(),
};

/** True when the pad reports the standard layout (all buttons and axes are known). */
export function isStandard(pad: GamepadLike): boolean {
  return pad.mapping === 'standard';
}

function axis(pad: GamepadLike, index: number): number {
  const value = pad.axes[index];
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, -1), 1) : 0;
}

function buttonValue(pad: GamepadLike, index: number): number {
  const button = pad.buttons[index];
  if (button === undefined) {
    return 0;
  }
  const value = Number.isFinite(button.value) ? Math.min(Math.max(button.value, 0), 1) : 0;
  // Browsers mark an analogue trigger "pressed" from about an eighth of its travel, so the
  // value wins; only a pad that reports a digital button as pressed with value 0 needs the flag.
  return button.pressed && value === 0 ? 1 : value;
}

function buttonDown(pad: GamepadLike, index: number): boolean {
  return buttonValue(pad, index) >= PRESS_THRESHOLD;
}

/** What one controller asks for (see the table at the top of this file). */
export function readPad(pad: GamepadLike): PadReading {
  // Standard axes: +x = right, +y = down (toward the player) = stick pulled back = nose up.
  const [roll, pitch] = shapeStick(axis(pad, STANDARD_AXES.leftX), axis(pad, STANDARD_AXES.leftY), GAMEPAD_STICK_SHAPE);
  if (!isStandard(pad)) {
    return { ...IDLE_READING, pitch: pitch + 0, roll: roll + 0 };
  }
  const yaw =
    shapeTrigger(buttonValue(pad, STANDARD_BUTTONS.rightTrigger), GAMEPAD_TRIGGER_DEAD_ZONE) -
    shapeTrigger(buttonValue(pad, STANDARD_BUTTONS.leftTrigger), GAMEPAD_TRIGGER_DEAD_ZONE);
  const throttleRate = -shapeAxis(axis(pad, STANDARD_AXES.rightY), GAMEPAD_THROTTLE_SHAPE);
  const trim =
    (buttonDown(pad, STANDARD_BUTTONS.rightBumper) ? 1 : 0) - (buttonDown(pad, STANDARD_BUTTONS.leftBumper) ? 1 : 0);
  const held = new Set<GamepadPressAction>();
  for (const { button, action } of PRESS_BUTTONS) {
    if (buttonDown(pad, button)) {
      held.add(action);
    }
  }
  return {
    pitch: pitch + 0,
    roll: roll + 0,
    yaw: yaw + 0,
    throttleRate: throttleRate + 0,
    brake: buttonDown(pad, STANDARD_BUTTONS.b),
    trim,
    held,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Several controllers at once: their deflections add up (and are clamped), buttons combine. */
export function combineReadings(readings: readonly PadReading[]): PadReading {
  if (readings.length === 1) {
    return readings[0];
  }
  const held = new Set<GamepadPressAction>();
  let pitch = 0;
  let roll = 0;
  let yaw = 0;
  let throttleRate = 0;
  let trim = 0;
  let brake = false;
  for (const reading of readings) {
    pitch += reading.pitch;
    roll += reading.roll;
    yaw += reading.yaw;
    throttleRate += reading.throttleRate;
    trim += reading.trim;
    brake ||= reading.brake;
    for (const action of reading.held) {
      held.add(action);
    }
  }
  return {
    pitch: clamp(pitch, -1, 1),
    roll: clamp(roll, -1, 1),
    yaw: clamp(yaw, -1, 1),
    throttleRate: clamp(throttleRate, -1, 1),
    brake,
    trim: clamp(trim, -1, 1),
    held,
  };
}

/** Actions held in `now` that were not held in `before`: the presses that just happened. */
export function newPresses(before: ReadonlySet<GamepadPressAction>, now: ReadonlySet<GamepadPressAction>): GamepadPressAction[] {
  const pressed: GamepadPressAction[] = [];
  for (const action of now) {
    if (!before.has(action)) {
      pressed.push(action);
    }
  }
  return pressed;
}

/** True when a reading asks for anything at all (the pad is being used). */
export function isActive(reading: PadReading): boolean {
  return (
    reading.pitch !== 0 ||
    reading.roll !== 0 ||
    reading.yaw !== 0 ||
    reading.throttleRate !== 0 ||
    reading.trim !== 0 ||
    reading.brake ||
    reading.held.size > 0
  );
}

/**
 * A short name for the settings screen. Browsers report ids like
 * "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)" (Chrome) or
 * "045e-0b13-Xbox Wireless Controller" (Firefox).
 */
export function controllerName(id: string): string {
  let name = id.replace(/\s*\((?:STANDARD GAMEPAD\s*)?Vendor:[^)]*\)\s*$/i, '');
  name = name.replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '');
  name = name.trim();
  return name.length > 0 ? name.slice(0, 60) : 'Game controller';
}

/** The controller layout for help screens: what to press, what it does. */
export interface GamepadLayoutRow {
  control: string;
  action: string;
}

export const GAMEPAD_LAYOUT: readonly GamepadLayoutRow[] = [
  { control: 'Left stick', action: 'Pitch and roll (push forward: nose down)' },
  { control: 'Left / right trigger', action: 'Rudder left / right (also steers on the ground)' },
  { control: 'Right stick up / down', action: 'Throttle up / down (the further, the faster)' },
  { control: 'A (Cross)', action: 'Landing gear' },
  { control: 'B (Circle)', action: 'Wheel brakes while held; press twice quickly for the parking brake' },
  { control: 'X (Square)', action: 'Spoilers' },
  { control: 'Y (Triangle)', action: 'Switch view' },
  { control: 'D-pad down / up', action: 'Flaps down / up one notch' },
  { control: 'LB / RB (L1 / R1)', action: 'Pitch trim nose down / up while held (realistic handling)' },
  { control: 'View / Back / Select', action: 'Map' },
  { control: 'Menu / Start / Options', action: 'Pause / resume' },
];
