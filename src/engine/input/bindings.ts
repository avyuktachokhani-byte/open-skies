/**
 * Keyboard bindings: which physical keys (KeyboardEvent.code, so the layout does not matter)
 * trigger which action. Pure: no DOM.
 *
 * Players can rebind every action; their choices are stored in the settings as a partial map
 * `{ action: [codes] }` that overrides the defaults action by action (`resolveBindings`).
 *
 * Defaults
 * --------
 *   W / S            pitch: W pushes the nose DOWN, S pulls it UP (stick forward / back, the
 *                    flight-sim convention). The "invert pitch" setting swaps them.
 *   A / D            roll left / right
 *   Q / E            rudder left / right (also nose-wheel steering)
 *   Shift / Ctrl     throttle up / down; also PageUp / PageDown and = / -
 *                    (Ctrl+W, Ctrl+N, Ctrl+T close or open tabs and cannot be blocked by a page,
 *                    which is why there are secondary keys and an unload guard while flying)
 *   F / V            flaps down / up one detent
 *   G                landing gear
 *   B                wheel brakes while held; a tap releases the parking brake when it is set;
 *                    a double tap sets the parking brake
 *   X                spoilers / speedbrake (toggle)
 *   [ / ]            pitch trim nose down / nose up (realistic handling only)
 *   C                switch view (external / cockpit)
 *   M                map                 T   teleport
 *   P                pause               R   reset (respawn in the air at the same place)
 *   F3 / `           debug readout
 */

/** Actions that act for as long as their key is held. */
export const HOLD_ACTIONS = [
  'pitchDown',
  'pitchUp',
  'rollLeft',
  'rollRight',
  'yawLeft',
  'yawRight',
  'throttleUp',
  'throttleDown',
  'brake',
  'trimDown',
  'trimUp',
] as const;

/** Actions that fire once per key press. */
export const PRESS_ACTIONS = [
  'flapsDown',
  'flapsUp',
  'gear',
  'spoilers',
  'view',
  'map',
  'teleport',
  'pause',
  'reset',
  'debug',
] as const;

export type HoldAction = (typeof HOLD_ACTIONS)[number];
export type PressAction = (typeof PRESS_ACTIONS)[number];
export type InputAction = HoldAction | PressAction;

export const INPUT_ACTIONS: readonly InputAction[] = [...HOLD_ACTIONS, ...PRESS_ACTIONS];

export type KeyBindings = Record<InputAction, readonly string[]>;
/** What the settings store: only the actions the player changed. */
export type KeyBindingOverrides = Partial<Record<InputAction, readonly string[]>>;

export const DEFAULT_BINDINGS: KeyBindings = {
  pitchDown: ['KeyW'],
  pitchUp: ['KeyS'],
  rollLeft: ['KeyA'],
  rollRight: ['KeyD'],
  yawLeft: ['KeyQ'],
  yawRight: ['KeyE'],
  throttleUp: ['ShiftLeft', 'ShiftRight', 'PageUp', 'Equal'],
  throttleDown: ['ControlLeft', 'ControlRight', 'PageDown', 'Minus'],
  brake: ['KeyB'],
  trimDown: ['BracketLeft'],
  trimUp: ['BracketRight'],
  flapsDown: ['KeyF'],
  flapsUp: ['KeyV'],
  gear: ['KeyG'],
  spoilers: ['KeyX'],
  view: ['KeyC'],
  map: ['KeyM'],
  teleport: ['KeyT'],
  pause: ['KeyP'],
  reset: ['KeyR'],
  debug: ['F3', 'Backquote'],
};

export const ACTION_LABELS: Record<InputAction, string> = {
  pitchDown: 'Pitch down (nose down)',
  pitchUp: 'Pitch up (nose up)',
  rollLeft: 'Roll left',
  rollRight: 'Roll right',
  yawLeft: 'Rudder left',
  yawRight: 'Rudder right',
  throttleUp: 'Throttle up',
  throttleDown: 'Throttle down',
  brake: 'Wheel brakes (double tap: parking brake)',
  trimDown: 'Pitch trim nose down',
  trimUp: 'Pitch trim nose up',
  flapsDown: 'Flaps down one notch',
  flapsUp: 'Flaps up one notch',
  gear: 'Landing gear',
  spoilers: 'Spoilers',
  view: 'Switch view',
  map: 'Map',
  teleport: 'Teleport',
  pause: 'Pause',
  reset: 'Reset flight',
  debug: 'Debug readout',
};

