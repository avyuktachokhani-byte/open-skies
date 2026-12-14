import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BINDINGS,
  INPUT_ACTIONS,
  buildKeyMap,
  describeKey,
  findConflicts,
  rebind,
  resolveBindings,
  sanitizeOverrides,
  type PressAction,
} from '@/engine/input/bindings';
import { ControlState, createControlInput } from '@/engine/input/controls';
import { DOUBLE_TAP_MS, KeyboardInput, THROTTLE_RATE_PER_S, isTypingTarget, type KeyEventLike } from '@/engine/input/keyboard';
import { AxisSmoother, PITCH_SMOOTHING, ROLL_SMOOTHING, speedAuthority } from '@/engine/input/smoothing';

const DT = 1 / 120;

function run(seconds: number, step: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i += 1) {
    step();
  }
}

describe('bindings', () => {
  it('binds every action by default, with no key claimed twice', () => {
    for (const action of INPUT_ACTIONS) {
      expect(DEFAULT_BINDINGS[action].length).toBeGreaterThan(0);
    }
    expect(findConflicts(DEFAULT_BINDINGS)).toEqual([]);
  });

  it('uses the documented defaults (W nose down, S nose up, Shift/Ctrl and secondary throttle keys)', () => {
    expect(DEFAULT_BINDINGS.pitchDown).toEqual(['KeyW']);
    expect(DEFAULT_BINDINGS.pitchUp).toEqual(['KeyS']);
    expect(DEFAULT_BINDINGS.throttleUp).toEqual(expect.arrayContaining(['ShiftLeft', 'ShiftRight', 'PageUp', 'Equal']));
    expect(DEFAULT_BINDINGS.throttleDown).toEqual(
      expect.arrayContaining(['ControlLeft', 'ControlRight', 'PageDown', 'Minus']),
    );
    const press: Partial<Record<PressAction, string>> = {
      flapsDown: 'KeyF',
      flapsUp: 'KeyV',
      gear: 'KeyG',
      spoilers: 'KeyX',
      view: 'KeyC',
      map: 'KeyM',
      teleport: 'KeyT',
      pause: 'KeyP',
      reset: 'KeyR',
    };
    for (const [action, code] of Object.entries(press)) {
      expect(DEFAULT_BINDINGS[action as PressAction]).toContain(code);
    }
  });

  it('overrides whole actions and keeps the rest at their defaults', () => {
    const resolved = resolveBindings({ gear: ['KeyL'], brake: [] });
    expect(resolved.gear).toEqual(['KeyL']);
    expect(resolved.brake).toEqual([]);
    expect(resolved.pitchUp).toEqual(DEFAULT_BINDINGS.pitchUp);
  });

  it('rebinding takes the key away from its previous action', () => {
    const overrides = rebind({}, 'gear', 0, 'KeyF');
    const resolved = resolveBindings(overrides);
    expect(resolved.gear).toEqual(['KeyF']);
    expect(resolved.flapsDown).toEqual([]);
    expect(findConflicts(resolved)).toEqual([]);
  });

  it('adds a secondary key in a free slot', () => {
    const resolved = resolveBindings(rebind({}, 'pitchUp', 1, 'ArrowDown'));
    expect(resolved.pitchUp).toEqual(['KeyS', 'ArrowDown']);
  });

  it('sanitises stored overrides', () => {
    expect(
      sanitizeOverrides({ gear: ['KeyL', 'KeyL', '', 'not a code', 3], nonsense: ['KeyQ'], pause: 'KeyP' }),
    ).toEqual({ gear: ['KeyL'] });
    expect(sanitizeOverrides(null)).toEqual({});
    expect(sanitizeOverrides({ reset: ['KeyA', 'KeyB', 'KeyC', 'KeyD', 'KeyE'] }).reset).toHaveLength(4);
  });

  it('lets one key drive at most one hold and one press action', () => {
    const map = buildKeyMap(resolveBindings({ flapsDown: ['KeyW'], gear: ['KeyW'] }));
    expect(map.get('KeyW')).toEqual(['pitchDown', 'flapsDown']);
  });

  it('names keys for people', () => {
    expect(describeKey('KeyW')).toBe('W');
    expect(describeKey('Digit7')).toBe('7');
    expect(describeKey('ShiftLeft')).toBe('Left Shift');
    expect(describeKey('Equal')).toBe('=');
    expect(describeKey('F3')).toBe('F3');
  });
});

