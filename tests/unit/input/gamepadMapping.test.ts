import { describe, expect, it } from 'vitest';
import {
  GAMEPAD_LAYOUT,
  IDLE_READING,
  PRESS_BUTTONS,
  STANDARD_BUTTONS,
  combineReadings,
  controllerName,
  isActive,
  newPresses,
  readPad,
  type GamepadButtonLike,
  type GamepadLike,
  type GamepadPressAction,
} from '@/engine/input/gamepadMapping';

interface FakePadOptions {
  mapping?: string;
  axes?: number[];
  /** Button number → value (0..1); pressed is set from value >= 0.5 unless given in `pressed`. */
  buttons?: Record<number, number>;
  pressed?: Record<number, boolean>;
}

/** A plain object shaped like the browser's Gamepad. */
function fakePad({ mapping = 'standard', axes = [0, 0, 0, 0], buttons = {}, pressed = {} }: FakePadOptions = {}): GamepadLike {
  const list: GamepadButtonLike[] = Array.from({ length: 17 }, (_, i) => {
    const value = buttons[i] ?? 0;
    return { value, pressed: pressed[i] ?? value >= 0.5 };
  });
  return { index: 0, id: 'Test pad (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', mapping, connected: true, axes, buttons: list };
}

describe('readPad, standard layout', () => {
  it('is idle at rest', () => {
    expect(readPad(fakePad())).toEqual({ ...IDLE_READING, held: new Set() });
    expect(isActive(readPad(fakePad()))).toBe(false);
  });

  it('left stick: pulled back (axis 1 positive) is nose up, right is roll right', () => {
    const back = readPad(fakePad({ axes: [0, 1, 0, 0] }));
    expect(back.pitch).toBeCloseTo(1, 12);
    expect(back.roll).toBe(0);
    const forwardLeft = readPad(fakePad({ axes: [-0.7, -0.7, 0, 0] }));
    expect(forwardLeft.pitch).toBeLessThan(0);
    expect(forwardLeft.roll).toBeLessThan(0);
    expect(isActive(back)).toBe(true);
  });

  it('a drifting stick stays centred', () => {
    const reading = readPad(fakePad({ axes: [0.1, -0.08, 0.05, 0.2] }));
    expect(reading.pitch).toBe(0);
    expect(reading.roll).toBe(0);
    expect(reading.throttleRate).toBe(0);
    expect(Object.is(reading.pitch, -0)).toBe(false);
  });

  it('triggers are the rudder: right trigger nose right, analogue, both cancel', () => {
    expect(readPad(fakePad({ buttons: { [STANDARD_BUTTONS.rightTrigger]: 1 } })).yaw).toBeCloseTo(1, 12);
    expect(readPad(fakePad({ buttons: { [STANDARD_BUTTONS.leftTrigger]: 1 } })).yaw).toBeCloseTo(-1, 12);
    expect(
      readPad(fakePad({ buttons: { [STANDARD_BUTTONS.leftTrigger]: 1, [STANDARD_BUTTONS.rightTrigger]: 1 } })).yaw,
    ).toBe(0);
    const half = readPad(fakePad({ buttons: { [STANDARD_BUTTONS.leftTrigger]: 0.5 } })).yaw;
    expect(half).toBeLessThan(-0.4);
    expect(half).toBeGreaterThan(-0.6);
  });

  it('a half-pulled trigger that the browser marks "pressed" still reads half', () => {
    const reading = readPad(
      fakePad({ buttons: { [STANDARD_BUTTONS.rightTrigger]: 0.3 }, pressed: { [STANDARD_BUTTONS.rightTrigger]: true } }),
    );
    expect(reading.yaw).toBeGreaterThan(0.2);
    expect(reading.yaw).toBeLessThan(0.3);
  });

  it('a digital button reported as pressed with value 0 counts as pressed', () => {
    const reading = readPad(fakePad({ pressed: { [STANDARD_BUTTONS.a]: true, [STANDARD_BUTTONS.b]: true } }));
    expect(reading.held.has('gear')).toBe(true);
    expect(reading.brake).toBe(true);
  });

  it('right stick up (axis 3 negative) asks for more throttle, down for less', () => {
    expect(readPad(fakePad({ axes: [0, 0, 0, -1] })).throttleRate).toBeCloseTo(1, 12);
    expect(readPad(fakePad({ axes: [0, 0, 0, 1] })).throttleRate).toBeCloseTo(-1, 12);
    const partial = readPad(fakePad({ axes: [0, 0, 0, -0.6] })).throttleRate;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(0.6);
    // The right stick's horizontal axis does nothing.
    expect(isActive(readPad(fakePad({ axes: [0, 0, 1, 0] })))).toBe(false);
  });

  it('bumpers trim, B brakes, and each press button maps to its action', () => {
    expect(readPad(fakePad({ buttons: { [STANDARD_BUTTONS.rightBumper]: 1 } })).trim).toBe(1);
    expect(readPad(fakePad({ buttons: { [STANDARD_BUTTONS.leftBumper]: 1 } })).trim).toBe(-1);
    expect(readPad(fakePad({ buttons: { [STANDARD_BUTTONS.b]: 1 } })).brake).toBe(true);
    const expected: Record<number, GamepadPressAction> = {
      [STANDARD_BUTTONS.a]: 'gear',
      [STANDARD_BUTTONS.x]: 'spoilers',
      [STANDARD_BUTTONS.y]: 'view',
      [STANDARD_BUTTONS.dpadDown]: 'flapsDown',
      [STANDARD_BUTTONS.dpadUp]: 'flapsUp',
      [STANDARD_BUTTONS.back]: 'map',
      [STANDARD_BUTTONS.start]: 'pause',
    };
    expect(PRESS_BUTTONS).toHaveLength(Object.keys(expected).length);
    for (const [button, action] of Object.entries(expected)) {
      expect([...readPad(fakePad({ buttons: { [Number(button)]: 1 } })).held]).toEqual([action]);
    }
  });

  it('survives short button and axis lists and NaN values', () => {
    const pad: GamepadLike = { index: 0, id: 'x', mapping: 'standard', connected: true, axes: [Number.NaN], buttons: [] };
    expect(readPad(pad)).toEqual({ ...IDLE_READING, held: new Set() });
  });
});

