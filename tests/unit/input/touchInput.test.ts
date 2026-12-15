import { describe, expect, it } from 'vitest';
import { DirectInputMixer, type DirectAxes, type DirectWriter } from '@/engine/input/directInput';
import { TOUCH_SOURCE, TouchInput } from '@/engine/input/touch';
import { MIN_KEYBOARD_PX, keyboardInset } from '@/components/touch/keyboardInset';
import { throttleAtY } from '@/components/touch/throttleMath';
import { touchControlsShown, touchControlsWanted, type TouchScreenState } from '@/components/touch/visibility';

function recorder() {
  const writes: DirectAxes[] = [];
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
  return { writes, mixer: new DirectInputMixer(writer) };
}

describe('DirectInputMixer', () => {
  it('writes nothing while every device rests, so other writers keep their values', () => {
    const { writes, mixer } = recorder();
    mixer.set('touch', {});
    mixer.set('gamepad', {});
    mixer.apply();
    mixer.apply();
    expect(writes).toEqual([]);
  });

  it('writes the clamped sum while any device is deflected, then centres once', () => {
    const { writes, mixer } = recorder();
    mixer.set('touch', { pitch: 0.7, roll: -0.2, yaw: 0.5, brake: 1 });
    mixer.set('gamepad', { pitch: 0.6, roll: 0.1, trim: -1 });
    mixer.apply();
    expect(writes).toHaveLength(1);
    expect(writes[0].pitch).toBe(1);
    expect(writes[0].roll).toBeCloseTo(-0.1, 12);
    expect(writes[0]).toMatchObject({ yaw: 0.5, brake: 1, trim: -1 });
    mixer.apply();
    expect(writes).toHaveLength(2);
    mixer.set('touch', {});
    mixer.release('gamepad');
    mixer.apply();
    expect(writes[2]).toEqual({ pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 });
    mixer.apply();
    expect(writes).toHaveLength(3);
  });

  it('clamps each device and treats NaN as centred', () => {
    const { mixer } = recorder();
    mixer.set('a', { pitch: 5, brake: -2, roll: Number.NaN });
    expect(mixer.get('a')).toEqual({ pitch: 1, roll: 0, yaw: 0, brake: 0, trim: 0 });
    expect(mixer.get('unknown')).toEqual({ pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 });
    mixer.set('b', { brake: 0.8 });
    mixer.set('c', { brake: 0.7 });
    expect(mixer.total.brake).toBe(1);
  });
});

describe('TouchInput', () => {
  it('holds the stick where the finger is and springs back on release', () => {
    const { writes, mixer } = recorder();
    const touch = new TouchInput(mixer);
    touch.setStick(0.6, -0.3);
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)).toMatchObject({ pitch: 0.6, roll: -0.3 });
    expect(touch.state).toMatchObject({ stickHeld: true, pitch: 0.6, roll: -0.3 });
    touch.releaseStick();
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)).toEqual({ pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 });
    expect(touch.state.stickHeld).toBe(false);
  });

  it('Invert pitch flips the stick on its way to the aircraft; the state keeps the finger position', () => {
    const { writes, mixer } = recorder();
    const touch = new TouchInput(mixer);
    touch.setStick(0.6, -0.3);
    touch.setInvertPitch(true);
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)).toMatchObject({ pitch: -0.6, roll: -0.3 });
    expect(touch.state).toMatchObject({ pitch: 0.6, roll: -0.3 });
    expect(touch.pitchInverted).toBe(true);
    touch.setInvertPitch(false);
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)).toMatchObject({ pitch: 0.6, roll: -0.3 });
    expect(touch.pitchInverted).toBe(false);
  });

  it('clamps the stick and treats NaN as centred', () => {
    const touch = new TouchInput(recorder().mixer);
    touch.setStick(3, Number.NaN);
    expect(touch.state).toMatchObject({ pitch: 1, roll: 0 });
  });

  it('ramps the rudder in while a button is held and out after, like the keys', () => {
    const { mixer } = recorder();
    const touch = new TouchInput(mixer);
    touch.setRudder(1);
    touch.step(0.05);
    const early = touch.state.yaw;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.5);
    for (let i = 0; i < 240; i += 1) {
      touch.step(1 / 120);
    }
    expect(touch.state.yaw).toBeCloseTo(1, 3);
    expect(mixer.get(TOUCH_SOURCE).yaw).toBeCloseTo(1, 3);
    touch.setRudder(0);
    for (let i = 0; i < 240; i += 1) {
      touch.step(1 / 120);
    }
    expect(touch.state.yaw).toBe(0);
    touch.setRudder(-1);
    for (let i = 0; i < 240; i += 1) {
      touch.step(1 / 120);
    }
    expect(touch.state.yaw).toBeCloseTo(-1, 3);
  });

  it('brakes fully while the brake button is held', () => {
    const { mixer } = recorder();
    const touch = new TouchInput(mixer);
    touch.setBrake(true);
    touch.step(1 / 120);
    expect(mixer.get(TOUCH_SOURCE).brake).toBe(1);
    touch.setBrake(false);
    touch.step(1 / 120);
    expect(mixer.get(TOUCH_SOURCE).brake).toBe(0);
  });

  it('lets go of everything when disabled, and applies nothing until enabled again', () => {
    const { writes, mixer } = recorder();
    const touch = new TouchInput(mixer);
    touch.setStick(1, 1);
    touch.setRudder(1);
    touch.setBrake(true);
    touch.step(0.5);
    mixer.apply();
    touch.setEnabled(false);
    expect(touch.isEnabled).toBe(false);
    expect(touch.state).toEqual({ pitch: 0, roll: 0, rudderButton: 0, yaw: 0, brake: false, stickHeld: false });
    mixer.apply();
    expect(writes.at(-1)).toEqual({ pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 });
    touch.setStick(1, 0);
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)?.pitch).toBe(0);
    touch.setEnabled(true);
    touch.step(1 / 120);
    mixer.apply();
    expect(writes.at(-1)?.pitch).toBe(1);
  });
});

