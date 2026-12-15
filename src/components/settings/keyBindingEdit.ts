/**
 * The rules of the key-rebinding screen (Settings > Controls), on top of
 * src/engine/input/bindings.ts. Pure (no DOM, no React): unit-tested in tests/unit/ui.
 *
 *  - `checkKey` says what pressing a key for an action would do: refused (keys the browser or
 *    the game itself needs, keys the keyboard handler can never report for that kind of action),
 *    nothing (already bound there), a conflict (bound to other actions: the screen asks before
 *    taking it away from them) or free.
 *  - `assignKey`, `removeKey`, `resetAction` and `resetAll` return new overrides to save in the
 *    settings (`keyBindings`).
 *  - `describeConflicts` explains, in words, any key that ends up on two actions anyway (a
 *    "reset" can bring a default key back while another action uses it).
 */
import {
  ACTION_LABELS,
  DEFAULT_BINDINGS,
  INPUT_ACTIONS,
  describeKey,
  findConflicts,
  isHoldAction,
  rebind,
  resolveBindings,
  type InputAction,
  type KeyBindingOverrides,
  type KeyBindings,
} from '@/engine/input/bindings';

/** Most keys one action can have (the settings store keeps at most four). */
export const MAX_KEYS_PER_ACTION = 4;

/** Keys that cannot be bound to anything, and why (shown to the player). */
export const RESERVED_KEYS: Readonly<Record<string, string>> = {
  Escape: 'Esc opens the pause menu and closes menus, so it cannot be bound.',
  Tab: 'Tab moves between buttons, so it cannot be bound.',
  F5: 'F5 reloads the page, so it cannot be bound.',
  F11: 'F11 switches full screen, so it cannot be bound.',
  F12: 'F12 belongs to the browser, so it cannot be bound.',
  AltLeft: 'The browser keeps the Alt keys for itself, so they cannot be bound.',
  AltRight: 'The browser keeps the Alt keys for itself, so they cannot be bound.',
  MetaLeft: 'The system keeps this key for itself, so it cannot be bound.',
  MetaRight: 'The system keeps this key for itself, so it cannot be bound.',
  OSLeft: 'The system keeps this key for itself, so it cannot be bound.',
  OSRight: 'The system keeps this key for itself, so it cannot be bound.',
  ContextMenu: 'This key opens the browser menu, so it cannot be bound.',
};

const CONTROL_KEYS: ReadonlySet<string> = new Set(['ControlLeft', 'ControlRight']);

export type KeyCheck =
  /** The key cannot be used for this action; `message` says why. */
  | { kind: 'refused'; message: string }
  /** The key already does this action. */
  | { kind: 'unchanged' }
  /** The key is bound to other actions; assigning it takes it away from them. */
  | { kind: 'conflict'; others: InputAction[]; message: string }
  | { kind: 'free' };

