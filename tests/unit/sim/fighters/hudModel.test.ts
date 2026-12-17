/**
 * HUD additions for the fighters (design.md 9.1): load factor, angle of attack, the MIL / AB
 * throttle text with the detent tick, the afterburner flag, the speedbrake label and the over-g
 * warning; unchanged for the civil types. (The civil HUD tests live in tests/unit/ui.)
 */

import { describe, expect, it } from 'vitest';
import { buildHudModel, hudWarnings, isOverG, sameHudModel, throttleText } from '@/components/hud/hudModel';
import type { FlightTelemetry } from '@/engine/flight/FlightSystem';
import { formatAoa, formatLoadFactor } from '@/lib/units';
import { AIRCRAFT, CIVIL_AIRCRAFT_IDS, FIGHTER_IDS, throttleDetent, type FlightModelParams } from '@/sim';

function telemetry(partial: Partial<FlightTelemetry> = {}): FlightTelemetry {
  return {
    latDeg: 10,
    lonDeg: -30,
    altEllipsoidM: 6000,
    altMslM: 6000,
    aglM: 5900,
    tasMs: 250,
    iasMs: 190,
    mach: 0.8,
    groundSpeedMs: 250,
    verticalSpeedMs: 0,
    headingDeg: 90,
    trackDeg: 90,
    pitchDeg: 3,
    rollDeg: 0,
    alphaDeg: 3.4,
    betaDeg: 0,
    gLoad: 1,
    throttle: 0.5,
    enginePower: 0.5,
    engineRpm: 90,
    flapIndex: 0,
    flapPos: 0,
    gearPos: 0,
    spoilerPos: 0,
    brake: 0,
    onGround: false,
    stallWarning: false,
    stalled: false,
    overspeed: false,
    stallSpeedMs: 70,
    crashed: null,
    aircraftId: 'f16c',
    hazard: null,
    parkingBrake: false,
    gearLeverDown: false,
    spoilerLever: 0,
    flightTimeS: 12,
    afterburner: 'off',
    afterburnerFraction: 0,
    powerLevel: 40,
    nozzle: 0.2,
    leverDetent: throttleDetent(AIRCRAFT.f16c),
    limiterActive: false,
    ...partial,
  };
}

describe('units for the fighter readouts', () => {
  it('formats the load factor with one decimal and the angle of attack in whole degrees', () => {
    expect(formatLoadFactor(4.46)).toBe('4.5 G');
    expect(formatLoadFactor(-2.04)).toBe('-2.0 G');
    expect(formatLoadFactor(-0.01)).toBe('0.0 G');
    expect(formatLoadFactor(Number.NaN)).toBe('-- G');
    expect(formatAoa(12.4)).toBe('α 12°');
    expect(formatAoa(-0.3)).toBe('α 0°');
    expect(formatAoa(-4.6)).toBe('α -5°');
    expect(formatAoa(Number.POSITIVE_INFINITY)).toBe('α --°');
  });
});

