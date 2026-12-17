/**
 * What the aircraft should sound like right now, as plain numbers: the pure half of the sound
 * engine (AudioSystem.ts turns these into Web Audio node parameters). Unit-tested in
 * tests/unit/audio/params.test.ts.
 *
 * Engine acoustics, per type (published engine / propeller data; "about" marks estimates):
 *   - Piston: firing frequency = engine rpm / 60 * cylinders / 2 (a four-stroke cylinder fires
 *     every second revolution); propeller blade-pass frequency = prop rpm / 60 * blades.
 *   - Turbofan: fan blade-pass tone = N1 rpm / 60 * fan blades (the "whine" of an approach), plus
 *     "buzz-saw" multiple pure tones at shaft-rate harmonics once the fan tips go supersonic
 *     (high N1, take-off and climb), over broadband jet-mixing "roar".
 *   - Afterburning turbofan (fighters): compressor whine from the low-pressure spool, a much
 *     louder and lower jet roar (low bypass ratio, hot fast exhaust) and, with the afterburner
 *     lit, a deep reheat roar with crackle whose level follows the afterburner fraction, plus a
 *     thump when it lights.
 * Telemetry.engineRpm is the propeller rpm for pistons, N1 percent for turbofans and core RPM
 * percent for afterburning turbofans.
 */
import type { AircraftId } from '@/sim/types';

export type EngineSoundKind = 'piston' | 'diesel' | 'turbofan' | 'afterburning-turbofan';

export interface PistonSoundProfile {
  kind: 'piston' | 'diesel';
  engines: number;
  cylinders: number;
  /** Engine (crankshaft) rpm per propeller rpm (reduction gearbox; 1 = direct drive). */
  gearRatio: number;
  propBlades: number;
  /** Pitch spread between the engines of a twin, cents (unsynchronised propellers beat). */
  detuneCents: number;
  /** Where the numbers come from. */
  source: string;
}

export interface TurbofanSoundProfile {
  kind: 'turbofan';
  engines: number;
  fanBlades: number;
  /** Fan (low-pressure spool) rpm at N1 = 100 %. */
  n1RpmAt100: number;
  detuneCents: number;
  source: string;
}

export interface AfterburningSoundProfile {
  kind: 'afterburning-turbofan';
  engines: number;
  /** Blades of the first fan stage (its blade-pass tone is the whine). */
  fanBlades: number;
  /** Low-pressure spool rpm at 100 % core speed (the fan tone scales with the reported core RPM). */
  fanRpmAt100: number;
  detuneCents: number;
  source: string;
}

export type EngineSoundProfile = PistonSoundProfile | TurbofanSoundProfile | AfterburningSoundProfile;