describe('axis smoothing', () => {
  it('a short tap gives a small deflection, a long press reaches full deflection', () => {
    const tap = new AxisSmoother(PITCH_SMOOTHING);
    run(0.1, () => tap.update(DT, 1));
    expect(tap.value).toBeGreaterThan(0.05);
    expect(tap.value).toBeLessThan(0.2);

    const hold = new AxisSmoother(PITCH_SMOOTHING);
    run(1.5, () => hold.update(DT, 1));
    expect(hold.value).toBe(1);
  });

  it('ramps in faster as the deflection grows (a nudge first, then authority)', () => {
    const axis = new AxisSmoother(ROLL_SMOOTHING);
    run(0.1, () => axis.update(DT, -1));
    const first = Math.abs(axis.value);
    run(0.1, () => axis.update(DT, -1));
    const second = Math.abs(axis.value) - first;
    expect(axis.value).toBeLessThan(0);
    expect(second).toBeGreaterThan(first);
  });

  it('returns to centre quickly after release, without overshoot', () => {
    const axis = new AxisSmoother(PITCH_SMOOTHING);
    run(1.5, () => axis.update(DT, 1));
    const values: number[] = [];
    run(0.3, () => values.push(axis.update(DT, 0)));
    expect(axis.value).toBe(0);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  });

  it('unwinds the opposite deflection first on reversal', () => {
    const axis = new AxisSmoother(PITCH_SMOOTHING);
    run(1.5, () => axis.update(DT, 1));
    axis.update(DT, -1);
    expect(axis.value).toBeGreaterThan(0.9);
    run(0.5, () => axis.update(DT, -1));
    expect(axis.value).toBeLessThan(0);
  });

  it('limits deflection at high speed (realistic handling), never below the floor', () => {
    expect(speedAuthority(40, 60, PITCH_SMOOTHING)).toBe(1);
    const cruise = speedAuthority(120, 60, PITCH_SMOOTHING);
    expect(cruise).toBeLessThan(0.4);
    expect(cruise).toBeGreaterThanOrEqual(PITCH_SMOOTHING.minAuthority);
    expect(speedAuthority(10_000, 60, PITCH_SMOOTHING)).toBe(PITCH_SMOOTHING.minAuthority);

    const axis = new AxisSmoother(PITCH_SMOOTHING);
    run(2, () => axis.update(DT, 1, cruise));
    expect(axis.value).toBeCloseTo(cruise, 6);
    // The aircraft speeds up while the key is held: the deflection eases down to the new limit.
    axis.update(DT, 1, 0.25);
    expect(axis.value).toBeGreaterThan(0.25);
    run(0.5, () => axis.update(DT, 1, 0.25));
    expect(axis.value).toBeCloseTo(0.25, 6);
  });
});

describe('control state', () => {
  it('adds keyboard and direct stick inputs and clamps them', () => {
    const controls = new ControlState();
    controls.setKeyboardAxes(0.8, -0.2, 0);
    controls.setStick(0.5, -0.9);
    expect(controls.pitch).toBe(1);
    expect(controls.roll).toBe(-1);
    controls.setStick(Number.NaN, 0);
    expect(controls.pitch).toBeCloseTo(0.8);
  });

  it('keeps levers inside what the aircraft has', () => {
    const controls = new ControlState();
    controls.configure({ flapDetents: 4, gearRetractable: false, hasSpoilers: false });
    controls.stepFlaps(10);
    expect(controls.flapIndex).toBe(3);
    controls.stepFlaps(-10);
    expect(controls.flapIndex).toBe(0);
    controls.setGear(false);
    expect(controls.gearDown).toBe(true);
    controls.toggleSpoilers();
    expect(controls.spoiler).toBe(0);

    controls.configure({ flapDetents: 6, gearRetractable: true, hasSpoilers: true });
    controls.toggleGear();
    expect(controls.gearDown).toBe(false);
    controls.toggleSpoilers();
    expect(controls.spoiler).toBe(1);
    controls.setFlapIndex(5);
    controls.configure({ flapDetents: 3, gearRetractable: true, hasSpoilers: true });
    expect(controls.flapIndex).toBe(2);
  });

  it('applies full brakes while the parking brake is set', () => {
    const controls = new ControlState();
    controls.setParkingBrake(true);
    expect(controls.brake).toBe(1);
    controls.setParkingBrake(false);
    controls.setBrake(0.3);
    expect(controls.brake).toBeCloseTo(0.3);
  });

  it('adopts a reset and centres everything', () => {
    const controls = new ControlState();
    controls.configure({ flapDetents: 4, gearRetractable: true, hasSpoilers: true });
    controls.setStick(0.4, 0.4);
    controls.setSpoiler(1);
    controls.adopt({ throttle: 0.62, flapIndex: 1, gearDown: false }, false);
    const input = controls.toInput(createControlInput());
    expect(input).toEqual({
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttle: 0.62,
      brake: 0,
      flapIndex: 1,
      gearDown: false,
      spoiler: 0,
      pitchTrim: 0,
    });
  });
});

