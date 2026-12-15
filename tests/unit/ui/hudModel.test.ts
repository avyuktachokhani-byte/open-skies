import { describe, expect, it } from 'vitest';
import { buildHudModel, hudWarnings, sameHudModel } from '@/components/hud/hudModel';
import type { FlightTelemetry } from '@/engine/flight/FlightSystem';
import { AIRCRAFT } from '@/sim';

/** Level cruise in a C172 at 105 kt, 2,000 ft. */
function telemetry(partial: Partial<FlightTelemetry> = {}): FlightTelemetry {
  return {
    latDeg: 10,
    lonDeg: -30,
    altEllipsoidM: 610,
    altMslM: 609.6,
    aglM: 600,
    tasMs: 55,
    iasMs: 54,
    mach: 0.16,
    groundSpeedMs: 55,
    verticalSpeedMs: 0,
    headingDeg: 90,
    trackDeg: 90,
    pitchDeg: 2,
    rollDeg: 0,
    alphaDeg: 3,
    betaDeg: 0,
    gLoad: 1,
    throttle: 0.7,
    enginePower: 0.7,
    engineRpm: 2400,
    flapIndex: 0,
    flapPos: 0,
    gearPos: 1,
    spoilerPos: 0,
    brake: 0,
    onGround: false,
    stallWarning: false,
    stalled: false,
    overspeed: false,
    stallSpeedMs: 27,
    crashed: null,
    aircraftId: 'c172s',
    hazard: null,
    parkingBrake: false,
    gearLeverDown: true,
    spoilerLever: 0,
    flightTimeS: 12,
    ...partial,
  };
}

describe('HUD speeds', () => {
  it('always shows ground speed next to IAS, in the chosen units', () => {
    const t = telemetry({ iasMs: 54, groundSpeedMs: 70 });
    expect(buildHudModel(t, AIRCRAFT.c172s, 'aviation', false).groundSpeed).toBe('GS 136 kt');
    expect(buildHudModel(t, AIRCRAFT.c172s, 'metric', false).groundSpeed).toBe('GS 252 km/h');
    expect(buildHudModel(t, AIRCRAFT.c172s, 'imperial', false).groundSpeed).toBe('GS 157 mph');
  });

  it('never shows a negative ground speed or IAS', () => {
    const model = buildHudModel(telemetry({ iasMs: -1, groundSpeedMs: -0.5 }), AIRCRAFT.c172s, 'aviation', false);
    expect(model.speed).toBe('0');
    expect(model.groundSpeed).toBe('GS 0 kt');
  });

  it('shows Mach only for jets from M 0.40', () => {
    expect(buildHudModel(telemetry({ mach: 0.78 }), AIRCRAFT.a359, 'aviation', false).mach).toBe('M 0.78');
    expect(buildHudModel(telemetry({ mach: 0.4 }), AIRCRAFT.b789, 'aviation', false).mach).toBe('M 0.40');
    expect(buildHudModel(telemetry({ mach: 0.39 }), AIRCRAFT.a320neo, 'aviation', false).mach).toBeNull();
    // A piston aircraft never shows Mach, however fast it dives.
    expect(buildHudModel(telemetry({ mach: 0.45 }), AIRCRAFT.da62, 'aviation', false).mach).toBeNull();
  });
});

describe('HUD altitudes and units', () => {
  it('switches every readout when the units change', () => {
    const t = telemetry({ verticalSpeedMs: 2.54 });
    const aviation = buildHudModel(t, AIRCRAFT.c172s, 'aviation', false);
    const metric = buildHudModel(t, AIRCRAFT.c172s, 'metric', false);
    const imperial = buildHudModel(t, AIRCRAFT.c172s, 'imperial', false);
    expect([aviation.speedUnit, aviation.altitudeUnit, aviation.verticalSpeed]).toEqual(['kt', 'ft', '+500 fpm']);
    expect([metric.speedUnit, metric.altitudeUnit, metric.verticalSpeed]).toEqual(['km/h', 'm', '+2.5 m/s']);
    expect([imperial.speedUnit, imperial.altitudeUnit]).toEqual(['mph', 'ft']);
    expect(metric.agl).toBe('AGL 600 m');
    expect(aviation.agl).toBe('AGL 1,969 ft');
    expect(sameHudModel(aviation, metric)).toBe(false);
  });
});

describe('HUD warnings', () => {
  it('is red with "STALL" when stalled and amber with "STALL WARNING" before that', () => {
    expect(hudWarnings(telemetry({ stalled: true, stallWarning: true }), false)).toEqual([
      { id: 'stall', text: 'STALL', tone: 'danger' },
    ]);
    expect(hudWarnings(telemetry({ stallWarning: true }), false)).toEqual([
      { id: 'stall', text: 'STALL WARNING', tone: 'warn' },
    ]);
  });

  it('gives every warning words, not only a colour', () => {
    const all = hudWarnings(telemetry({ hazard: 'terrain', stalled: true, overspeed: true }), true);
    for (const warning of all) {
      expect(warning.text.length).toBeGreaterThan(3);
      expect(['warn', 'danger']).toContain(warning.tone);
    }
    expect(all.map((warning) => warning.text)).toEqual(['TERRAIN AHEAD', 'STALL', 'OVERSPEED', 'GROUND HEIGHT UNKNOWN']);
  });

  it('ranks ground proximity by urgency: pull up and obstacles red, gear amber', () => {
    expect(hudWarnings(telemetry({ hazard: 'pull-up' }), false)[0]).toMatchObject({ text: 'PULL UP', tone: 'danger' });
    expect(hudWarnings(telemetry({ hazard: 'obstacle' }), false)[0]).toMatchObject({ tone: 'danger' });
    expect(hudWarnings(telemetry({ hazard: 'gear' }), false)[0]).toMatchObject({ id: 'gear', tone: 'warn' });
  });

  it('re-renders when a warning changes tone, even with the same id', () => {
    const warning = buildHudModel(telemetry({ stallWarning: true }), AIRCRAFT.c172s, 'aviation', false);
    const stalled = buildHudModel(telemetry({ stalled: true }), AIRCRAFT.c172s, 'aviation', false);
    expect(warning.warnings[0].id).toBe(stalled.warnings[0].id);
    expect(sameHudModel(warning, stalled)).toBe(false);
    expect(sameHudModel(stalled, buildHudModel(telemetry({ stalled: true }), AIRCRAFT.c172s, 'aviation', false))).toBe(true);
  });
});
