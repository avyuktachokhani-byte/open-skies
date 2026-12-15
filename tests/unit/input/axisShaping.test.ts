import { describe, expect, it } from 'vitest';
import {
  GAMEPAD_STICK_SHAPE,
  TOUCH_STICK_SHAPE,
  deadZoneMagnitude,
  expoCurve,
  shapeAxis,
  shapeStick,
  shapeTrigger,
  touchStickReading,
} from '@/engine/input/axisShaping';

describe('expo curve', () => {
  it('keeps centre, full deflection and sign', () => {
    for (const k of [0, 0.35, 1]) {
      expect(expoCurve(0, k)).toBe(0);
      expect(expoCurve(1, k)).toBeCloseTo(1, 12);
      expect(expoCurve(-1, k)).toBeCloseTo(-1, 12);
      expect(expoCurve(-0.5, k)).toBeCloseTo(-expoCurve(0.5, k), 12);
    }
  });

  it('is linear at k = 0 and softer near the centre as k grows', () => {
    expect(expoCurve(0.3, 0)).toBeCloseTo(0.3, 12);
    expect(expoCurve(0.3, 0.35)).toBeLessThan(0.3);
    expect(expoCurve(0.3, 1)).toBeCloseTo(0.027, 12);
    expect(expoCurve(0.3, 0.35)).toBeCloseTo(0.65 * 0.3 + 0.35 * 0.027, 12);
  });

  it('never reverses: monotonic over the whole range for every blend', () => {
    for (const k of [0, 0.2, 0.4, 0.7, 1]) {
      let previous = -Infinity;
      for (let i = -100; i <= 100; i += 1) {
        const value = expoCurve(i / 100, k);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    }
  });

  it('clamps out-of-range input and blend, and treats NaN as 0', () => {
    expect(expoCurve(3, 0.4)).toBeCloseTo(1, 12);
    expect(expoCurve(0.5, 7)).toBeCloseTo(0.125, 12);
    expect(expoCurve(0.5, -1)).toBeCloseTo(0.5, 12);
    expect(expoCurve(Number.NaN, 0.4)).toBe(0);
  });
});

describe('dead zone', () => {
  it('reads zero inside and rescales from its edge, with no jump', () => {
    expect(deadZoneMagnitude(0.1, 0.15)).toBe(0);
    expect(deadZoneMagnitude(0.15, 0.15)).toBe(0);
    expect(deadZoneMagnitude(0.1501, 0.15)).toBeLessThan(0.001);
    expect(deadZoneMagnitude(0.575, 0.15)).toBeCloseTo(0.5, 12);
    expect(deadZoneMagnitude(1, 0.15)).toBe(1);
    expect(deadZoneMagnitude(1.4, 0.15)).toBe(1);
    expect(deadZoneMagnitude(-0.5, 0.15)).toBe(0);
  });
});

describe('two-axis stick', () => {
  it('uses a radial dead zone: a diagonal push does not snap to an axis', () => {
    // Each axis alone (0.12) is inside the 0.15 dead zone; together they are outside it.
    const [x, y] = shapeStick(0.12, 0.12, { deadZone: 0.15, expo: 0 });
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(x).toBeCloseTo(y, 12);
    expect(shapeStick(0.1, -0.08, GAMEPAD_STICK_SHAPE)).toEqual([0, 0]);
  });

  it('keeps the direction and reaches full deflection on the rim', () => {
    const [x, y] = shapeStick(0.6, -0.8, GAMEPAD_STICK_SHAPE);
    expect(Math.hypot(x, y)).toBeCloseTo(1, 12);
    expect(x / y).toBeCloseTo(0.6 / -0.8, 12);
    expect(shapeStick(0, 1, GAMEPAD_STICK_SHAPE)[1]).toBeCloseTo(1, 12);
  });

  it('pulls a square-gated corner back onto the unit circle', () => {
    const [x, y] = shapeStick(1, 1, GAMEPAD_STICK_SHAPE);
    expect(Math.hypot(x, y)).toBeCloseTo(1, 12);
    expect(x).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it('applies expo to the distance from the centre', () => {
    const shape = { deadZone: 0, expo: 0.4 };
    const [, y] = shapeStick(0, 0.5, shape);
    expect(y).toBeCloseTo(expoCurve(0.5, 0.4), 12);
  });

  it('survives garbage input', () => {
    expect(shapeStick(Number.NaN, Number.POSITIVE_INFINITY, GAMEPAD_STICK_SHAPE)).toEqual([0, 0]);
  });
});

describe('single axis and trigger', () => {
  it('shapes one axis with sign, dead zone and expo', () => {
    const shape = { deadZone: 0.25, expo: 0.3 };
    expect(shapeAxis(0.2, shape)).toBe(0);
    expect(shapeAxis(-1, shape)).toBeCloseTo(-1, 12);
    expect(shapeAxis(0.625, shape)).toBeCloseTo(expoCurve(0.5, 0.3), 12);
    expect(shapeAxis(-0.625, shape)).toBeCloseTo(-expoCurve(0.5, 0.3), 12);
  });

  it('keeps a trigger linear after its dead zone', () => {
    expect(shapeTrigger(0.04)).toBe(0);
    expect(shapeTrigger(1)).toBe(1);
    expect(shapeTrigger(0.53)).toBeCloseTo(0.5, 12);
  });
});

describe('on-screen stick', () => {
  const travel = 60;

  it('pulling the finger down is nose up, right is roll right', () => {
    const down = touchStickReading(0, 45, travel);
    expect(down.pitch).toBeGreaterThan(0);
    expect(down.roll).toBe(0);
    const up = touchStickReading(0, -45, travel);
    expect(up.pitch).toBeCloseTo(-down.pitch, 12);
    expect(touchStickReading(30, 0, travel).roll).toBeGreaterThan(0);
    expect(touchStickReading(-30, 0, travel).roll).toBeLessThan(0);
  });

  it('gives the shaped value of the fraction of travel', () => {
    const reading = touchStickReading(0, 45, travel);
    const magnitude = deadZoneMagnitude(45 / travel, TOUCH_STICK_SHAPE.deadZone);
    expect(reading.pitch).toBeCloseTo(expoCurve(magnitude, TOUCH_STICK_SHAPE.expo), 12);
    expect(reading.knobY).toBe(45);
  });

  it('ignores a finger that lands a few pixels off the centre', () => {
    // The dead zone is 6 % of the 60 px travel: 3.6 px.
    expect(touchStickReading(2, -2.5, travel)).toEqual({ knobX: 2, knobY: -2.5, roll: 0, pitch: 0 });
    expect(touchStickReading(0, -4, travel).pitch).toBeLessThan(0);
  });

  it('stops the knob on the rim and gives full deflection past it', () => {
    const reading = touchStickReading(0, 200, travel);
    expect(reading.knobY).toBe(travel);
    expect(reading.pitch).toBeCloseTo(1, 12);
    const diagonal = touchStickReading(300, 400, travel);
    expect(Math.hypot(diagonal.knobX, diagonal.knobY)).toBeCloseTo(travel, 9);
    expect(Math.hypot(diagonal.roll, diagonal.pitch)).toBeCloseTo(1, 12);
  });

  it('never returns -0 and survives a zero travel', () => {
    expect(Object.is(touchStickReading(0, 0, travel).pitch, -0)).toBe(false);
    expect(Object.is(touchStickReading(-1, -1, travel).roll, -0)).toBe(false);
    const reading = touchStickReading(5, 5, 0);
    expect(Number.isFinite(reading.pitch)).toBe(true);
    expect(Math.hypot(reading.roll, reading.pitch)).toBeLessThanOrEqual(1 + 1e-12);
  });
});