describe('on-screen controls visibility', () => {
  const flying: TouchScreenState = {
    choice: 'auto',
    coarsePointer: true,
    started: true,
    overlayOpen: false,
    mapOpen: false,
    teleportOpen: false,
    typing: false,
  };

  it('auto follows the pointer; always and never are what they say', () => {
    expect(touchControlsWanted('auto', true)).toBe(true);
    expect(touchControlsWanted('auto', false)).toBe(false);
    expect(touchControlsWanted('always', false)).toBe(true);
    expect(touchControlsWanted('never', true)).toBe(false);
  });

  it('shows while flying and steps aside for menus, the map, teleport and typing', () => {
    expect(touchControlsShown(flying)).toBe(true);
    expect(touchControlsShown({ ...flying, started: false })).toBe(false);
    expect(touchControlsShown({ ...flying, overlayOpen: true })).toBe(false);
    expect(touchControlsShown({ ...flying, mapOpen: true })).toBe(false);
    expect(touchControlsShown({ ...flying, teleportOpen: true })).toBe(false);
    expect(touchControlsShown({ ...flying, typing: true })).toBe(false);
    expect(touchControlsShown({ ...flying, coarsePointer: false })).toBe(false);
    expect(touchControlsShown({ ...flying, coarsePointer: false, choice: 'always' })).toBe(true);
  });
});

describe('throttle slider', () => {
  // A 200 px track from y = 100, the handle 40 px tall (20 px inset at each end).
  it('top is full power, bottom idle, linear between', () => {
    expect(throttleAtY(120, 100, 200, 20)).toBe(1);
    expect(throttleAtY(280, 100, 200, 20)).toBe(0);
    expect(throttleAtY(200, 100, 200, 20)).toBeCloseTo(0.5, 12);
    expect(throttleAtY(160, 100, 200, 20)).toBeCloseTo(0.75, 12);
  });

  it('stops at the ends and survives a collapsed track', () => {
    expect(throttleAtY(0, 100, 200, 20)).toBe(1);
    expect(throttleAtY(900, 100, 200, 20)).toBe(0);
    expect(throttleAtY(150, 100, 30, 20)).toBe(0);
    expect(throttleAtY(Number.NaN, 100, 200, 20)).toBe(0);
  });
});

describe('on-screen keyboard inset', () => {
  it('is how much of the game the keyboard hides', () => {
    // A 844 px tall phone, keyboard 336 px: the visible part is 508 px from the top.
    expect(keyboardInset(844, 0, 508)).toBe(336);
    // iOS also pans the visible part down the page.
    expect(keyboardInset(844, 40, 468)).toBe(336);
  });

  it('ignores the browser toolbars sliding in and out, and nonsense', () => {
    expect(keyboardInset(844, 0, 844)).toBe(0);
    expect(keyboardInset(844, 0, 844 - (MIN_KEYBOARD_PX - 1))).toBe(0);
    expect(keyboardInset(844, 0, 844 - MIN_KEYBOARD_PX)).toBe(MIN_KEYBOARD_PX);
    expect(keyboardInset(844, 0, 900)).toBe(0);
    expect(keyboardInset(Number.NaN, 0, 500)).toBe(0);
  });
});
