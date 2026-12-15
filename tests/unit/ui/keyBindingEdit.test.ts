import { describe, expect, it } from 'vitest';
import {
  anyCustomised,
  assignKey,
  checkKey,
  describeConflicts,
  isCustomised,
  removeKey,
  resetAction,
  resetAll,
  unboundActions,
} from '@/components/settings/keyBindingEdit';
import { DEFAULT_BINDINGS, buildKeyMap, findConflicts, resolveBindings } from '@/engine/input/bindings';

describe('checkKey: what pressing a key for an action would do', () => {
  it('reports a free key, a key already on the action, and a key used elsewhere', () => {
    expect(checkKey({}, 'gear', 'KeyL')).toEqual({ kind: 'free' });
    expect(checkKey({}, 'gear', 'KeyG')).toEqual({ kind: 'unchanged' });
    expect(checkKey({}, 'gear', 'KeyF')).toEqual({
      kind: 'conflict',
      others: ['flapsDown'],
      message: 'F is already used for Flaps down one notch.',
    });
  });

  it('names every action that uses the key, after the player bound it twice', () => {
    // A reset can leave a key on two actions (see describeConflicts).
    const overrides = { flapsDown: ['KeyG'] };
    const check = checkKey(overrides, 'pause', 'KeyG');
    expect(check.kind).toBe('conflict');
    if (check.kind === 'conflict') {
      expect(check.others).toEqual(['flapsDown', 'gear']);
      expect(check.message).toBe('G is already used for Flaps down one notch and Landing gear.');
    }
  });

  it('follows the overrides, not the defaults', () => {
    const moved = assignKey({}, 'flapsDown', 0, 'KeyK');
    expect(checkKey(moved, 'gear', 'KeyF')).toEqual({ kind: 'free' });
    expect(checkKey(moved, 'gear', 'KeyK').kind).toBe('conflict');
  });

  it('refuses keys the browser or the game needs, with the reason', () => {
    for (const code of ['Escape', 'Tab', 'F5', 'F11', 'F12', 'AltLeft', 'MetaRight', 'ContextMenu']) {
      const check = checkKey({}, 'gear', code);
      expect(check.kind).toBe('refused');
      if (check.kind === 'refused') {
        expect(check.message.length).toBeGreaterThan(10);
      }
    }
    expect(checkKey({}, 'gear', '').kind).toBe('refused');
    expect(checkKey({}, 'gear', 'Unidentified').kind).toBe('refused');
  });

  it('refuses Ctrl for one-shot actions (the keyboard leaves Ctrl+key to the browser) but not for held ones', () => {
    expect(checkKey({}, 'gear', 'ControlLeft').kind).toBe('refused');
    expect(checkKey({}, 'throttleDown', 'ControlLeft')).toEqual({ kind: 'unchanged' });
    expect(checkKey({}, 'brake', 'ControlRight').kind).toBe('conflict');
  });
});

describe('assigning, removing and resetting keys', () => {
  it('a conflicting key is moved, never shared', () => {
    const next = assignKey({}, 'gear', 0, 'KeyF');
    const bindings = resolveBindings(next);
    expect(bindings.gear).toEqual(['KeyF']);
    expect(bindings.flapsDown).toEqual([]);
    expect(findConflicts(bindings)).toEqual([]);
    expect(unboundActions(bindings)).toEqual(['flapsDown']);
  });

  it('adds a second key past the last one and replaces a key in place', () => {
    const added = assignKey({}, 'gear', 1, 'KeyL');
    expect(resolveBindings(added).gear).toEqual(['KeyG', 'KeyL']);
    const replaced = assignKey(added, 'gear', 0, 'KeyH');
    expect(resolveBindings(replaced).gear).toEqual(['KeyH', 'KeyL']);
    // Re-binding a key already in the list moves it rather than duplicating it.
    const moved = assignKey(replaced, 'gear', 0, 'KeyL');
    expect(resolveBindings(moved).gear).toEqual(['KeyL']);
  });

  it('removes one key and keeps the others', () => {
    const next = removeKey({}, 'throttleUp', 0);
    expect(resolveBindings(next).throttleUp).toEqual(['ShiftRight', 'PageUp', 'Equal']);
    const none = removeKey({}, 'gear', 0);
    expect(resolveBindings(none).gear).toEqual([]);
    expect(isCustomised(none, 'gear')).toBe(true);
  });

  it('resets one action or everything', () => {
    let overrides = assignKey({}, 'gear', 0, 'KeyL');
    overrides = assignKey(overrides, 'view', 0, 'KeyO');
    expect(anyCustomised(overrides)).toBe(true);
    overrides = resetAction(overrides, 'gear');
    expect(resolveBindings(overrides).gear).toEqual(DEFAULT_BINDINGS.gear);
    expect(isCustomised(overrides, 'view')).toBe(true);
    expect(resetAll()).toEqual({});
    expect(anyCustomised(resetAll())).toBe(false);
  });

  it('an override equal to the defaults does not count as customised', () => {
    expect(isCustomised({ gear: ['KeyG'] }, 'gear')).toBe(false);
    expect(isCustomised({ gear: ['KeyG', 'KeyL'] }, 'gear')).toBe(true);
  });
});

describe('describeConflicts', () => {
  it('has nothing to say about the defaults', () => {
    expect(describeConflicts(resolveBindings({}))).toEqual([]);
  });

  it('says which action responds when two one-shot actions share a key (as the key map does)', () => {
    // Bind F to the gear, then reset flaps: F comes back to "flaps down" while gear has it too.
    const overrides = resetAction(assignKey({}, 'gear', 0, 'KeyF'), 'flapsDown');
    const bindings = resolveBindings(overrides);
    const [notice] = describeConflicts(bindings);
    expect(notice.code).toBe('KeyF');
    expect(notice.actions).toEqual(['flapsDown', 'gear']);
    expect(notice.message).toBe(
      'F is set for Flaps down one notch and Landing gear. Only Flaps down one notch will respond: give Landing gear another key.',
    );
    // The engine's key map agrees: F drives only the first of the two.
    expect(buildKeyMap(bindings).get('KeyF')).toEqual(['flapsDown']);
  });

  it('says a held and a one-shot action on one key both respond', () => {
    const bindings = resolveBindings({ gear: ['KeyW'] });
    const [notice] = describeConflicts(bindings);
    expect(notice.message).toBe('W is set for Pitch down (nose down) and Landing gear: pressing it does both.');
    expect(buildKeyMap(bindings).get('KeyW')).toEqual(['pitchDown', 'gear']);
  });
});
