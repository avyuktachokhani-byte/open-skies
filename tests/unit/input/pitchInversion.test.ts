/**
 * Settings > Controls > Invert pitch goes through the engine's settings path
 * (Engine.applySettings and the Engine's start, both via applyInvertPitch) to all three pitch
 * inputs: the pitch keys, the game controllers' sticks and the on-screen stick, wired as the
 * Engine wires them (keyboard on ControlState; touch and gamepad through one DirectInputMixer).
 */
import { describe, expect, it } from 'vitest';
import { ControlState } from '@/engine/input/controls';
import { DirectInputMixer } from '@/engine/input/directInput';
import { GamepadInput } from '@/engine/input/gamepad';
import type { GamepadLike } from '@/engine/input/gamepadMapping';
import { KeyboardInput, type KeyEventLike } from '@/engine/input/keyboard';
import { applyInvertPitch } from '@/engine/input/pitchInversion';
import { TouchInput } from '@/engine/input/touch';

const DT = 1 / 120;

function key(code: string): KeyEventLike {
  return { code, timeStamp: 0 };
}

/** The three devices on one ControlState, as Engine's constructor builds them. */
function devices() {
  const controls = new ControlState();
  controls.configure({ flapDetents: 4, gearRetractable: true, hasSpoilers: true });
  const keyboard = new KeyboardInput(controls, () => {});
  const mixer = new DirectInputMixer(controls);
  const touch = new TouchInput(mixer);
  const pad = {
    index: 0,
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  const gamepad = new GamepadInput({
    mixer,
    controls,
    onPress: () => {},
    source: () => [pad, null, null, null] as readonly (GamepadLike | null)[],
    now: () => 1000,
  });
  const context = { iasMs: 50, referenceSpeedMs: 40, handlingMode: 'assisted' } as const;
  /** Frames and physics steps in the Engine's order: poll per frame; keys, touch, pads, mixer per step. */
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / DT; i++) {
      gamepad.poll();
      keyboard.update(DT, context);
      touch.step(DT);
      gamepad.step(DT);
      mixer.apply();
    }
  };
  /** Holds one device for 1.5 s of simulated time and returns the pitch the aircraft gets. */
  const pitchFrom = (device: 'keys' | 'pad' | 'touch'): number => {
    if (device === 'keys') keyboard.handleKeyDown(key('KeyS'));
    if (device === 'pad') pad.axes[1] = 1;
    if (device === 'touch') touch.setStick(1, 0);
    run(1.5);
    const pitch = controls.pitch;
    keyboard.handleKeyUp(key('KeyS'));
    pad.axes[1] = 0;
    touch.setStick(0, 0);
    run(2);
    return pitch;
  };
  return { keyboard, gamepad, touch, pitchFrom };
}

describe('Invert pitch (engine settings path)', () => {
  it('flips the pitch keys, the controller stick and the on-screen stick together, and back', () => {
    const d = devices();
    // Default: S, the stick pulled back (axis +1) and the on-screen stick pulled down raise the nose.
    expect(d.pitchFrom('keys')).toBeCloseTo(1, 6);
    expect(d.pitchFrom('pad')).toBeCloseTo(1, 6);
    expect(d.pitchFrom('touch')).toBeCloseTo(1, 6);

    applyInvertPitch([d.keyboard, d.gamepad, d.touch], true);
    expect(d.gamepad.pitchInverted).toBe(true);
    expect(d.touch.pitchInverted).toBe(true);
    expect(d.pitchFrom('keys')).toBeCloseTo(-1, 6);
    expect(d.pitchFrom('pad')).toBeCloseTo(-1, 6);
    expect(d.pitchFrom('touch')).toBeCloseTo(-1, 6);

    applyInvertPitch([d.keyboard, d.gamepad, d.touch], false);
    expect(d.pitchFrom('keys')).toBeCloseTo(1, 6);
    expect(d.pitchFrom('pad')).toBeCloseTo(1, 6);
    expect(d.pitchFrom('touch')).toBeCloseTo(1, 6);
  });
});
