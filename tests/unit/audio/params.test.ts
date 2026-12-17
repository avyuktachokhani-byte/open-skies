import { describe, expect, it } from 'vitest';
import {
  ENGINE_SOUND_PROFILES,
  STALL_ALERT_STYLE,
  activeWarning,
  alertSoundFor,
  calloutFor,
  engineVoiceParams,
  fanBladePassHz,
  groupGain,
  isAudible,
  pistonFiringHz,
  propBladePassHz,
  rollingNoiseParams,
  touchdownStrength,
  windNoiseParams,
  isOverG,
  type AfterburningSoundProfile,
  type PistonSoundProfile,
  type SoundInputs,
  type TurbofanSoundProfile,
} from '@/engine/audio/params';
import { AIRCRAFT } from '@/sim/aircraft';
import { AIRCRAFT_IDS, FIGHTER_IDS } from '@/sim/types';

const base: SoundInputs = {
  engineRpm: 0,
  enginePower: 0,
  tasMs: 0,
  groundSpeedMs: 0,
  onGround: true,
  running: true,
  view: 'external',
};

describe('engine acoustics', () => {
  it('fires a four-cylinder four-stroke 80 times a second at 2 400 rpm (C172S)', () => {
    const c172 = ENGINE_SOUND_PROFILES.c172s as PistonSoundProfile;
    expect(pistonFiringHz(c172, 2_400)).toBeCloseTo(80, 9);
    // Two-blade direct-drive propeller: blade pass equals the firing rate.
    expect(propBladePassHz(c172, 2_400)).toBeCloseTo(80, 9);
  });

  it('accounts for the DA62 reduction gearbox and three-blade propellers', () => {
    const da62 = ENGINE_SOUND_PROFILES.da62 as PistonSoundProfile;
    expect(pistonFiringHz(da62, 2_300)).toBeCloseTo((2_300 * 1.69) / 30, 9);
    expect(propBladePassHz(da62, 2_300)).toBeCloseTo(115, 9);
  });

  it('puts the A320neo fan tone near 1.2 kHz at take-off N1 and the 787 lower', () => {
    const a320 = ENGINE_SOUND_PROFILES.a320neo as TurbofanSoundProfile;
    const b789 = ENGINE_SOUND_PROFILES.b789 as TurbofanSoundProfile;
    expect(fanBladePassHz(a320, 100)).toBeCloseTo((3_894 / 60) * 18, 6);
    expect(fanBladePassHz(a320, 100)).toBeGreaterThan(1_100);
    expect(fanBladePassHz(b789, 100)).toBeLessThan(fanBladePassHz(a320, 100));
  });

  it('has a profile for every aircraft, with the right kind', () => {
    expect(Object.keys(ENGINE_SOUND_PROFILES).sort()).toEqual([...AIRCRAFT_IDS].sort());
    expect(ENGINE_SOUND_PROFILES.c172s.kind).toBe('piston');
    expect(ENGINE_SOUND_PROFILES.da62.kind).toBe('diesel');
    expect(ENGINE_SOUND_PROFILES.da62.engines).toBe(2);
    for (const id of ['a320neo', 'b789', 'a359'] as const) {
      expect(ENGINE_SOUND_PROFILES[id].kind).toBe('turbofan');
    }
  });
});

