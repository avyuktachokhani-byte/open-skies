/**
 * Boeing F/A-18E Super Hornet (single seat) with two General Electric F414-GE-400 — published
 * figures and airframe geometry. Flight only: no weapons, no stores, no wingtip missiles.
 *
 * Sources (ids as in the jets-research figures table):
 *  [WPSH]    Wikipedia, Boeing F/A-18E/F Super Hornet, specifications (cites the US Navy fact file
 *            and the F/A-18E/F NATOPS manual).
 *  [AWSH]    Aerospaceweb.org F/A-18E/F data (sea-level maximum speed (C), ceiling).
 *  [FI2000]  Flight International, M. Gerzanics, "Extreme manoeuvres", 11 Jul 2000: flight test of
 *            an F/A-18F (two-seat) with VFA-122 — g schedule, AoA behaviour, roll-rate limit,
 *            approach, take-off and landing figures, flap settings, speedbrake function, 780 kt limit.
 *  [FI2013]  Flight International, Feb 2013 ("no angle of attack limits in any symmetric configuration").
 *  [GEF414]  GE Aerospace F414 page (thrust class 22,000 lb); [WPF414] Wikipedia F414 (MIL 13,000 lbf).
 *  [NATOPSQ] NATOPS as quoted on a simulator forum (flap angles HALF 30 deg, FULL 45 deg): C, unverified.
 *  [CC0M]    Geometry no source above gives (gear track and wheelbase, stations, heights, eye,
 *            nozzles) was MEASURED from the CC0 visual model "Boeing F/A-18E Super Hornet" (Sketchfab
 *            user mgg8) whose span (13.60 m), length (18.31 m) and height (4.89 m) agree with the
 *            published figures to 0.2 %. An artist's model, not a drawing: every such number is an
 *            ESTIMATE.
 */

import type { AircraftData, FlapSetting } from '../../types';
import {
  bodyPoint,
  gearContact,
  LB_TO_KG,
  LBF_TO_KN,
  oneGSpeedKt,
  stratosphereKtas,
  type AircraftDimensions,
  type GroundStance,
} from './stance';

/** ESTIMATE [CC0M]: nose wheel 5.48 m, main wheels 11.67 m aft of the nose; track 3.04 m. */
const NOSE_GEAR_STATION_M = 5.48;
const MAIN_STATION_M = 11.67;
const TRACK_M = 3.04;

/**
 * Parked stance, all ESTIMATES: no CG position is published, so the nominal CG is placed to put
 * 12 % of the weight on the nose wheel; fuselage reference line level; CG height on the engine
 * axis; 0.10 m strut-and-tyre compression at rest.
 */
const STANCE: GroundStance = {
  cgStationM: Math.round((MAIN_STATION_M - 0.12 * (MAIN_STATION_M - NOSE_GEAR_STATION_M)) * 100) / 100,
  cgHeightM: 1.85,
  groundPitchDeg: 0,
  gearStaticDeflectionM: 0.1,
};

export const FA18E_DIMENSIONS: AircraftDimensions = {
  // ESTIMATE [CC0M]: not published in any opened source.
  wheelbaseM: Math.round((MAIN_STATION_M - NOSE_GEAR_STATION_M) * 100) / 100,
  trackM: TRACK_M,
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

/** [WPSH] span 44 ft 8.5 in (13.62 m, over the wingtip launchers), length 60 ft 1.25 in, height 16 ft. */
const SPAN_M = 13.62;
const LENGTH_M = 18.31;
const HEIGHT_M = 4.88;
const WING_AREA_M2 = Math.round(500 * 0.09290304 * 100) / 100;

/**
 * FLAP switch AUTO / HALF / FULL [FI2000]: AUTO up and away (leading- and trailing-edge flaps
 * scheduled by the flight-control computers), HALF for take-off, FULL for landing. The maximum
 * trailing-edge deflections, HALF 30 deg and FULL 45 deg, are NATOPS as quoted on a forum
 * [NATOPSQ] (C, unverified).
 */
const FLAPS: FlapSetting[] = [
  { label: 'AUTO', deg: 0, position: 0 },
  { label: 'HALF', deg: 30, position: 30 / 45 },
  { label: 'FULL', deg: 45, position: 1 },
];

const DESIGN_CRUISE_MACH = 0.85;
const MTOW_KG = Math.round(66000 * LB_TO_KG);
/**
 * [FI2000] approach: 121 kt, flaps FULL, on-speed AoA 8.1 deg, F model with 1,090 kg of fuel on a
 * 14,500 kg zero-fuel weight, i.e. about 15,590 kg (DERIVED by jets-research).
 */
const APPROACH_MASS_KG = 15590;
/**
 * ESTIMATE: no lift data for the type is published. Its maximum usable lift coefficient is taken
 * as the F-16's at its AoA limit (CL 1.56, NASA TP-1538 Fig. 9). Check: the published approach at
 * 121 kt needs CL 1.39 (DERIVED), below this value as it must be.
 */
const CL_MAX_ESTIMATE = 1.56;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);

