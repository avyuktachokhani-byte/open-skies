import { describe, expect, it } from 'vitest';
import { DirectInputMixer, type DirectWriter } from '@/engine/input/directInput';
import { GAMEPAD_SOURCE, GamepadInput, type GamepadDeps } from '@/engine/input/gamepad';
import { STANDARD_BUTTONS, type GamepadLike, type GamepadPressAction } from '@/engine/input/gamepadMapping';
import { DOUBLE_TAP_MS, THROTTLE_RATE_PER_S } from '@/engine/input/keyboard';

interface MutablePad {
  index: number;
  id: string;
  mapping: string;
  connected: boolean;
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
}

function makePad(index: number, id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', mapping = 'standard'): MutablePad {
  return {
    index,
    id,
    mapping,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
}

function setButton(pad: MutablePad, button: number, value: number): void {
  pad.buttons[button] = { pressed: value >= 0.5, value };
}

/** A GamepadInput wired to fakes: a slot list for pads, a recording controls object, a clock. */
function rig() {
  const slots: (MutablePad | null)[] = [null, null, null, null];
  const writes: { pitch: number; roll: number; yaw: number; brake: number; trim: number }[] = [];
  const writer: DirectWriter = {
    setStick: (pitch, roll) => writes.push({ pitch, roll, yaw: 0, brake: 0, trim: 0 }),
    setRudder: (yaw) => {
      writes[writes.length - 1].yaw = yaw;
    },
    setBrake: (brake) => {
      writes[writes.length - 1].brake = brake;
    },
    setTrim: (trim) => {
      writes[writes.length - 1].trim = trim;
    },
  };
  const mixer = new DirectInputMixer(writer);
  const controls = {
    throttle: 0.2,
    parkingBrake: false,
    adjustThrottle(delta: number) {
      this.throttle = Math.min(Math.max(this.throttle + delta, 0), 1);
    },
    setParkingBrake(on: boolean) {
      this.parkingBrake = on;
    },
  };
  const presses: GamepadPressAction[] = [];
  let clock = 1000;
  const deps: GamepadDeps = {
    mixer,
    controls,
    onPress: (action) => presses.push(action),
    source: () => slots as readonly (GamepadLike | null)[],
    now: () => clock,
  };
  const input = new GamepadInput(deps);
  /** One rendered frame then one physics step, as the Engine runs them. */
  const tick = (dt = 1 / 120) => {
    input.poll();
    input.step(dt);
    mixer.apply();
  };
  return {
    slots,
    writes,
    mixer,
    controls,
    presses,
    input,
    tick,
    advanceClock: (ms: number) => {
      clock += ms;
    },
    lastWrite: () => writes[writes.length - 1],
  };
}

describe('GamepadInput', () => {
  it('reports no support without the Gamepad API', () => {
    const input = new GamepadInput({
      mixer: new DirectInputMixer({ setStick() {}, setRudder() {}, setBrake() {}, setTrim() {} }),
      controls: { adjustThrottle() {}, parkingBrake: false, setParkingBrake() {} },
      onPress() {},
      source: null,
    });
    expect(input.status.getState()).toEqual({ supported: false, pads: [], enabled: true });
    input.poll();
    expect(input.active).toBe(false);
  });

  it('picks up a pad plugged in mid-flight and forgets it when unplugged (hot-plug)', () => {
    const r = rig();
    r.tick();
    expect(r.input.status.getState()).toMatchObject({ supported: true, pads: [] });
    r.slots[0] = makePad(0);
    r.tick();
    expect(r.input.status.getState().pads).toEqual([
      { index: 0, id: r.slots[0].id, name: 'Xbox Wireless Controller', standard: true },
    ]);
    r.slots[0].axes[1] = 1;
    r.tick();
    expect(r.lastWrite().pitch).toBeCloseTo(1, 12);
    // Unplugged while held back: the controls are centred, once.
    r.slots[0] = null;
    r.tick();
    expect(r.input.status.getState().pads).toEqual([]);
    expect(r.lastWrite()).toEqual({ pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 });
    const count = r.writes.length;
    r.tick();
    expect(r.writes).toHaveLength(count);
  });

  it('ignores a pad the browser reports as disconnected', () => {
    const r = rig();
    const pad = makePad(1);
    pad.connected = false;
    r.slots[1] = pad;
    r.tick();
    expect(r.input.status.getState().pads).toEqual([]);
  });

  it('adds two pads together and lists both', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    r.slots[2] = makePad(2, 'Logitech Extreme 3D (Vendor: 046d Product: c215)', '');
    r.slots[0].axes[0] = 0.5;
    r.slots[2].axes[0] = 0.5;
    r.tick();
    const pads = r.input.status.getState().pads;
    expect(pads.map((p) => [p.index, p.name, p.standard])).toEqual([
      [0, 'Xbox Wireless Controller', true],
      [2, 'Logitech Extreme 3D', false],
    ]);
    const one = r.input.current.roll / 2;
    expect(one).toBeGreaterThan(0);
    expect(r.lastWrite().roll).toBeCloseTo(one * 2, 12);
  });

  it('fires each button once per press, on the press', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    r.tick();
    setButton(r.slots[0], STANDARD_BUTTONS.a, 1);
    r.tick();
    r.tick();
    r.tick();
    expect(r.presses).toEqual(['gear']);
    setButton(r.slots[0], STANDARD_BUTTONS.a, 0);
    r.tick();
    setButton(r.slots[0], STANDARD_BUTTONS.a, 1);
    setButton(r.slots[0], STANDARD_BUTTONS.dpadDown, 1);
    r.tick();
    expect(r.presses).toEqual(['gear', 'gear', 'flapsDown']);
    expect(r.input.lastPressed).toBe('flapsDown');
  });

  it('moves the throttle at the key rate while the right stick is held, and leaves it there', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    r.slots[0].axes[3] = -1;
    for (let i = 0; i < 120; i += 1) {
      r.tick(1 / 120);
    }
    expect(r.controls.throttle).toBeCloseTo(0.2 + THROTTLE_RATE_PER_S, 6);
    r.slots[0].axes[3] = 0;
    for (let i = 0; i < 60; i += 1) {
      r.tick(1 / 120);
    }
    expect(r.controls.throttle).toBeCloseTo(0.2 + THROTTLE_RATE_PER_S, 6);
  });

  it('B: brakes while held, two quick presses set the parking brake, one press releases it', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    const pressB = (gapMs: number) => {
      r.advanceClock(gapMs);
      setButton(r.slots[0] as MutablePad, STANDARD_BUTTONS.b, 1);
      r.tick();
      expect(r.lastWrite().brake).toBe(1);
      setButton(r.slots[0] as MutablePad, STANDARD_BUTTONS.b, 0);
      r.tick();
      expect(r.lastWrite().brake).toBe(0);
    };
    pressB(0);
    expect(r.controls.parkingBrake).toBe(false);
    pressB(DOUBLE_TAP_MS + 50);
    expect(r.controls.parkingBrake).toBe(false);
    pressB(DOUBLE_TAP_MS - 50);
    expect(r.controls.parkingBrake).toBe(true);
    expect(r.input.lastPressed).toBe('brake');
    pressB(2000);
    expect(r.controls.parkingBrake).toBe(false);
    // The release press does not count as the first of a double press.
    pressB(100);
    expect(r.controls.parkingBrake).toBe(false);
  });

  it('while disabled (a menu is open): nothing reaches the aircraft, readings go on, held buttons do not fire later', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    r.slots[0].axes[1] = 1;
    r.tick();
    expect(r.lastWrite().pitch).toBeCloseTo(1, 12);

    r.input.setEnabled(false);
    expect(r.input.status.getState().enabled).toBe(false);
    r.mixer.apply();
    expect(r.lastWrite().pitch).toBe(0);
    const count = r.writes.length;
    setButton(r.slots[0], STANDARD_BUTTONS.start, 1);
    r.tick();
    expect(r.writes).toHaveLength(count);
    expect(r.presses).toEqual([]);
    expect(r.input.current.pitch).toBeCloseTo(1, 12);
    expect(r.input.current.held.has('pause')).toBe(true);

    // Start still held when the menu closes: no press.
    r.input.setEnabled(true);
    r.tick();
    expect(r.presses).toEqual([]);
    expect(r.lastWrite().pitch).toBeCloseTo(1, 12);
    setButton(r.slots[0], STANDARD_BUTTONS.start, 0);
    r.tick();
    setButton(r.slots[0], STANDARD_BUTTONS.start, 1);
    r.tick();
    expect(r.presses).toEqual(['pause']);
  });

  it('Invert pitch flips the stick (and what the settings meter shows) but not the trim buttons', () => {
    const r = rig();
    r.slots[0] = makePad(0);
    r.slots[0].axes[1] = 1; // pulled back
    setButton(r.slots[0], STANDARD_BUTTONS.rightBumper, 1); // trim nose up
    r.tick();
    expect(r.lastWrite().pitch).toBeCloseTo(1, 12);
    expect(r.lastWrite().trim).toBe(1);
    expect(r.input.appliedPitch).toBeCloseTo(1, 12);

    r.input.setInvertPitch(true);
    expect(r.input.pitchInverted).toBe(true);
    r.tick();
    expect(r.lastWrite().pitch).toBeCloseTo(-1, 12);
    expect(r.lastWrite().trim).toBe(1);
    expect(r.input.appliedPitch).toBeCloseTo(-1, 12);
    // The raw reading is unchanged.
    expect(r.input.current.pitch).toBeCloseTo(1, 12);

    // At rest it stays a plain 0, not -0.
    r.slots[0].axes[1] = 0;
    setButton(r.slots[0], STANDARD_BUTTONS.rightBumper, 0);
    r.tick();
    expect(Object.is(r.input.appliedPitch, -0)).toBe(false);
    expect(r.lastWrite().pitch).toBe(0);

    r.input.setInvertPitch(false);
    r.slots[0].axes[1] = -1; // pushed forward
    r.tick();
    expect(r.lastWrite().pitch).toBeCloseTo(-1, 12);
  });

  it('listens for connect and disconnect, and lets go when detached', () => {
    const r = rig();
    const listeners = new Map<string, () => void>();
    const target = {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    } as unknown as Window;
    const detach = r.input.attach(target);
    expect([...listeners.keys()].sort()).toEqual(['gamepadconnected', 'gamepaddisconnected']);
    r.slots[3] = makePad(3);
    listeners.get('gamepadconnected')?.();
    expect(r.input.status.getState().pads.map((p) => p.index)).toEqual([3]);
    r.mixer.set(GAMEPAD_SOURCE, { roll: 1 });
    detach();
    expect(listeners.size).toBe(0);
    expect(r.mixer.get(GAMEPAD_SOURCE).roll).toBe(0);
  });
});