describe('fighter HUD', () => {
  const spec = AIRCRAFT.f16c;
  const detent = throttleDetent(spec) as number;

  it('shows g and AoA, and Mach from M0.4', () => {
    const model = buildHudModel(telemetry({ gLoad: 6.27, alphaDeg: 11.6 }), spec, 'aviation', false);
    expect(model.gLoad).toBe('6.3 G');
    expect(model.aoa).toBe('α 12°');
    expect(model.mach).toBe('M 0.80');
    expect(buildHudModel(telemetry({ mach: 0.35 }), spec, 'aviation', false).mach).toBeNull();
  });

  it('reads the throttle as percent of MIL, MIL, and AB percent, with the detent tick', () => {
    expect(throttleText(detent / 2, detent)).toBe('50%');
    expect(throttleText(detent, detent)).toBe('MIL');
    expect(throttleText(1, detent)).toBe('AB 100%');
    expect(throttleText(detent + (1 - detent) / 4, detent)).toBe('AB 25%');
    const model = buildHudModel(telemetry({ throttle: detent }), spec, 'aviation', false);
    expect(model.throttle).toBe('MIL');
    expect(model.throttlePercent).toBe(Math.round(detent * 100));
    expect(model.throttleDetentPercent).toBe(Math.round(detent * 100));
  });

  it('flags the afterburner while lit and while lighting', () => {
    expect(buildHudModel(telemetry({ throttle: 1, afterburner: 'lit' }), spec, 'aviation', false).afterburner).toBe('lit');
    expect(buildHudModel(telemetry({ throttle: 1, afterburner: 'lighting' }), spec, 'aviation', false).afterburner).toBe('lighting');
    expect(buildHudModel(telemetry(), spec, 'aviation', false).afterburner).toBe('off');
  });

  it('flags the brake parachute (CHUTE) only while it is streamed, and re-renders when it changes', () => {
    const typhoon = AIRCRAFT.typhoon;
    const rolling = telemetry({ aircraftId: 'typhoon', leverDetent: throttleDetent(typhoon), onGround: true, dragChute: 'stowed' });
    const streamed = buildHudModel({ ...rolling, dragChute: 'deployed' }, typhoon, 'aviation', false);
    expect(buildHudModel(rolling, typhoon, 'aviation', false).chute).toBe(false);
    expect(streamed.chute).toBe(true);
    expect(buildHudModel({ ...rolling, dragChute: 'jettisoned' }, typhoon, 'aviation', false).chute).toBe(false);
    expect(sameHudModel(buildHudModel(rolling, typhoon, 'aviation', false), streamed)).toBe(false);
    // Types without one (the F-16C here, and every civil type) never show it.
    expect(buildHudModel(telemetry(), spec, 'aviation', false).chute).toBe(false);
  });

  it('labels the speedbrake SPD BRK', () => {
    const model = buildHudModel(telemetry({ spoilerPos: 1 }), spec, 'aviation', false);
    expect(model.spoilerLabel).toBe('SPD BRK');
    expect(model.spoilers?.tone).toBe('warn');
  });

  it('warns OVER G within 5 % of either limit in flight, not on the ground', () => {
    // The flight-control limits (F-16: +9 published, -3 the flagged estimate).
    const limits = (spec.model as FlightModelParams).fighter?.control;
    expect(limits).toBeDefined();
    const pos = limits?.gLimitPos ?? 0;
    const neg = limits?.gLimitNeg ?? 0;
    expect(neg).toBeLessThan(0);
    expect(isOverG(telemetry({ gLoad: 0.94 * pos }), spec)).toBe(false);
    expect(isOverG(telemetry({ gLoad: 0.96 * pos }), spec)).toBe(true);
    expect(isOverG(telemetry({ gLoad: 0.96 * neg }), spec)).toBe(true);
    expect(isOverG(telemetry({ gLoad: 0.96 * pos, onGround: true }), spec)).toBe(false);
    const warnings = hudWarnings(telemetry({ gLoad: 9 }), false, spec);
    expect(warnings.map((w) => w.id)).toContain('over-g');
    expect(warnings.find((w) => w.id === 'over-g')?.text).toBe('OVER G');
  });

  it('treats a change of throttle text as a change of the model (the HUD re-renders)', () => {
    const a = buildHudModel(telemetry({ throttle: detent }), spec, 'aviation', false);
    const b = buildHudModel(telemetry({ throttle: detent + 0.002 }), spec, 'aviation', false);
    expect(a.throttlePercent).toBe(b.throttlePercent);
    expect(sameHudModel(a, b)).toBe(false);
  });

  it.each(FIGHTER_IDS)('%s has a detent, g and AoA readouts', (id) => {
    const t = telemetry({ aircraftId: id, leverDetent: throttleDetent(AIRCRAFT[id]) });
    const model = buildHudModel(t, AIRCRAFT[id], 'metric', false);
    expect(model.throttleDetentPercent).not.toBeNull();
    expect(model.gLoad).not.toBeNull();
    expect(model.aoa).not.toBeNull();
  });
});

describe('civil HUD unchanged by the fighter fields', () => {
  it.each(CIVIL_AIRCRAFT_IDS)('%s has no g, AoA, detent or afterburner, and labels the spoilers SPLR', (id) => {
    const t = telemetry({ aircraftId: id, afterburner: undefined, afterburnerFraction: undefined, powerLevel: undefined, nozzle: undefined, leverDetent: undefined, limiterActive: undefined, throttle: 0.62, gLoad: 9 });
    const model = buildHudModel(t, AIRCRAFT[id], 'aviation', false);
    expect(model.gLoad).toBeNull();
    expect(model.aoa).toBeNull();
    expect(model.afterburner).toBeNull();
    expect(model.chute).toBe(false);
    expect(model.throttleDetentPercent).toBeNull();
    expect(model.throttle).toBe('62%');
    expect(model.spoilerLabel).toBe('SPLR');
    expect(model.warnings.map((w) => w.id)).not.toContain('over-g');
  });
});
