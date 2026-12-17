/**
 * InstrumentReadings: everything the cockpit instruments display, in the units their faces use,
 * read from the live telemetry once per instrument refresh. Pure; the painters draw only from
 * this object, and the e2e hook reports it, so a test sees exactly what was drawn.
 */
import { isaAtmosphere, type Atmosphere } from '@/sim/atmosphere';
import type { AircraftSpec, Telemetry } from '@/sim/types';
import {
  FPM_PER_MS,
  FT_PER_M,
  KT_PER_MS,
  flapIndication,
  gearIndication,
  slipBallOffset,
  turnRateDps,
  wrap360,
  type FlapIndication,
  type GearIndication,
} from './math';

/** Telemetry plus the engine's own additions that the instruments need. */
export interface InstrumentSource extends Telemetry {
  gearLeverDown: boolean;
  spoilerLever: number;
  parkingBrake: boolean;
}

export interface InstrumentReadings {
  /** Indicated airspeed, knots. */
  iasKt: number;
  tasKt: number;
  groundSpeedKt: number;
  mach: number;
  /** Altitude above mean sea level, feet (altimeter set to standard pressure). */
  altFt: number;
  /** Feet per minute, positive up. */
  vsFpm: number;
  pitchDeg: number;
  /** Positive right wing down. */
  rollDeg: number;
  /** True heading, degrees 0..360 (the simulation has no magnetic variation). */
  headingDeg: number;
  trackDeg: number;
  /** Rate of turn, degrees per second, positive right. */
  turnRateDps: number;
  /** Inclinometer ball, -1..1, positive right. */
  slipBall: number;
  /** Throttle / thrust lever position, 0..1. */
  throttle: number;
  /** Engine output 0..1 of rated (power fraction for pistons; shown as LOAD % on the DA62). */
  enginePower: number;
  /** Propeller RPM (pistons) or N1 percent (turbofans). */
  engineRpm: number;
  flaps: FlapIndication;
  gear: GearIndication;
  /** Speedbrake lever 0..1 and the spoilers' actual deflection 0..1. */
  spoilerLever: number;
  spoilerPos: number;
  /** Stall speed for the present configuration, knots IAS (low-speed band of the tapes). */
  stallSpeedKt: number;
  /** Vne / Vmo, knots. */
  maxSpeedKt: number;
  stallWarning: boolean;
  overspeed: boolean;
  onGround: boolean;
  parkingBrake: boolean;
  /** Wheel brakes applied, 0..1. */
  brake: number;
  latDeg: number;
  lonDeg: number;
  /** Aircraft mass, tonnes (gross weight on airliner pages). */
  grossWeightT: number;
  /** Simulated UTC time of day, hours (from the world clock). */
  utcHours: number;
  /** Static and total air temperature, degrees C (ISA at the aircraft's altitude; TAT adds ram rise). */
  satC: number;
  tatC: number;
  /** Angle of attack and sideslip, degrees (HUD flight-path marker, AoA indexer). */
  alphaDeg: number;
  betaDeg: number;
  /** Normal load factor, g, and the highest seen since this cockpit was shown (max-g memory). */
  gLoad: number;
  maxGLoad: number;
  /** Afterburning engines (null for types without): afterburner state, nozzle opening 0..1, power level 0..100, lever detent. */
  afterburner: 'off' | 'lighting' | 'lit' | null;
  afterburnerFraction: number;
  nozzle: number | null;
  powerLevel: number | null;
  leverDetent: number | null;
  /** Leading-edge flap angle, degrees (null when the flight model reports none). */
  lefDeg: number | null;
  /** A flight-control limiter (g or AoA) is reducing the pilot's command. */
  limiterActive: boolean;
  /** Where the pilot's head points, degrees (helmet display): positive right / up. */
  lookYawDeg: number;
  lookPitchDeg: number;
}

export function createReadings(spec: AircraftSpec): InstrumentReadings {
  return {
    iasKt: 0,
    tasKt: 0,
    groundSpeedKt: 0,
    mach: 0,
    altFt: 0,
    vsFpm: 0,
    pitchDeg: 0,
    rollDeg: 0,
    headingDeg: 0,
    trackDeg: 0,
    turnRateDps: 0,
    slipBall: 0,
    throttle: 0,
    enginePower: 0,
    engineRpm: 0,
    flaps: flapIndication(spec.flaps, 0, 0),
    gear: gearIndication(spec.geometry.gearRetractable, 1, true),
    spoilerLever: 0,
    spoilerPos: 0,
    stallSpeedKt: 0,
    maxSpeedKt: spec.published.maxSpeedKt,
    stallWarning: false,
    overspeed: false,
    onGround: true,
    parkingBrake: false,
    brake: 0,
    latDeg: 0,
    lonDeg: 0,
    grossWeightT: spec.defaultMassKg / 1000,
    utcHours: 0,
    satC: 15,
    tatC: 15,
    alphaDeg: 0,
    betaDeg: 0,
    gLoad: 1,
    maxGLoad: 1,
    afterburner: null,
    afterburnerFraction: 0,
    nozzle: null,
    powerLevel: null,
    leverDetent: null,
    lefDeg: null,
    limiterActive: false,
    lookYawDeg: 0,
    lookPitchDeg: 0,
  };
}

/** What the readings are computed from besides the telemetry. */
export interface ReadingExtras {
  /** Body angular rates [p, q, r], rad/s. */
  omega: readonly number[];
  massKg: number;
  utcHours: number;
  /** Head direction, degrees (positive right / up); omitted = straight ahead. */
  look?: { yawDeg: number; pitchDeg: number };
}