export const ENGINE_SOUND_PROFILES: Record<AircraftId, EngineSoundProfile> = {
  c172s: {
    kind: 'piston',
    engines: 1,
    cylinders: 4,
    gearRatio: 1,
    propBlades: 2,
    detuneCents: 0,
    source: 'Lycoming IO-360-L2A, 4 cylinders, direct drive; McCauley 2-blade fixed-pitch propeller (172S POH).',
  },
  da62: {
    kind: 'diesel',
    engines: 2,
    cylinders: 4,
    gearRatio: 1.69,
    propBlades: 3,
    detuneCents: 9,
    source: 'Austro Engine AE330, 4-cylinder turbo-diesel, reduction gearbox 1.69:1; MT 3-blade constant-speed propellers (EASA TCDS).',
  },
  a320neo: {
    kind: 'turbofan',
    engines: 2,
    fanBlades: 18,
    n1RpmAt100: 3_894,
    detuneCents: 6,
    source: 'CFM LEAP-1A: 18 woven-composite fan blades; N1 100 % = 3 894 rpm (EASA TCDS E.110, about).',
  },
  b789: {
    kind: 'turbofan',
    engines: 2,
    fanBlades: 18,
    n1RpmAt100: 2_560,
    detuneCents: 5,
    source: 'GE GEnx-1B: 18 composite fan blades; N1 100 % = 2 560 rpm (EASA TCDS, about).',
  },
  a359: {
    kind: 'turbofan',
    engines: 2,
    fanBlades: 22,
    n1RpmAt100: 2_700,
    detuneCents: 5,
    source: 'Rolls-Royce Trent XWB-84: 22 titanium fan blades; LP spool 100 % about 2 700 rpm.',
  },
  // Fighters: the engine counts and models are published (aircraft data); fan blade counts and
  // spool speeds are not, in any source we reached, so these are ESTIMATES in the usual range of
  // military low-bypass fans (first stage 20-40 blades, LP spool 7 000-14 000 rpm).
  f16c: {
    kind: 'afterburning-turbofan',
    engines: 1,
    fanBlades: 30,
    fanRpmAt100: 7_900,
    detuneCents: 0,
    source: 'GE F110-GE-129, one engine (published); 3-stage fan, blade count and LP speed ESTIMATES.',
  },
  fa18e: {
    kind: 'afterburning-turbofan',
    engines: 2,
    fanBlades: 26,
    fanRpmAt100: 12_000,
    detuneCents: 7,
    source: 'GE F414-GE-400, two engines (published); 3-stage fan, blade count and LP speed ESTIMATES.',
  },
  f35a: {
    kind: 'afterburning-turbofan',
    engines: 1,
    fanBlades: 28,
    fanRpmAt100: 10_000,
    detuneCents: 0,
    source: 'Pratt & Whitney F135-PW-100, one engine (published); 3-stage fan, blade count and LP speed ESTIMATES.',
  },
  typhoon: {
    kind: 'afterburning-turbofan',
    engines: 2,
    fanBlades: 24,
    fanRpmAt100: 11_000,
    detuneCents: 7,
    source: 'Eurojet EJ200, two engines (published); 3-stage fan, blade count and LP speed ESTIMATES.',
  },
  su27: {
    kind: 'afterburning-turbofan',
    engines: 2,
    fanBlades: 34,
    fanRpmAt100: 9_000,
    detuneCents: 8,
    source: 'Saturn AL-31F, two engines (published); 4-stage fan, blade count and LP speed ESTIMATES.',
  },
};

/** Live inputs the sound depends on (a subset of the flight telemetry). */
export interface SoundInputs {
  /** Propeller rpm (pistons) or N1 percent (turbofans). */
  engineRpm: number;
  /** Engine output 0..1 of rated. */
  enginePower: number;
  /** True airspeed, m/s. */
  tasMs: number;
  groundSpeedMs: number;
  onGround: boolean;
  /** False once the aircraft has crashed (the engine has stopped). */
  running: boolean;
  /** 'cockpit' muffles the engine of an airliner (the engines are far behind and outside). */
  view: 'external' | 'cockpit';
  /** Afterburning turbofans: afterburner state and its share of the thrust range 0..1. */
  afterburner?: 'off' | 'lighting' | 'lit';
  afterburnerFraction?: number;
}

export interface PistonVoiceParams {
  kind: 'piston' | 'diesel';
  /** Combustion pulses per second of ONE engine. */
  firingHz: number;
  /** Propeller blade-pass frequency, Hz. */
  propHz: number;
  /** Overall level 0..1. */
  gain: number;
  /** Low-pass cut-off of the exhaust note: dull at idle, open at full power, Hz. */
  brightnessHz: number;
  /** Share of the level in the noisy exhaust / combustion part, 0..1. */
  noiseShare: number;
  /** Turbocharger whistle (diesel), Hz, and its level 0..1. */
  turboHz: number;
  turboGain: number;
}

export interface TurbofanVoiceParams {
  kind: 'turbofan';
  /** Fan blade-pass tone, Hz. */
  fanHz: number;
  fanGain: number;
  /** Fan shaft rotation frequency (buzz-saw fundamental), Hz. */
  shaftHz: number;
  buzzGain: number;
  /** Broadband jet roar level and its low-pass cut-off. */
  roarGain: number;
  roarCutoffHz: number;
  /** Low rumble felt more than heard. */
  rumbleGain: number;
}

