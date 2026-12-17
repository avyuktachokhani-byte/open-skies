/**
 * The throttle's MIL detent (design.md 3.5): with a detent set, a stroke of the keyboard or
 * gamepad that reaches MIL stops there; the afterburner (or the way back below MIL) takes a new
 * stroke. A step in which nothing moved the lever ends the stroke. `setThrottle` stays absolute.
 */

import { describe, expect, it } from 'vitest';
import { ControlState, createControlInput } from '@/engine/input/controls';
import { THROTTLE_RATE_PER_S } from '@/engine/input/keyboard';
import { throttleText } from '@/components/hud/hudModel';
import { gateThrottle, throttleGate, throttleHandleText, throttleValueText } from '@/components/touch/throttleMath';

const DT = 1 / 120;
const DETENT = 0.77;

function controls(detent: number | null = DETENT): ControlState {
  const c = new ControlState();
  c.configure({ flapDetents: 3, gearRetractable: true, hasSpoilers: true, throttleDetent: detent });
  return c;
}

/** One physics step: the input layer moves the lever (or not), then the flight system reads it. */
function step(c: ControlState, rate: number): number {
  if (rate !== 0) c.adjustThrottle(rate * THROTTLE_RATE_PER_S * DT);
  return c.toInput(createControlInput()).throttle;
}

function hold(c: ControlState, rate: number, seconds: number): number {
  let lever = c.throttle;
  for (let i = 0; i < Math.round(seconds / DT); i++) lever = step(c, rate);
  return lever;
}

describe('throttle detent (keyboard and gamepad strokes)', () => {
  it('a hold from idle stops at MIL, however long it lasts', () => {
    const c = controls();
    expect(hold(c, 1, 10)).toBe(DETENT);
  });

  it('releasing (one step without a move) and holding again goes into the afterburner, up to full', () => {
    const c = controls();
    hold(c, 1, 10);
    step(c, 0);
    expect(hold(c, 1, 0.2)).toBeGreaterThan(DETENT);
    expect(hold(c, 1, 10)).toBe(1);
  });

  it('a down stroke from the afterburner stops at MIL; a new one goes below', () => {
    const c = controls();
    c.setThrottle(1);
    expect(hold(c, -1, 10)).toBe(DETENT);
    step(c, 0);
    expect(hold(c, -1, 10)).toBe(0);
  });

  it('a stroke that starts exactly at MIL passes it, in either direction', () => {
    const up = controls();
    up.setThrottle(DETENT);
    expect(hold(up, 1, 0.1)).toBeGreaterThan(DETENT);
    const down = controls();
    down.setThrottle(DETENT);
    expect(hold(down, -1, 0.1)).toBeLessThan(DETENT);
  });

  it('reversing direction starts a new stroke at once', () => {
    const c = controls();
    hold(c, 1, 10);
    // Back down from MIL without a pause, then up again without a pause: stops at MIL again.
    expect(hold(c, -1, 0.2)).toBeLessThan(DETENT);
    expect(hold(c, 1, 10)).toBe(DETENT);
  });

  it('gamepad rates behave the same (partial deflection)', () => {
    const c = controls();
    expect(hold(c, 0.3, 30)).toBe(DETENT);
    step(c, 0);
    expect(hold(c, 0.3, 30)).toBe(1);
  });

  it('setThrottle is absolute and ungated, and resets the stroke', () => {
    const c = controls();
    c.setThrottle(0.95);
    expect(c.throttle).toBe(0.95);
    c.setThrottle(0.2);
    expect(c.throttle).toBe(0.2);
    hold(c, 1, 10);
    expect(c.throttle).toBe(DETENT);
    // A set in the middle of a blocked stroke clears it: the hold continues from there.
    c.setThrottle(0.9);
    expect(hold(c, 1, 0.1)).toBeGreaterThan(0.9);
  });

  it('adopt (spawn) resets the stroke', () => {
    const c = controls();
    hold(c, 1, 10);
    c.adopt({ throttle: DETENT, flapIndex: 0, gearDown: true }, false);
    expect(hold(c, 1, 0.1)).toBeGreaterThan(DETENT);
  });

  it('ignores zero and non-finite moves', () => {
    const c = controls();
    c.setThrottle(0.5);
    c.adjustThrottle(Number.NaN);
    c.adjustThrottle(Number.POSITIVE_INFINITY);
    c.adjustThrottle(0);
    expect(c.throttle).toBe(0.5);
  });
});