describe('engineVoiceParams', () => {
  it('is silent when the engine is stopped or the aircraft has crashed', () => {
    expect(engineVoiceParams(ENGINE_SOUND_PROFILES.c172s, { ...base, engineRpm: 0 })).toBeNull();
    expect(engineVoiceParams(ENGINE_SOUND_PROFILES.c172s, { ...base, engineRpm: 2_000, running: false })).toBeNull();
  });

  it('follows throttle: louder, brighter and higher pitched with power (piston)', () => {
    const idle = engineVoiceParams(ENGINE_SOUND_PROFILES.c172s, { ...base, engineRpm: 700, enginePower: 0.05 });
    const full = engineVoiceParams(ENGINE_SOUND_PROFILES.c172s, { ...base, engineRpm: 2_600, enginePower: 1 });
    if (idle?.kind !== 'piston' || full?.kind !== 'piston') {
      throw new Error('expected piston voices');
    }
    expect(full.firingHz).toBeGreaterThan(idle.firingHz * 3);
    expect(full.gain).toBeGreaterThan(idle.gain);
    expect(full.brightnessHz).toBeGreaterThan(idle.brightnessHz);
    expect(idle.turboGain).toBe(0);
  });

  it('follows N1: fan whine and roar rise, buzz-saw only at high N1 (turbofan)', () => {
    const profile = ENGINE_SOUND_PROFILES.a320neo;
    const idle = engineVoiceParams(profile, { ...base, engineRpm: 22, enginePower: 0.05 });
    const approach = engineVoiceParams(profile, { ...base, engineRpm: 60, enginePower: 0.35 });
    const takeoff = engineVoiceParams(profile, { ...base, engineRpm: 98, enginePower: 1 });
    if (idle?.kind !== 'turbofan' || approach?.kind !== 'turbofan' || takeoff?.kind !== 'turbofan') {
      throw new Error('expected turbofan voices');
    }
    expect(approach.fanHz).toBeGreaterThan(idle.fanHz);
    expect(takeoff.roarGain).toBeGreaterThan(approach.roarGain);
    expect(takeoff.roarCutoffHz).toBeGreaterThan(approach.roarCutoffHz);
    expect(idle.buzzGain).toBe(0);
    expect(approach.buzzGain).toBe(0);
    expect(takeoff.buzzGain).toBeGreaterThan(0);
  });

  it('muffles an airliner engine in the cockpit', () => {
    const profile = ENGINE_SOUND_PROFILES.b789;
    const outside = engineVoiceParams(profile, { ...base, engineRpm: 90, enginePower: 0.8 });
    const inside = engineVoiceParams(profile, { ...base, engineRpm: 90, enginePower: 0.8, view: 'cockpit' });
    if (outside?.kind !== 'turbofan' || inside?.kind !== 'turbofan') {
      throw new Error('expected turbofan voices');
    }
    expect(inside.fanGain).toBeLessThan(outside.fanGain);
    expect(inside.roarGain).toBeLessThan(outside.roarGain);
  });
});

describe('fighter engines', () => {
  it('gives every fighter an afterburning-turbofan voice with its engine count', () => {
    for (const id of FIGHTER_IDS) {
      const profile = ENGINE_SOUND_PROFILES[id];
      expect(profile.kind).toBe('afterburning-turbofan');
      expect(profile.engines).toBe(AIRCRAFT[id].geometry.engines.length);
    }
  });

  it('adds the afterburner roar and crackle only while it is lit, growing with the stage', () => {
    const profile = ENGINE_SOUND_PROFILES.f16c as AfterburningSoundProfile;
    const mil = { ...base, engineRpm: 100, enginePower: 1 };
    const dry = engineVoiceParams(profile, { ...mil, afterburner: 'off' });
    const lighting = engineVoiceParams(profile, { ...mil, afterburner: 'lighting', afterburnerFraction: 0.1 });
    const minAb = engineVoiceParams(profile, { ...mil, afterburner: 'lit', afterburnerFraction: 0 });
    const maxAb = engineVoiceParams(profile, { ...mil, afterburner: 'lit', afterburnerFraction: 1 });
    if (
      dry?.kind !== 'afterburning-turbofan' ||
      lighting?.kind !== 'afterburning-turbofan' ||
      minAb?.kind !== 'afterburning-turbofan' ||
      maxAb?.kind !== 'afterburning-turbofan'
    ) {
      throw new Error('expected afterburning voices');
    }
    expect(dry.abGain).toBe(0);
    expect(dry.crackleGain).toBe(0);
    expect(lighting.abGain).toBe(0);
    expect(minAb.abGain).toBeGreaterThan(0);
    expect(maxAb.abGain).toBeGreaterThan(minAb.abGain);
    expect(maxAb.abCutoffHz).toBeGreaterThan(minAb.abCutoffHz);
    expect(maxAb.crackleGain).toBeGreaterThan(0);
  });

  it('raises fan pitch and dry roar from idle to MIL', () => {
    const profile = ENGINE_SOUND_PROFILES.su27;
    const idle = engineVoiceParams(profile, { ...base, engineRpm: 68, enginePower: 0.05 });
    const mil = engineVoiceParams(profile, { ...base, engineRpm: 100, enginePower: 1 });
    if (idle?.kind !== 'afterburning-turbofan' || mil?.kind !== 'afterburning-turbofan') {
      throw new Error('expected afterburning voices');
    }
    expect(mil.fanHz).toBeGreaterThan(idle.fanHz);
    expect(mil.roarGain).toBeGreaterThan(idle.roarGain * 3);
    expect(mil.roarCutoffHz).toBeGreaterThan(idle.roarCutoffHz);
  });

  it('muffles the engine in the cockpit', () => {
    const profile = ENGINE_SOUND_PROFILES.typhoon;
    const input = { ...base, engineRpm: 100, enginePower: 1, afterburner: 'lit', afterburnerFraction: 1 } as const;
    const outside = engineVoiceParams(profile, input);
    const inside = engineVoiceParams(profile, { ...input, view: 'cockpit' });
    if (outside?.kind !== 'afterburning-turbofan' || inside?.kind !== 'afterburning-turbofan') {
      throw new Error('expected afterburning voices');
    }
    expect(inside.abGain).toBeLessThan(outside.abGain);
    expect(inside.roarGain).toBeLessThan(outside.roarGain);
  });
});