describe('readPad, unknown layout', () => {
  it('uses only the first two axes as pitch and roll; buttons are ignored', () => {
    const reading = readPad(
      fakePad({ mapping: '', axes: [1, -1, 1, -1], buttons: { 0: 1, 1: 1, 6: 1, 7: 0.3, 9: 1 } }),
    );
    expect(reading.roll).toBeGreaterThan(0.6);
    expect(reading.pitch).toBeLessThan(-0.6);
    expect(reading.yaw).toBe(0);
    expect(reading.throttleRate).toBe(0);
    expect(reading.brake).toBe(false);
    expect(reading.held.size).toBe(0);
  });
});

describe('several controllers', () => {
  it('adds deflections, clamps, and combines buttons', () => {
    const a = readPad(fakePad({ axes: [0.5, 0.9, 0, 0], buttons: { [STANDARD_BUTTONS.a]: 1 } }));
    const b = readPad(fakePad({ axes: [0.5, 0.9, 0, 0], buttons: { [STANDARD_BUTTONS.b]: 1 } }));
    const both = combineReadings([a, b]);
    expect(both.roll).toBeCloseTo(a.roll * 2, 12);
    expect(both.pitch).toBe(1);
    expect(both.brake).toBe(true);
    expect([...both.held]).toEqual(['gear']);
    expect(combineReadings([a])).toBe(a);
  });

  it('a resting pad does not cancel another', () => {
    const moving = readPad(fakePad({ axes: [-1, 0, 0, 0] }));
    expect(combineReadings([moving, readPad(fakePad())]).roll).toBeCloseTo(moving.roll, 12);
  });
});

describe('presses', () => {
  it('reports only actions that were not held before', () => {
    const before = new Set<GamepadPressAction>(['gear']);
    const now = new Set<GamepadPressAction>(['gear', 'view']);
    expect(newPresses(before, now)).toEqual(['view']);
    expect(newPresses(now, before)).toEqual([]);
    expect(newPresses(new Set(), new Set())).toEqual([]);
  });
});

describe('controller names', () => {
  it('shortens what Chrome, Firefox and Safari report', () => {
    expect(controllerName('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe(
      'Xbox Wireless Controller',
    );
    expect(controllerName('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe(
      'DualSense Wireless Controller',
    );
    expect(controllerName('Logitech Extreme 3D (Vendor: 046d Product: c215)')).toBe('Logitech Extreme 3D');
    expect(controllerName('045e-0b13-Xbox Wireless Controller')).toBe('Xbox Wireless Controller');
    expect(controllerName('Pro Controller')).toBe('Pro Controller');
    expect(controllerName('   ')).toBe('Game controller');
    expect(controllerName('x'.repeat(200))).toHaveLength(60);
  });
});

describe('layout for the help screens', () => {
  it('lists every control once', () => {
    const controls = GAMEPAD_LAYOUT.map((row) => row.control);
    expect(new Set(controls).size).toBe(controls.length);
    expect(controls).toContain('Left / right trigger');
    for (const row of GAMEPAD_LAYOUT) {
      expect(row.action.length).toBeGreaterThan(2);
    }
  });
});