/** "Landing gear" and "Flaps down one notch" -> "Landing gear and Flaps down one notch". */
function listActions(actions: readonly InputAction[]): string {
  const names = actions.map((action) => ACTION_LABELS[action]);
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * What binding `code` (a KeyboardEvent.code) to `action` would do.
 * @param overrides the player's present overrides (settings `keyBindings`).
 */
export function checkKey(overrides: KeyBindingOverrides, action: InputAction, code: string): KeyCheck {
  if (code === '' || code === 'Unidentified') {
    return { kind: 'refused', message: 'This key does not identify itself to the browser. Try another key.' };
  }
  const reserved = RESERVED_KEYS[code];
  if (reserved !== undefined) {
    return { kind: 'refused', message: reserved };
  }
  if (CONTROL_KEYS.has(code) && !isHoldAction(action)) {
    // The keyboard handler leaves Ctrl+key to the browser for one-shot actions, so Ctrl on its
    // own would never fire one.
    return {
      kind: 'refused',
      message: `Ctrl works only for actions you hold down (like the throttle), not for ${ACTION_LABELS[action]}.`,
    };
  }
  const bindings = resolveBindings(overrides);
  if (bindings[action].includes(code)) {
    return { kind: 'unchanged' };
  }
  const others = INPUT_ACTIONS.filter((other) => other !== action && bindings[other].includes(code));
  if (others.length > 0) {
    return {
      kind: 'conflict',
      others,
      message: `${describeKey(code)} is already used for ${listActions(others)}.`,
    };
  }
  return { kind: 'free' };
}

/**
 * Binds `code` to `action` in position `slot` (0 = the first key; a slot past the end adds a
 * key). The key is taken away from every other action, so no conflict is created.
 */
export function assignKey(overrides: KeyBindingOverrides, action: InputAction, slot: number, code: string): KeyBindingOverrides {
  return rebind(overrides, action, slot, code);
}

/** Removes the key in position `slot` from `action` (the action may end up with no key). */
export function removeKey(overrides: KeyBindingOverrides, action: InputAction, slot: number): KeyBindingOverrides {
  const keys = resolveBindings(overrides)[action].filter((_, index) => index !== slot);
  return { ...overrides, [action]: keys };
}

/** Back to the default keys for one action. */
export function resetAction(overrides: KeyBindingOverrides, action: InputAction): KeyBindingOverrides {
  const next: KeyBindingOverrides = { ...overrides };
  delete next[action];
  return next;
}

/** Back to the default keys for everything. */
export function resetAll(): KeyBindingOverrides {
  return {};
}

/** True when the player's keys for `action` differ from the defaults. */
export function isCustomised(overrides: KeyBindingOverrides, action: InputAction): boolean {
  const custom = overrides[action];
  if (custom === undefined) {
    return false;
  }
  const defaults = DEFAULT_BINDINGS[action];
  return custom.length !== defaults.length || custom.some((code, index) => code !== defaults[index]);
}

/** True when at least one action has been rebound. */
export function anyCustomised(overrides: KeyBindingOverrides): boolean {
  return INPUT_ACTIONS.some((action) => isCustomised(overrides, action));
}

export interface ConflictNotice {
  code: string;
  actions: InputAction[];
  message: string;
}

/**
 * Keys that are on more than one action, with what pressing them does. Two actions of the same
 * kind (both held, or both one-shot) cannot share a key: only the first in the list responds.
 * A held and a one-shot action on one key both respond.
 */
export function describeConflicts(bindings: KeyBindings): ConflictNotice[] {
  return findConflicts(bindings).map(({ code, actions }) => {
    const key = describeKey(code);
    const holds = actions.filter((action) => isHoldAction(action));
    const presses = actions.filter((action) => !isHoldAction(action));
    const shadowed = [...holds.slice(1), ...presses.slice(1)];
    const message =
      shadowed.length > 0
        ? `${key} is set for ${listActions(actions)}. Only ${listActions(actions.filter((action) => !shadowed.includes(action)))} will respond: give ${listActions(shadowed)} another key.`
        : `${key} is set for ${listActions(actions)}: pressing it does both.`;
    return { code, actions, message };
  });
}

/** Actions left without any key. */
export function unboundActions(bindings: KeyBindings): InputAction[] {
  return INPUT_ACTIONS.filter((action) => bindings[action].length === 0);
}

export interface ActionGroup {
  title: string;
  actions: readonly InputAction[];
}

/** Every action once, grouped the way the settings screen and the controls help list them. */
export const ACTION_GROUPS: readonly ActionGroup[] = [
  {
    title: 'Flying',
    actions: ['pitchDown', 'pitchUp', 'rollLeft', 'rollRight', 'yawLeft', 'yawRight', 'throttleUp', 'throttleDown', 'trimDown', 'trimUp'],
  },
  { title: 'Aircraft', actions: ['flapsDown', 'flapsUp', 'gear', 'spoilers', 'brake'] },
  { title: 'Views and game', actions: ['view', 'map', 'teleport', 'pause', 'reset', 'debug'] },
];