export interface AfterburningVoiceParams {
  kind: 'afterburning-turbofan';
  /** Fan blade-pass whine, Hz, and its level. */
  fanHz: number;
  fanGain: number;
  /** Dry jet roar level and its low-pass cut-off. */
  roarGain: number;
  roarCutoffHz: number;
  rumbleGain: number;
  /** Reheat roar (lit afterburner): level, low-pass cut-off, and the crackle on top. */
  abGain: number;
  abCutoffHz: number;
  crackleGain: number;
}

export type EngineVoiceParams = PistonVoiceParams | TurbofanVoiceParams | AfterburningVoiceParams;

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Combustion pulses per second for an engine turning a propeller at `propRpm`. */
export function pistonFiringHz(profile: PistonSoundProfile, propRpm: number): number {
  return ((Math.max(propRpm, 0) * profile.gearRatio) / 60) * (profile.cylinders / 2);
}

export function propBladePassHz(profile: PistonSoundProfile, propRpm: number): number {
  return (Math.max(propRpm, 0) / 60) * profile.propBlades;
}

/** Fan blade-pass frequency at an N1 percentage. */
export function fanBladePassHz(profile: TurbofanSoundProfile, n1Percent: number): number {
  return fanShaftHz(profile, n1Percent) * profile.fanBlades;
}

export function fanShaftHz(profile: TurbofanSoundProfile, n1Percent: number): number {
  return ((Math.max(n1Percent, 0) / 100) * profile.n1RpmAt100) / 60;
}

/** The engine voice for the current state, or null when the engine is not running. */
export function engineVoiceParams(profile: EngineSoundProfile, input: SoundInputs): EngineVoiceParams | null {
  if (!input.running || !(input.engineRpm > 0)) {
    return null;
  }
  const power = clamp01(input.enginePower);
  if (profile.kind === 'afterburning-turbofan') {
    const rpm = clamp01(input.engineRpm / 100);
    const cockpit = input.view === 'cockpit';
    // Core speed idles near 65-70 %: the dry roar grows steeply towards MIL.
    const dry = clamp01((input.engineRpm - 55) / 45);
    const lit = input.afterburner === 'lit';
    const ab = lit ? clamp01(input.afterburnerFraction ?? 0) : 0;
    const abLevel = lit ? 0.35 + 0.65 * ab : 0;
    return {
      kind: 'afterburning-turbofan',
      fanHz: ((rpm * profile.fanRpmAt100) / 60) * profile.fanBlades,
      fanGain: (cockpit ? 0.05 : 0.22) * (0.3 + 0.7 * rpm),
      roarGain: (cockpit ? 0.3 : 0.75) * (0.12 + 0.88 * dry ** 2),
      roarCutoffHz: 350 + 1_900 * dry ** 2,
      rumbleGain: 0.25 + 0.55 * power,
      abGain: (cockpit ? 0.45 : 0.95) * abLevel,
      abCutoffHz: 450 + 900 * ab,
      crackleGain: (cockpit ? 0.08 : 0.3) * abLevel,
    };
  }
  if (profile.kind === 'turbofan') {
    const n1 = input.engineRpm;
    const n1Fraction = clamp01(n1 / 100);
    const cockpit = input.view === 'cockpit';
    // Fan tone dominates at approach and mid thrust; buzz-saw appears with supersonic fan tips.
    const buzz = clamp01((n1 - 80) / 12);
    return {
      kind: 'turbofan',
      fanHz: fanBladePassHz(profile, n1),
      fanGain: (cockpit ? 0.08 : 0.35) * (0.35 + 0.65 * Math.sqrt(n1Fraction)),
      shaftHz: fanShaftHz(profile, n1),
      buzzGain: (cockpit ? 0.05 : 0.25) * buzz,
      roarGain: (cockpit ? 0.25 : 0.6) * (0.12 + 0.88 * n1Fraction ** 3),
      roarCutoffHz: 300 + 2_700 * n1Fraction ** 2,
      rumbleGain: 0.2 + 0.5 * power,
    };
  }
  const rpm = input.engineRpm;
  return {
    kind: profile.kind,
    firingHz: pistonFiringHz(profile, rpm),
    propHz: propBladePassHz(profile, rpm),
    gain: 0.35 + 0.55 * power,
    brightnessHz: (profile.kind === 'diesel' ? 700 : 450) + 2_400 * power,
    noiseShare: profile.kind === 'diesel' ? 0.35 : 0.25,
    turboHz: profile.kind === 'diesel' ? 1_800 + 2_600 * power : 0,
    turboGain: profile.kind === 'diesel' ? 0.04 + 0.08 * power : 0,
  };
}