describe('throttle without a detent (civil types)', () => {
  it('moves straight through, exactly as before', () => {
    for (const detent of [null, undefined]) {
      const c = new ControlState();
      c.configure({ flapDetents: 3, gearRetractable: true, hasSpoilers: true, ...(detent === null ? { throttleDetent: null } : {}) });
      let expected = 0;
      for (let i = 0; i < 300; i++) {
        step(c, 1);
        expected = Math.min(expected + THROTTLE_RATE_PER_S * DT, 1);
        expect(c.throttle).toBe(expected);
      }
      expect(c.throttle).toBe(1);
      for (let i = 0; i < 300; i++) step(c, -1);
      expect(c.throttle).toBeCloseTo(0, 12);
    }
  });
});

describe('touch slider gate (pure helpers)', () => {
  it('a stroke that starts below MIL cannot pass it, one that starts in the afterburner cannot go below it', () => {
    expect(throttleGate(0.3, DETENT)).toBe(-1);
    expect(throttleGate(0.9, DETENT)).toBe(1);
    expect(throttleGate(DETENT, DETENT)).toBe(0);
    expect(gateThrottle(0.95, DETENT, -1)).toBe(DETENT);
    expect(gateThrottle(0.5, DETENT, -1)).toBe(0.5);
    expect(gateThrottle(0.2, DETENT, 1)).toBe(DETENT);
    expect(gateThrottle(0.9, DETENT, 1)).toBe(0.9);
    // From MIL both ways; and always inside 0..1.
    expect(gateThrottle(0.95, DETENT, 0)).toBe(0.95);
    expect(gateThrottle(0.1, DETENT, 0)).toBe(0.1);
    expect(gateThrottle(1.4, DETENT, 1)).toBe(1);
    expect(gateThrottle(-0.4, DETENT, -1)).toBe(0);
  });

  it('a tap above MIL from below goes to MIL; the next tap, from MIL, goes where it was aimed', () => {
    let lever = 0.4;
    lever = gateThrottle(0.92, DETENT, throttleGate(lever, DETENT));
    expect(lever).toBe(DETENT);
    lever = gateThrottle(0.92, DETENT, throttleGate(lever, DETENT));
    expect(lever).toBe(0.92);
  });

  it('without a detent nothing is gated', () => {
    expect(throttleGate(0.3, null)).toBe(0);
    expect(gateThrottle(0.95, null, 0)).toBe(0.95);
  });

  it('speaks the lever as percent of military power, military power, or afterburner percent', () => {
    expect(throttleValueText(0.385, DETENT)).toBe('50 percent military power');
    expect(throttleValueText(DETENT, DETENT)).toBe('military power');
    expect(throttleValueText(1, DETENT)).toBe('afterburner 100 percent');
    expect(throttleValueText(DETENT + 0.115, DETENT)).toBe('afterburner 50 percent');
    expect(throttleValueText(0.42, null)).toBe('42 percent');
  });

  it('shows on the touch handle the same number as the HUD throttle readout', () => {
    for (const detent of [DETENT, null]) {
      for (let lever = 0; lever <= 1.0001; lever += 0.01) {
        const handle = throttleHandleText(lever, detent);
        const hud = throttleText(lever, detent);
        expect(handle.percent ? `${handle.text}%` : handle.text, `lever ${lever.toFixed(2)}`).toBe(hud.replace(/^AB /, ''));
      }
    }
    expect(throttleHandleText(DETENT, DETENT)).toEqual({ text: 'MIL', percent: false });
    expect(throttleHandleText(0.385, DETENT)).toEqual({ text: '50', percent: true });
    expect(throttleHandleText(1, DETENT)).toEqual({ text: '100', percent: true });
    expect(throttleHandleText(0.42, null)).toEqual({ text: '42', percent: true });
  });
});