function key(code: string, timeStamp = 0, extra: Partial<KeyEventLike> = {}): KeyEventLike {
  return { code, timeStamp, ...extra };
}

function setup(handling: 'assisted' | 'realistic' = 'assisted') {
  const controls = new ControlState();
  controls.configure({ flapDetents: 4, gearRetractable: true, hasSpoilers: true });
  const presses: PressAction[] = [];
  const keyboard = new KeyboardInput(controls, (action) => presses.push(action));
  const context = { iasMs: 50, referenceSpeedMs: 40, handlingMode: handling } as const;
  const step = (seconds: number) => run(seconds, () => keyboard.update(DT, context));
  return { controls, keyboard, presses, step };
}

describe('keyboard', () => {
  it('W pushes the nose down and S pulls it up; invert pitch swaps them', () => {
    const { controls, keyboard, step } = setup();
    keyboard.handleKeyDown(key('KeyS'));
    step(1.5);
    expect(controls.pitch).toBe(1);
    keyboard.handleKeyUp(key('KeyS'));
    keyboard.handleKeyDown(key('KeyW'));
    step(1.5);
    expect(controls.pitch).toBe(-1);

    keyboard.handleKeyUp(key('KeyW'));
    keyboard.setInvertPitch(true);
    step(1);
    keyboard.handleKeyDown(key('KeyW'));
    step(1.5);
    expect(controls.pitch).toBe(1);
  });

  it('A/D roll and Q/E yaw', () => {
    const { controls, keyboard, step } = setup();
    keyboard.handleKeyDown(key('KeyD'));
    keyboard.handleKeyDown(key('KeyQ'));
    step(1.5);
    expect(controls.roll).toBe(1);
    expect(controls.yaw).toBe(-1);
  });

  it('throttle keys move the lever at a fixed rate while held', () => {
    const { controls, keyboard, step } = setup();
    keyboard.handleKeyDown(key('ShiftLeft'));
    step(1);
    expect(controls.throttle).toBeCloseTo(THROTTLE_RATE_PER_S, 2);
    keyboard.handleKeyUp(key('ShiftLeft'));
    step(1);
    expect(controls.throttle).toBeCloseTo(THROTTLE_RATE_PER_S, 2);
    keyboard.handleKeyDown(key('PageDown'));
    step(5);
    expect(controls.throttle).toBe(0);
  });

  it('Ctrl is throttle down, and Ctrl+letter does not fire one-shot actions', () => {
    const { controls, keyboard, presses, step } = setup();
    controls.setThrottle(1);
    expect(keyboard.handleKeyDown(key('ControlLeft', 0, { ctrlKey: true }))).toBe(true);
    expect(keyboard.handleKeyDown(key('KeyR', 0, { ctrlKey: true }))).toBe(false);
    step(1);
    expect(controls.throttle).toBeCloseTo(1 - THROTTLE_RATE_PER_S, 2);
    expect(presses).toEqual([]);
  });

  it('fires press actions once per press, not on auto-repeat', () => {
    const { keyboard, presses } = setup();
    keyboard.handleKeyDown(key('KeyG'));
    keyboard.handleKeyDown(key('KeyG', 30, { repeat: true }));
    keyboard.handleKeyUp(key('KeyG'));
    keyboard.handleKeyDown(key('KeyF'));
    keyboard.handleKeyDown(key('KeyV'));
    keyboard.handleKeyDown(key('KeyC'));
    keyboard.handleKeyDown(key('KeyP'));
    keyboard.handleKeyDown(key('KeyR'));
    keyboard.handleKeyDown(key('KeyX'));
    keyboard.handleKeyDown(key('KeyM'));
    keyboard.handleKeyDown(key('KeyT'));
    expect(presses).toEqual(['gear', 'flapsDown', 'flapsUp', 'view', 'pause', 'reset', 'spoilers', 'map', 'teleport']);
  });

  it('B brakes while held; a double tap sets the parking brake and a tap releases it', () => {
    const { controls, keyboard, step } = setup();
    keyboard.handleKeyDown(key('KeyB', 1000));
    step(0.1);
    expect(controls.brake).toBe(1);
    keyboard.handleKeyUp(key('KeyB', 1100));
    step(0.1);
    expect(controls.brake).toBe(0);
    expect(controls.parkingBrake).toBe(false);

    keyboard.handleKeyDown(key('KeyB', 1000 + DOUBLE_TAP_MS - 50));
    keyboard.handleKeyUp(key('KeyB', 1000 + DOUBLE_TAP_MS - 20));
    expect(controls.parkingBrake).toBe(true);
    step(0.1);
    expect(controls.brake).toBe(1);

    keyboard.handleKeyDown(key('KeyB', 5000));
    keyboard.handleKeyUp(key('KeyB', 5050));
    step(0.1);
    expect(controls.parkingBrake).toBe(false);
    expect(controls.brake).toBe(0);
  });

  it('ignores keys typed into text fields, and with Alt or Meta held', () => {
    const { keyboard, presses } = setup();
    expect(keyboard.handleKeyDown(key('KeyG', 0, { target: { tagName: 'INPUT', type: 'text' } }))).toBe(false);
    expect(keyboard.handleKeyDown(key('KeyG', 0, { target: { tagName: 'TEXTAREA' } }))).toBe(false);
    expect(keyboard.handleKeyDown(key('KeyG', 0, { target: { tagName: 'DIV', isContentEditable: true } }))).toBe(false);
    expect(keyboard.handleKeyDown(key('KeyG', 0, { altKey: true }))).toBe(false);
    expect(keyboard.handleKeyDown(key('KeyG', 0, { metaKey: true }))).toBe(false);
    expect(presses).toEqual([]);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'range' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
  });

  it('releases every key when focus is lost', () => {
    const { controls, keyboard, step } = setup();
    keyboard.handleKeyDown(key('KeyS'));
    keyboard.handleKeyDown(key('KeyB'));
    keyboard.handleKeyDown(key('ShiftLeft'));
    step(1);
    keyboard.releaseAll();
    const throttle = controls.throttle;
    expect(controls.pitch).toBe(0);
    expect(controls.brake).toBe(0);
    step(1);
    expect(controls.throttle).toBe(throttle);
    expect(controls.pitch).toBe(0);
  });

  it('honours rebound keys', () => {
    const { keyboard, presses } = setup();
    keyboard.setBindings({ gear: ['KeyL'] });
    keyboard.handleKeyDown(key('KeyG'));
    keyboard.handleKeyDown(key('KeyL'));
    expect(presses).toEqual(['gear']);
  });

  it('limits keyboard pitch at speed with realistic handling only', () => {
    const realistic = setup('realistic');
    realistic.keyboard.update(DT, { iasMs: 120, referenceSpeedMs: 40, handlingMode: 'realistic' });
    realistic.keyboard.handleKeyDown(key('KeyS'));
    run(2, () => realistic.keyboard.update(DT, { iasMs: 120, referenceSpeedMs: 40, handlingMode: 'realistic' }));
    expect(realistic.controls.pitch).toBeLessThan(0.5);
    expect(realistic.controls.pitch).toBeGreaterThan(0.1);

    const assisted = setup('assisted');
    assisted.keyboard.handleKeyDown(key('KeyS'));
    run(2, () => assisted.keyboard.update(DT, { iasMs: 120, referenceSpeedMs: 40, handlingMode: 'assisted' }));
    expect(assisted.controls.pitch).toBe(1);
  });
});