export interface NoiseParams {
  gain: number;
  /** Centre / cut-off frequency of the noise filter, Hz. */
  frequencyHz: number;
}

/**
 * Wind (airflow) noise: level rises with dynamic pressure (speed squared) and the hiss gets
 * brighter with speed. Silent below a walking pace.
 */
export function windNoiseParams(tasMs: number, view: 'external' | 'cockpit'): NoiseParams {
  const speed = Math.max(tasMs, 0);
  const q = clamp01((speed / 140) ** 2);
  return {
    gain: (view === 'cockpit' ? 0.45 : 0.6) * q * (speed < 2 ? speed / 2 : 1),
    frequencyHz: 250 + 9 * Math.min(speed, 250),
  };
}

/** Tyre rumble while rolling on the ground. */
export function rollingNoiseParams(onGround: boolean, groundSpeedMs: number): NoiseParams {
  if (!onGround) {
    return { gain: 0, frequencyHz: 120 };
  }
  const speed = Math.max(groundSpeedMs, 0);
  return { gain: 0.5 * clamp01(speed / 40), frequencyHz: 90 + 4 * Math.min(speed, 80) };
}

/** Squeal + thump strength 0..1 of a touchdown at a sink rate (m/s); 0 for a greased landing below 0.15 m/s. */
export function touchdownStrength(sinkMs: number): number {
  return clamp01((sinkMs - 0.15) / 2.5);
}

export type AudioGroup = 'engine' | 'environment' | 'warnings';

export interface AudioLevels {
  master: number;
  engine: number;
  environment: number;
  warnings: number;
  muted: boolean;
}

/** Gain of a sound group from the player's settings: 0 when muted, else master * group. */
export function groupGain(levels: AudioLevels, group: AudioGroup): number {
  if (levels.muted) {
    return 0;
  }
  return clamp01(levels.master) * clamp01(levels[group]);
}

/** Whether anything should be heard: not when muted, at zero master volume, while paused or while the page is hidden. */
export function isAudible(levels: AudioLevels, paused: boolean, hidden: boolean): boolean {
  return !levels.muted && !paused && !hidden && levels.master > 0;
}

export type WarningId = 'pull-up' | 'terrain' | 'obstacle' | 'stall' | 'over-g' | 'overspeed' | 'gear';

/** Highest priority first: the one alert that sounds when several apply (as in real warning systems). */
export const WARNING_PRIORITY: readonly WarningId[] = ['pull-up', 'terrain', 'obstacle', 'stall', 'over-g', 'overspeed', 'gear'];

/**
 * How each type announces a stall: a reed horn (Cessna), an electric horn, Airbus's "cricket" +
 * voice, Boeing's stick shaker, and the fighters' warbling low-speed / angle-of-attack tone.
 */
export type StallAlertStyle = 'reed-horn' | 'electric-horn' | 'cricket' | 'stick-shaker' | 'warble';