describe('airflow and ground noise', () => {
  it('wind noise grows with airspeed and is silent when still', () => {
    expect(windNoiseParams(0, 'external').gain).toBe(0);
    const slow = windNoiseParams(30, 'external');
    const fast = windNoiseParams(120, 'external');
    expect(fast.gain).toBeGreaterThan(slow.gain * 4);
    expect(fast.frequencyHz).toBeGreaterThan(slow.frequencyHz);
    expect(windNoiseParams(400, 'external').gain).toBeLessThanOrEqual(0.6);
  });

  it('tyres rumble only on the ground, more with speed', () => {
    expect(rollingNoiseParams(false, 30).gain).toBe(0);
    expect(rollingNoiseParams(true, 0).gain).toBe(0);
    expect(rollingNoiseParams(true, 30).gain).toBeGreaterThan(rollingNoiseParams(true, 5).gain);
  });

  it('scales the touchdown squeal with sink rate', () => {
    expect(touchdownStrength(0.1)).toBe(0);
    expect(touchdownStrength(1)).toBeGreaterThan(0);
    expect(touchdownStrength(2)).toBeGreaterThan(touchdownStrength(1));
    expect(touchdownStrength(10)).toBe(1);
  });
});

describe('settings', () => {
  const levels = { master: 0.8, engine: 0.5, environment: 0.25, warnings: 1, muted: false };

  it('multiplies master and group volumes', () => {
    expect(groupGain(levels, 'engine')).toBeCloseTo(0.4, 9);
    expect(groupGain(levels, 'environment')).toBeCloseTo(0.2, 9);
    expect(groupGain(levels, 'warnings')).toBeCloseTo(0.8, 9);
  });

  it('is silent when muted, paused or hidden', () => {
    expect(groupGain({ ...levels, muted: true }, 'warnings')).toBe(0);
    expect(isAudible(levels, false, false)).toBe(true);
    expect(isAudible({ ...levels, muted: true }, false, false)).toBe(false);
    expect(isAudible({ ...levels, master: 0 }, false, false)).toBe(false);
    expect(isAudible(levels, true, false)).toBe(false);
    expect(isAudible(levels, false, true)).toBe(false);
  });
});