const HOLD_SET: ReadonlySet<string> = new Set<string>(HOLD_ACTIONS);
const ACTION_SET: ReadonlySet<string> = new Set<string>(INPUT_ACTIONS);
const MAX_KEYS_PER_ACTION = 4;
/** KeyboardEvent.code values look like "KeyW", "ShiftLeft", "F3", "Numpad7". */
const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

export function isHoldAction(action: InputAction): action is HoldAction {
  return HOLD_SET.has(action);
}

export function isInputAction(value: string): value is InputAction {
  return ACTION_SET.has(value);
}

/**
 * Cleans a stored overrides object: unknown actions, malformed codes and duplicates are
 * dropped, and each action keeps at most four keys. An action mapped to an empty list stays
 * (the player unbound it on purpose).
 */
export function sanitizeOverrides(raw: unknown): KeyBindingOverrides {
  const result: KeyBindingOverrides = {};
  if (typeof raw !== 'object' || raw === null) {
    return result;
  }
  for (const [action, codes] of Object.entries(raw)) {
    if (!isInputAction(action) || !Array.isArray(codes)) {
      continue;
    }
    const clean: string[] = [];
    for (const code of codes) {
      if (typeof code === 'string' && CODE_PATTERN.test(code) && !clean.includes(code)) {
        clean.push(code);
      }
    }
    result[action] = clean.slice(0, MAX_KEYS_PER_ACTION);
  }
  return result;
}

/** The bindings in effect: the defaults, with each overridden action replaced as a whole. */
export function resolveBindings(overrides: KeyBindingOverrides = {}): KeyBindings {
  const resolved = { ...DEFAULT_BINDINGS };
  for (const action of INPUT_ACTIONS) {
    const custom = overrides[action];
    if (custom !== undefined) {
      resolved[action] = custom;
    }
  }
  return resolved;
}

/**
 * Lookup table from key code to the actions it triggers. A key may drive one hold action and
 * one press action at most; when two actions of the same kind claim a key, the first in
 * INPUT_ACTIONS order wins (and `findConflicts` reports the clash to the settings screen).
 */
export function buildKeyMap(bindings: KeyBindings): Map<string, InputAction[]> {
  const map = new Map<string, InputAction[]>();
  for (const action of INPUT_ACTIONS) {
    for (const code of bindings[action]) {
      const actions = map.get(code) ?? [];
      if (!actions.some((existing) => isHoldAction(existing) === isHoldAction(action))) {
        actions.push(action);
        map.set(code, actions);
      }
    }
  }
  return map;
}

export interface BindingConflict {
  code: string;
  actions: InputAction[];
}

/** Keys bound to more than one action. */
export function findConflicts(bindings: KeyBindings): BindingConflict[] {
  const byCode = new Map<string, InputAction[]>();
  for (const action of INPUT_ACTIONS) {
    for (const code of bindings[action]) {
      byCode.set(code, [...(byCode.get(code) ?? []), action]);
    }
  }
  const conflicts: BindingConflict[] = [];
  for (const [code, actions] of byCode) {
    if (actions.length > 1) {
      conflicts.push({ code, actions });
    }
  }
  return conflicts;
}

/**
 * Overrides after binding `code` to `action` in slot `slot` (0 = primary). The key is taken
 * away from every other action so the result has no conflicts.
 */
export function rebind(overrides: KeyBindingOverrides, action: InputAction, slot: number, code: string): KeyBindingOverrides {
  const current = resolveBindings(overrides);
  const next: KeyBindingOverrides = { ...overrides };
  for (const other of INPUT_ACTIONS) {
    if (other !== action && current[other].includes(code)) {
      next[other] = current[other].filter((existing) => existing !== code);
    }
  }
  const keys = current[action].filter((existing) => existing !== code);
  keys.splice(Math.min(Math.max(slot, 0), keys.length), slot < keys.length ? 1 : 0, code);
  next[action] = keys.slice(0, MAX_KEYS_PER_ACTION);
  return next;
}

const KEY_NAMES: Record<string, string> = {
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  Equal: '=',
  Minus: '-',
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backslash: '\\',
  Space: 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

/** Human-readable name of a key code: "KeyW" -> "W", "Digit1" -> "1", "ShiftLeft" -> "Left Shift". */
export function describeKey(code: string): string {
  const named = KEY_NAMES[code];
  if (named !== undefined) {
    return named;
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad')) {
    return `Numpad ${code.slice(6)}`;
  }
  return code;
}