export const STALL_ALERT_STYLE: Record<AircraftId, StallAlertStyle> = {
  c172s: 'reed-horn',
  da62: 'electric-horn',
  a320neo: 'cricket',
  b789: 'stick-shaker',
  a359: 'cricket',
  f16c: 'warble',
  fa18e: 'warble',
  f35a: 'warble',
  typhoon: 'warble',
  su27: 'warble',
};


export interface WarningInputs {
  hazard: 'pull-up' | 'terrain' | 'obstacle' | 'gear' | null;
  stallWarning: boolean;
  onGround: boolean;
  crashed: boolean;
  /** Fighters only: load factor beyond the type's limit, and speed beyond its limit. */
  overG?: boolean;
  overspeed?: boolean;
}

/**
 * How far past a published g limit the load factor must go before the over-g alarm sounds. The
 * flight control systems hold the limits to +-0.2 g (JETS.md; tests/unit/sim/fighters/glimit.test.ts),
 * so an ordinary pull to the limiter stays quiet and the alarm means a real pull-through.
 */
export const OVER_G_ALARM_MARGIN = 0.3;

/** True when a load factor is beyond a fighter's published limits (the negative one where published) by more than the limiter's tolerance. */
export function isOverG(gLoad: number, limitPos: number, limitNeg: number | null): boolean {
  return gLoad > limitPos + OVER_G_ALARM_MARGIN || (limitNeg !== null && gLoad < limitNeg - OVER_G_ALARM_MARGIN);
}

/** The alert that should be sounding now, or null. */
export function activeWarning(input: WarningInputs): WarningId | null {
  if (input.crashed) {
    return null;
  }
  const active = new Set<WarningId>();
  if (input.hazard !== null) {
    active.add(input.hazard);
  }
  if (input.stallWarning && !input.onGround) {
    active.add('stall');
  }
  if (input.overG === true && !input.onGround) {
    active.add('over-g');
  }
  if (input.overspeed === true) {
    active.add('overspeed');
  }
  for (const id of WARNING_PRIORITY) {
    if (active.has(id)) {
      return id;
    }
  }
  return null;
}

/** The sound of each alert: the stall warning of the type, the GPWS "whoop", a terrain caution, the gear horn. */
export type AlertSoundId = StallAlertStyle | 'whoop' | 'caution' | 'gear-horn' | 'over-g-beeper' | 'overspeed-tone';

export function alertSoundFor(id: AircraftId, warning: WarningId): AlertSoundId {
  switch (warning) {
    case 'stall':
      return STALL_ALERT_STYLE[id];
    case 'pull-up':
      return 'whoop';
    case 'gear':
      return 'gear-horn';
    case 'over-g':
      return 'over-g-beeper';
    case 'overspeed':
      return 'overspeed-tone';
    case 'terrain':
    case 'obstacle':
      return 'caution';
  }
}

/** Words of the voice alerts. */
export const WARNING_CALLOUTS: Record<WarningId, string> = {
  'pull-up': 'Pull up',
  terrain: 'Terrain, terrain',
  obstacle: 'Obstacle, obstacle',
  stall: 'Stall, stall',
  'over-g': 'Over G, over G',
  overspeed: 'Overspeed',
  gear: 'Too low, gear',
};

/**
 * The words spoken with an alert, or null for a tone / horn only. Airliners speak every alert
 * (EGPWS, Airbus "STALL"; the 787's stall warning is the stick shaker alone). The light aircraft's
 * terrain awareness (Garmin TAWS) speaks the terrain alerts; their stall and gear warnings are horns.
 */
export function calloutFor(id: AircraftId, warning: WarningId): string | null {
  if (warning === 'stall') {
    return STALL_ALERT_STYLE[id] === 'cricket' ? WARNING_CALLOUTS.stall : null;
  }
  if (warning === 'gear') {
    return ENGINE_SOUND_PROFILES[id].kind === 'turbofan' ? WARNING_CALLOUTS.gear : null;
  }
  // Pull-up and terrain everywhere; over-g and overspeed only arise on the fighters, whose voice
  // warning systems announce them.
  return WARNING_CALLOUTS[warning];
}