const atmosphere: Atmosphere = { temperatureK: 0, pressurePa: 0, densityKgM3: 0, speedOfSoundMs: 0 };
const KELVIN = 273.15;
/** Recovery of the total temperature probe: TAT = SAT (1 + 0.2 M^2) for a perfect probe. */
const RAM_RISE_FACTOR = 0.2;

/** Fills `out` from the live values. */
export function updateReadings(
  spec: AircraftSpec,
  source: InstrumentSource,
  extras: ReadingExtras,
  out: InstrumentReadings,
): InstrumentReadings {
  out.iasKt = source.iasMs * KT_PER_MS;
  out.tasKt = source.tasMs * KT_PER_MS;
  out.groundSpeedKt = source.groundSpeedMs * KT_PER_MS;
  out.mach = source.mach;
  out.altFt = source.altMslM * FT_PER_M;
  out.vsFpm = source.verticalSpeedMs * FPM_PER_MS;
  out.pitchDeg = source.pitchDeg;
  out.rollDeg = source.rollDeg;
  out.headingDeg = wrap360(source.headingDeg);
  out.trackDeg = wrap360(source.trackDeg);
  out.turnRateDps = turnRateDps(extras.omega, source.pitchDeg, source.rollDeg);
  out.slipBall = slipBallOffset(source.betaDeg);
  out.throttle = source.throttle;
  out.enginePower = source.enginePower;
  out.engineRpm = source.engineRpm;
  out.flaps = flapIndication(spec.flaps, source.flapIndex, source.flapPos);
  out.gear = gearIndication(spec.geometry.gearRetractable, source.gearPos, source.gearLeverDown);
  out.spoilerLever = source.spoilerLever;
  out.spoilerPos = source.spoilerPos;
  out.stallSpeedKt = source.stallSpeedMs * KT_PER_MS;
  out.maxSpeedKt = spec.published.maxSpeedKt;
  out.stallWarning = source.stallWarning;
  out.overspeed = source.overspeed;
  out.onGround = source.onGround;
  out.parkingBrake = source.parkingBrake;
  out.brake = source.brake;
  out.latDeg = source.latDeg;
  out.lonDeg = source.lonDeg;
  out.grossWeightT = extras.massKg / 1000;
  out.utcHours = extras.utcHours;
  isaAtmosphere(source.altMslM, 0, atmosphere);
  out.satC = atmosphere.temperatureK - KELVIN;
  out.tatC = atmosphere.temperatureK * (1 + RAM_RISE_FACTOR * source.mach * source.mach) - KELVIN;
  out.alphaDeg = source.alphaDeg;
  out.betaDeg = source.betaDeg;
  out.gLoad = source.gLoad;
  out.maxGLoad = Math.max(out.maxGLoad, source.gLoad);
  out.afterburner = source.afterburner ?? null;
  out.afterburnerFraction = source.afterburnerFraction ?? 0;
  out.nozzle = source.nozzle ?? null;
  out.powerLevel = source.powerLevel ?? null;
  out.leverDetent = source.leverDetent ?? null;
  out.lefDeg = source.lefDeg ?? null;
  out.limiterActive = source.limiterActive ?? false;
  out.lookYawDeg = extras.look?.yawDeg ?? 0;
  out.lookPitchDeg = extras.look?.pitchDeg ?? 0;
  return out;
}

/**
 * A compact fingerprint of the readings at display resolution: two refreshes with the same key
 * draw the same picture, so the texture is neither redrawn nor uploaded.
 */
export function readingsKey(r: InstrumentReadings): string {
  return [
    r.iasKt.toFixed(1),
    r.altFt.toFixed(0),
    r.vsFpm.toFixed(0),
    r.pitchDeg.toFixed(2),
    r.rollDeg.toFixed(2),
    r.headingDeg.toFixed(1),
    r.trackDeg.toFixed(0),
    r.turnRateDps.toFixed(1),
    r.slipBall.toFixed(2),
    r.throttle.toFixed(3),
    r.enginePower.toFixed(3),
    r.engineRpm.toFixed(0),
    r.flaps.selectedIndex,
    r.flaps.position.toFixed(3),
    r.gear.position.toFixed(3),
    r.gear.leverDown ? 1 : 0,
    r.spoilerLever.toFixed(2),
    r.spoilerPos.toFixed(2),
    r.stallSpeedKt.toFixed(0),
    r.stallWarning ? 1 : 0,
    r.overspeed ? 1 : 0,
    r.groundSpeedKt.toFixed(0),
    r.tasKt.toFixed(0),
    r.mach.toFixed(3),
    r.parkingBrake ? 1 : 0,
    r.brake.toFixed(1),
    r.latDeg.toFixed(4),
    r.lonDeg.toFixed(4),
    r.grossWeightT.toFixed(1),
    Math.floor(r.utcHours * 60),
    r.tatC.toFixed(0),
    r.alphaDeg.toFixed(1),
    r.betaDeg.toFixed(1),
    r.gLoad.toFixed(2),
    r.maxGLoad.toFixed(1),
    r.afterburner ?? '-',
    r.afterburnerFraction.toFixed(2),
    r.nozzle === null ? '-' : r.nozzle.toFixed(2),
    r.powerLevel === null ? '-' : r.powerLevel.toFixed(0),
    r.lefDeg === null ? '-' : r.lefDeg.toFixed(0),
    r.limiterActive ? 1 : 0,
    r.lookYawDeg.toFixed(1),
    r.lookPitchDeg.toFixed(1),
  ].join('|');
}