export const FA18E_DATA: AircraftData = {
  id: 'fa18e',
  name: 'F/A-18E Super Hornet',
  manufacturer: 'Boeing',
  short: 'F/A-18E',
  category: 'fighter',
  published: {
    // [FI2000] 29,900 kg; [WPSH] 66,000 lb (29,937 kg).
    mtowKg: MTOW_KG,
    // [WPSH] 32,081 lb (14,552 kg).
    emptyKg: Math.round(32081 * LB_TO_KG),
    // [WPSH] 500 ft2 (46.45 m2); Flight 2000: 46 m2.
    wingAreaM2: WING_AREA_M2,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    heightM: HEIGHT_M,
    engine: {
      kind: 'afterburning-turbofan',
      count: 2,
      model: 'General Electric F414-GE-400',
      // [GEF414] "thrust class 22,000 lb" (97.9 kN) with afterburner.
      thrustKn: Math.round(22000 * LBF_TO_KN * 100) / 100,
      // [WPF414] military (dry) 13,000 lbf.
      dryThrustKn: Math.round(13000 * LBF_TO_KN * 100) / 100,
    },
    // ESTIMATE: 1-g speed at CL 1.56 (see CL_MAX_ESTIMATE), sea level, MTOW.
    stallCleanKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    // ESTIMATE: the same CL at the published approach mass (FULL flap increment not published).
    stallLandingKt: Math.round(oneGSpeedKt(APPROACH_MASS_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    stallLandingMassKg: APPROACH_MASS_KG,
    cruiseMach: DESIGN_CRUISE_MACH,
    cruiseAltFt: 36089,
    cruiseKtas: stratosphereKtas(DESIGN_CRUISE_MACH),
    // [FI2000] "the published 780 kt limit" (calibrated airspeed assumed; the article does not say).
    maxSpeedKt: 780,
    mmo: 1.8,
    // [AWSH] 50,000 ft ([WPSH] 52,300 ft).
    serviceCeilingFt: 50000,
    // [WPSH] 44,882 ft/min, conditions not stated, poorly sourced (C).
    climbRateFpm: 44882,
    seats: '1',
    fighter: {
      // The climb rate is C grade (conditions not stated, poorly sourced).
      unverified: ['climbRateFpm'],
      // [WPSH] 1,030 kt clean at 40,000 ft = Mach 1.8 ([AWSH] the same).
      maxMach: 1.8,
      maxMachAltFt: 40000,
      // [WPSH] Mach 1.06, 700 kt at sea level (from the Navy SAC; B). [AWSH] gives Mach 1.1 (835 mph,
      // 725.6 kt; C), not used.
      maxSeaLevelKtas: 700,
      // [FI2000] 7.5 g below 19,140 kg, decreasing with weight, never less than 5.5 g at maximum weight.
      gLimitPos: 7.5,
      gSchedule: { fullLimitUpToKg: 19140, limitAtMtowG: 5.5 },
      // Not published in any opened source.
      gLimitNeg: null,
      // [FI2013] no AoA limiter in symmetric flight; [FI2000] full aft stick stabilises at 48 deg (70 KIAS).
      aoaLimitDeg: null,
      maxStickAoaDeg: 48,
      // [FI2000] control laws limit roll rate to 225 deg/s air-to-air (150 deg/s with tanks or stores).
      rollRateDegS: 225,
      rollRateNote: 'control-law limit in the air-to-air configuration (Flight International 2000)',
      approach: { kcas: 121, massKg: APPROACH_MASS_KG, aoaDeg: 8.1, flapLabel: 'FULL' },
      // [FI2000] (F model) maximum afterburner, 16,000 kg, HALF flaps, 8 kt headwind: ground roll
      // 365 m (1,200 ft), rotation 120 kt, lift-off about 125 kt, 13 s after brake release.
      takeoff: {
        groundRollM: 365,
        liftoffTimeS: 13,
        massKg: 16000,
        reheat: true,
        flapLabel: 'HALF',
        headwindKt: 8,
        rotateKcas: 120,
        liftoffKcas: 125,
      },
      // [FI2000] less than 610 m (2,000 ft) touchdown to stop, 8 kt headwind, from 100 kt.
      landingRoll: { m: 610, chute: false, headwindKt: 8 },
      // [WPSH] 14,700 lb (Flight 2000: 6,675 kg).
      internalFuelKg: Math.round(14700 * LB_TO_KG),
      // Carrier aircraft: arresting hook, no brake parachute [FI2000] (C).
      dragChute: false,
      notPublished: [
        {
          field: 'stallCleanKt',
          kind: 'estimate',
          basis: '1-g speed at CL 1.56 (the F-16 value at its AoA limit, NASA TP-1538), sea level, MTOW; no lift data published',
        },
        {
          field: 'stallLandingKt',
          kind: 'estimate',
          basis: 'same CL 1.56 at the 15,590 kg approach mass; the FULL-flap lift increment is not published',
        },
        {
          field: 'stallLandingMassKg',
          kind: 'derived',
          basis: 'approach mass of Flight International 2000 (14,500 kg zero-fuel + 1,090 kg fuel)',
        },
        { field: 'cruiseKtas', kind: 'design-point', basis: 'Mach 0.85 at 36,089 ft; no cruise figure is published' },
        { field: 'cruiseMach', kind: 'design-point', basis: 'Mach 0.85 subsonic transit; not published' },
        { field: 'cruiseAltFt', kind: 'design-point', basis: '36,089 ft (ISA tropopause); not published' },
      ],
    },
    sources: [
      {
        label: '[WPSH] Wikipedia, Boeing F/A-18E/F Super Hornet, specifications (US Navy fact file, NATOPS)',
        url: 'https://en.wikipedia.org/wiki/Boeing_F/A-18E/F_Super_Hornet',
      },
      {
        label: '[AWSH] Aerospaceweb.org F/A-18E/F Super Hornet data (ceiling, sea-level speed)',
        url: 'https://aerospaceweb.org/aircraft/fighter/f18ef/',
      },
      {
        label: '[FI2000] Flight International, "Extreme manoeuvres", F/A-18F flight test, 11 Jul 2000',
        url: 'https://www.flightglobal.com/extreme-manoeuvres/32869.article',
      },
      {
        label: '[FI2013] Flight International, F-35 kinematics compared with Typhoon and Super Hornet, Feb 2013',
        url: 'https://www.flightglobal.com/in-focus-lockheed-claims-f-35-kinematics-better-than-or-equal-to-typhoon-or-super-hornet/108711.article',
      },
      {
        label: '[GEF414] GE Aerospace, F414 engine specifications (thrust class 22,000 lb)',
        url: 'https://www.geaerospace.com/military/engines/f414',
      },
      {
        label: '[WPF414] Wikipedia, General Electric F414 (military thrust 13,000 lbf)',
        url: 'https://en.wikipedia.org/wiki/General_Electric_F414',
      },
      {
        label: '[NATOPSQ] NATOPS flap angles as quoted on a simulator forum (HALF 30, FULL 45 deg): C, unverified',
        url: 'https://forum.dcs.world/topic/204031-flap-switch-and-fcs-behaviour',
      },
      {
        label:
          '[CC0M] ESTIMATE: gear, stations, heights, eye and nozzles measured from the CC0 visual model by mgg8 (not a published drawing)',
        url: 'https://sketchfab.com/3d-models/5a72885fa3c34471a32db3d0d12c7fda',
      },
    ],
  },
  flaps: FLAPS,
  // [FI2000] no speedbrake panel: the speedbrake function deflects several control surfaces.
  hasSpoilers: true,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, NOSE_GEAR_STATION_M, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_M / 2), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_M / 2), steerable: false, braked: true },
    ],
    gearRetractable: true,
    // ESTIMATES [CC0M] except span, length and height.
    hull: [
      { id: 'nose', pos: P(0, 0, 1.6) }, // radome tip
      { id: 'tail', pos: P(17.3, 0, 1.45) }, // aft fuselage between the nozzles, lower edge
      { id: 'wingtipL', pos: P(12.2, -SPAN_M / 2, 1.95) }, // outer edge of the (empty) launcher
      { id: 'wingtipR', pos: P(12.2, SPAN_M / 2, 1.95) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.35) },
      { id: 'finTipL', pos: P(15.7, -1.87, HEIGHT_M) }, // twin fins canted outwards
      { id: 'finTipR', pos: P(15.7, 1.87, HEIGHT_M) },
      { id: 'tailplaneTipL', pos: P(17.8, -3.45, 1.8) },
      { id: 'tailplaneTipR', pos: P(17.8, 3.45, 1.8) },
    ],
    // ESTIMATE [CC0M]: 0.30 m below the highest point of the canopy (3.15 m at 5.0 m).
    eye: P(4.9, 0, 2.85),
    // Nozzle exit centres (thrust lines). ESTIMATE [CC0M].
    engines: [P(17.3, -0.48, 1.8), P(17.3, 0.48, 1.8)],
    intakes: [P(8.8, -0.95, 1.65), P(8.8, 0.95, 1.65)],
  },
  // DESIGN POINT (design.md App. A): empty + half the internal fuel + 100 kg = 17,986 kg.
  defaultMassKg: Math.round(32081 * LB_TO_KG + (14700 * LB_TO_KG) / 2 + 100),
};