describe('warnings', () => {
  const quiet = { hazard: null, stallWarning: false, onGround: false, crashed: false } as const;

  it('sounds nothing in normal flight', () => {
    expect(activeWarning(quiet)).toBeNull();
  });

  it('prioritises pull-up over stall over gear, like a real warning system', () => {
    expect(activeWarning({ ...quiet, stallWarning: true })).toBe('stall');
    expect(activeWarning({ ...quiet, hazard: 'gear', stallWarning: true })).toBe('stall');
    expect(activeWarning({ ...quiet, hazard: 'pull-up', stallWarning: true })).toBe('pull-up');
    expect(activeWarning({ ...quiet, hazard: 'gear' })).toBe('gear');
  });

  it('does not sound the stall warning on the ground or after a crash', () => {
    expect(activeWarning({ ...quiet, stallWarning: true, onGround: true })).toBeNull();
    expect(activeWarning({ ...quiet, hazard: 'terrain', crashed: true })).toBeNull();
  });

  it('uses the stall alert of each type', () => {
    expect(STALL_ALERT_STYLE.c172s).toBe('reed-horn');
    expect(STALL_ALERT_STYLE.b789).toBe('stick-shaker');
    expect(STALL_ALERT_STYLE.a320neo).toBe('cricket');
  });

  it('speaks the alerts the real aircraft speak', () => {
    expect(calloutFor('a359', 'stall')).toBe('Stall, stall');
    expect(calloutFor('b789', 'stall')).toBeNull();
    expect(calloutFor('c172s', 'stall')).toBeNull();
    expect(calloutFor('c172s', 'pull-up')).toBe('Pull up');
    expect(calloutFor('a320neo', 'gear')).toBe('Too low, gear');
    expect(calloutFor('da62', 'gear')).toBeNull();
  });

  it('warns of over-g and overspeed on the fighters, below stall and above gear', () => {
    expect(activeWarning({ ...quiet, overG: true })).toBe('over-g');
    expect(activeWarning({ ...quiet, overspeed: true })).toBe('overspeed');
    expect(activeWarning({ ...quiet, overG: true, stallWarning: true })).toBe('stall');
    expect(activeWarning({ ...quiet, overG: true, overspeed: true })).toBe('over-g');
    expect(activeWarning({ ...quiet, overspeed: true, hazard: 'gear' })).toBe('overspeed');
    expect(activeWarning({ ...quiet, overG: true, onGround: true })).toBeNull();
  });

  it('judges over-g against the published limits, outside the limiter tolerance of +-0.2 g', () => {
    expect(isOverG(9, 9, -3)).toBe(false);
    // A limiter-held pull overshoots by up to 0.2 g: no alarm.
    expect(isOverG(9.2, 9, -3)).toBe(false);
    expect(isOverG(7.7, 7.5, -3)).toBe(false);
    expect(isOverG(-3.2, 9, -3)).toBe(false);
    // A real pull-through beyond that does sound.
    expect(isOverG(9.35, 9, -3)).toBe(true);
    expect(isOverG(-3.35, 9, -3)).toBe(true);
    expect(isOverG(-5, 7.5, null)).toBe(false);
  });

  it('gives the fighters their warbling low-speed tone and the limit alerts', () => {
    for (const id of FIGHTER_IDS) {
      expect(STALL_ALERT_STYLE[id]).toBe('warble');
      expect(alertSoundFor(id, 'over-g')).toBe('over-g-beeper');
      expect(alertSoundFor(id, 'overspeed')).toBe('overspeed-tone');
      expect(calloutFor(id, 'over-g')).toBe('Over G, over G');
      expect(calloutFor(id, 'stall')).toBeNull();
    }
  });

  it('picks a sound for every alert of every type', () => {
    for (const id of AIRCRAFT_IDS) {
      expect(alertSoundFor(id, 'stall')).toBe(STALL_ALERT_STYLE[id]);
      expect(alertSoundFor(id, 'pull-up')).toBe('whoop');
      expect(alertSoundFor(id, 'terrain')).toBe('caution');
      expect(alertSoundFor(id, 'gear')).toBe('gear-horn');
    }
  });
});
