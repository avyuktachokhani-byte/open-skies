import { describe, expect, it } from 'vitest';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import {
  AIRBUS_TLA,
  C172_ASI_SCALE,
  N1_SCALE,
  VSI_SCALE,
  altimeterNeedles,
  compassLabel,
  dialAngle,
  engineFraction,
  flapIndication,
  flapLeverDetents,
  flapLights,
  gearIndication,
  headingReadout,
  headingTicks,
  horizonTransform,
  slipBallOffset,
  tapeOffset,
  tapeTicks,
  thrustLeverAngleDeg,
  turnCoordinatorBank,
  turnRateDps,
} from '@/engine/render/cockpit/instruments/math';

describe('needle angles', () => {
  it('reads the C172 airspeed dial: rest at 12 o clock, 40 kt at 1 o clock, linear above', () => {
    expect(dialAngle(C172_ASI_SCALE, 0)).toBe(0);
    expect(dialAngle(C172_ASI_SCALE, 40)).toBe(30);
    expect(dialAngle(C172_ASI_SCALE, 120)).toBeCloseTo(30 + (80 / 160) * 310, 6);
    expect(dialAngle(C172_ASI_SCALE, 500)).toBe(340);
    expect(dialAngle(C172_ASI_SCALE, Number.NaN)).toBe(0);
  });

  it('reads the vertical speed dial symmetrically about level flight', () => {
    const up = dialAngle(VSI_SCALE, 1000) - dialAngle(VSI_SCALE, 0);
    const down = dialAngle(VSI_SCALE, 0) - dialAngle(VSI_SCALE, -1000);
    expect(up).toBeGreaterThan(0);
    expect(up).toBeCloseTo(down, 6);
  });

  it('turns the three altimeter pointers at 1 000, 10 000 and 100 000 ft per revolution', () => {
    const a = altimeterNeedles(2500);
    expect(a.hundreds).toBeCloseTo(180, 6);
    expect(a.thousands).toBeCloseTo(90, 6);
    expect(a.tenThousands).toBeCloseTo(9, 6);
    expect(altimeterNeedles(-250).hundreds).toBeCloseTo(270, 6);
  });

  it('puts a standard-rate turn on the turn coordinator mark and the ball to the slip side', () => {
    expect(turnCoordinatorBank(3)).toBeCloseTo(20, 9);
    expect(turnCoordinatorBank(-30)).toBe(-40);
    expect(slipBallOffset(4)).toBeCloseTo(0.5, 9);
    expect(slipBallOffset(-20)).toBe(-1);
    // Level coordinated turn: yaw rate r only.
    expect(turnRateDps([0, 0, (3 * Math.PI) / 180], 0, 0)).toBeCloseTo(3, 9);
  });

  it('spreads N1 from 0 % at 7:30 to 110 % at 3 o clock', () => {
    expect(dialAngle(N1_SCALE, 0)).toBe(-135);
    expect(dialAngle(N1_SCALE, 110)).toBe(90);
    expect(engineFraction(2300, 2300)).toBe(1);
    expect(engineFraction(-5, 100)).toBe(0);
  });
});

describe('horizon and tapes', () => {
  it('moves the horizon down for nose-up and rotates the picture against the bank', () => {
    const t = horizonTransform(5, 30, 8);
    expect(t.offsetPx).toBe(40);
    expect(t.rotationRad).toBeCloseTo((-30 * Math.PI) / 180, 12);
    expect(horizonTransform(Number.NaN, Number.NaN, 8)).toEqual({ rotationRad: -0, offsetPx: 0 });
  });

  it('places tape ticks around the value, higher values above (negative y)', () => {
    const ticks = tapeTicks(120, 100, 4, 10, 2, 30);
    expect(ticks.map((t) => t.value)).toEqual([100, 110, 120, 130, 140]);
    const at130 = ticks.find((t) => t.value === 130);
    expect(at130?.y).toBe(-40);
    expect(at130?.major).toBe(false);
    expect(tapeTicks(35, 100, 4, 10, 2, 30)[0].value).toBe(30);
    expect(tapeOffset(150, 120, 4)).toBe(-120);
  });

  it('wraps heading ticks through north and labels the cardinal points', () => {
    const ticks = headingTicks(355, 12, 5);
    expect(ticks.map((t) => t.headingDeg)).toEqual([345, 350, 355, 0, 5]);
    expect(ticks.find((t) => t.headingDeg === 0)?.offsetDeg).toBe(5);
    expect(compassLabel(90)).toBe('E');
    expect(compassLabel(120)).toBe('12');
    expect(headingReadout(0.2)).toBe('360');
    expect(headingReadout(7)).toBe('007');
  });
});

describe('flap and gear indications', () => {
  const c172 = AIRCRAFT_DATA.c172s.flaps;
  const da62 = AIRCRAFT_DATA.da62.flaps;
  const a320 = AIRCRAFT_DATA.a320neo.flaps;

  it('labels the selected detent from the aircraft data and flags travel between detents', () => {
    const settled = flapIndication(c172, 2, c172[2].position);
    expect(settled.selectedLabel).toBe(c172[2].label);
    expect(settled.actualIndex).toBe(2);
    expect(settled.inTransit).toBe(false);
    const moving = flapIndication(c172, 3, (c172[2].position + c172[3].position) / 2);
    expect(moving.inTransit).toBe(true);
    expect(moving.actualIndex).toBeNull();
    expect(flapIndication(c172, 99, 0).selectedIndex).toBe(c172.length - 1);
  });

  it('lights the Diamond flap light of the detent, or the two either side while moving', () => {
    expect(flapLights(da62, 0)).toEqual([true, false, false]);
    expect(flapLights(da62, 1)).toEqual([false, false, true]);
    expect(flapLights(da62, (da62[1].position + da62[2].position) / 2)).toEqual([false, true, true]);
  });

  it('gives Airbus 1 and 1+F one lever detent', () => {
    const { detentOf, labels } = flapLeverDetents(a320);
    expect(labels).toEqual(['0', '1', '2', '3', 'FULL']);
    expect(detentOf).toEqual([0, 1, 1, 2, 3, 4]);
  });

  it('shows three greens only when down and locked, unsafe in transit or against the lever', () => {
    expect(gearIndication(true, 1, true)).toMatchObject({ state: 'down', green: true, unsafe: false });
    expect(gearIndication(true, 0, false)).toMatchObject({ state: 'up', green: false, unsafe: false });
    expect(gearIndication(true, 0.5, false)).toMatchObject({ state: 'transit', green: false, unsafe: true });
    expect(gearIndication(true, 1, false).unsafe).toBe(true);
    expect(gearIndication(false, 0, false)).toMatchObject({ state: 'fixed', green: false, unsafe: false });
  });

  it('spreads the Airbus thrust lever over IDLE..TOGA', () => {
    expect(thrustLeverAngleDeg(0, AIRBUS_TLA.toga)).toBe(0);
    expect(thrustLeverAngleDeg(1, AIRBUS_TLA.toga)).toBe(45);
    expect(thrustLeverAngleDeg(Number.NaN, AIRBUS_TLA.toga)).toBe(0);
  });
});
