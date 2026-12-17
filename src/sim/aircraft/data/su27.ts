/**
 * Sukhoi Su-27S / Su-27SK single seat with two Saturn (Lyulka) AL-31F — published figures and
 * airframe geometry. Flight only: no weapons, no stores, no pylons.
 *
 * Sources (ids as in the jets-research figures table):
 *  [RUWP27]  Russian Wikipedia, Su-27: performance table (Fomin "Su-27", Gordon "Sukhoi Su-27",
 *            Su-27SK flight manual) — dimensions, wing area, gear track and wheelbase, parked
 *            attitude 0 deg 16', masses, fuel, AL-31F ratings, Mach 2.35 at 11 km, ceiling, climb,
 *            touchdown and stall speeds, +9 g, brake parachute, automatic flaps.
 *  [DCS27]   Eagle Dynamics, DCS: Su-27 Flight Manual: its performance table matches the Sukhoi
 *            Su-27SK data (sea-level speed 1,400 km/h, maximum landing mass 21,000 kg, take-off run
 *            450 m, landing run 620 m with parachute). A simulator manual: secondary.
 *  [WPAL31]  Wikipedia, Saturn AL-31 (AL-31F).
 *  [SUSNIP]  search extracts of Russian pages: maximum permissible AoA 26 deg (C).
 *  [CC0M]    Geometry no source above gives (stations, heights, eye, nozzles) was MEASURED from the
 *            CC0 visual model "Sukhoi Su-27P1M" (Sketchfab user mgg8): span 14.70 m, height 5.89 m,
 *            track 4.34 m and wheelbase 5.88 m agree with the published figures to 1.4 %; its
 *            0.8 m nose probe is left out, which gives 21.93 m against the published 21.935 m. An
 *            artist's model, not a drawing: every such number is an ESTIMATE.
 */

import type { AircraftData, FlapSetting } from '../../types';
import {
  bodyPoint,
  FT_TO_M,
  gearContact,
  KGF_TO_KN,
  KMH_TO_KT,
  stratosphereKtas,
  type AircraftDimensions,
  type GroundStance,
} from './stance';

/** [RUWP27] wheelbase 5.8 m, track 4.34 m. */
const WHEELBASE_M = 5.8;
const TRACK_M = 4.34;
/** ESTIMATE [CC0M]: main wheels 13.92 m aft of the nose tip; nose wheel = mains - wheelbase. */
const MAIN_STATION_M = 13.92;
const NOSE_GEAR_STATION_M = Math.round((MAIN_STATION_M - WHEELBASE_M) * 100) / 100;

/**
 * Parked stance. [RUWP27] parked attitude 0 deg 16' nose up. ESTIMATES: CG for 12 % nose-wheel
 * load (no CG position is published); CG height 2.0 m; 0.10 m strut-and-tyre compression.
 */
const STANCE: GroundStance = {
  cgStationM: Math.round((MAIN_STATION_M - 0.12 * WHEELBASE_M) * 100) / 100,
  cgHeightM: 2.0,
  groundPitchDeg: Math.round((16 / 60) * 1000) / 1000,
  gearStaticDeflectionM: 0.1,
};

export const SU27_DIMENSIONS: AircraftDimensions = {
  wheelbaseM: WHEELBASE_M,
  trackM: TRACK_M,
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

/** [RUWP27] span 14.698 m, length 21.935 m, height 5.932 m, wing area 62.04 m2. */
const SPAN_M = 14.698;
const LENGTH_M = 21.935;
const HEIGHT_M = 5.932;
const WING_AREA_M2 = 62.04;

/**
 * No flap lever: the leading-edge flaps are deflected automatically with AoA, and the flaperons
 * droop as flaps in the TAKE-OFF/LANDING mode, which is selected automatically with the landing
 * gear [RUWP27] [DCS27]. Flap angles are not published.
 */
const FLAPS: FlapSetting[] = [{ label: 'AUTO', deg: 0, position: 0 }];

const DESIGN_CRUISE_MACH = 0.85;
/** [RUWP27] Su-27S maximum take-off mass 30,000 kg (Su-27SK 30,450 kg; late production 33,000 kg). */
const MTOW_KG = 30000;
/** [DCS27] maximum landing mass 21,000 kg (Sukhoi Su-27SK table). */
const MLW_KG = 21000;
/** [RUWP27] stall speed 200 km/h; the mass and configuration are not stated (see notPublished). */
const STALL_KT = 200 * KMH_TO_KT;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);

export const SU27_DATA: AircraftData = {
  id: 'su27',
  name: 'Sukhoi Su-27',
  manufacturer: 'Sukhoi',
  short: 'Su-27',
  category: 'fighter',
  published: {
    mtowKg: MTOW_KG,
    // [RUWP27] Su-27S empty 16,300 kg (Su-27SK 16,870 kg).
    emptyKg: 16300,
    mlwKg: MLW_KG,
    wingAreaM2: WING_AREA_M2,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    heightM: HEIGHT_M,
    engine: {
      kind: 'afterburning-turbofan',
      count: 2,
      model: 'Saturn (Lyulka) AL-31F',
      // [RUWP27] afterburning 12,500 kgf (122.6 kN), dry 7,670 kgf (75.2 kN).
      thrustKn: Math.round(12500 * KGF_TO_KN * 100) / 100,
      dryThrustKn: Math.round(7670 * KGF_TO_KN * 100) / 100,
    },
    // DERIVED: the published 200 km/h stall speed taken at the 21,000 kg maximum landing mass
    // (CL 1.76) and scaled to MTOW with the same CL: 108 x sqrt(30,000 / 21,000) = 129 kt.
    stallCleanKt: Math.round(STALL_KT * Math.sqrt(MTOW_KG / MLW_KG)),
    // [RUWP27] 200 km/h (108 kt); mass not stated, taken at the maximum landing mass.
    stallLandingKt: Math.round(STALL_KT),
    stallLandingMassKg: MLW_KG,
    cruiseMach: DESIGN_CRUISE_MACH,
    cruiseAltFt: 36089,
    cruiseKtas: stratosphereKtas(DESIGN_CRUISE_MACH),
    // DERIVED: the sea-level maximum speed 1,400 km/h [DCS27], a calibrated airspeed at sea level.
    // The two published top speeds conflict: Mach 2.35 at 11,000 m [RUWP27] is about 809 KCAS, above
    // this 756 KCAS, so the overspeed warning comes on at the published Mach 2.35 / 11 km point (the
    // calibrated speed falls below the limit only above about 12,100 m). Kept as published.
    maxSpeedKt: Math.round(1400 * KMH_TO_KT),
    mmo: 2.35,
    // [RUWP27] 18,500 m (60,696 ft).
    serviceCeilingFt: Math.round(18500 / FT_TO_M),
    // [RUWP27] maximum rate of climb 300 m/s, conditions not stated.
    climbRateFpm: Math.round((300 / FT_TO_M) * 60),
    seats: '1',
    fighter: {
      // [RUWP27] 2,500 km/h (Mach 2.35) at 11,000 m, clean.
      maxMach: 2.35,
      maxMachAltFt: 36089,
      // [DCS27] 1,400 km/h at sea level (Fomin / ru.wikipedia: 1,380 km/h).
      maxSeaLevelKtas: Math.round(1400 * KMH_TO_KT),
      // [RUWP27] maximum operational load factor +9.
      gLimitPos: 9,
      gLimitNeg: null,
      // [SUSNIP] maximum permissible AoA 26 deg (C); a "soft" limit of 27.5 deg is also quoted.
      // The limiter shakes and stops the stick, and can be pulled through [RUWP27].
      aoaLimitDeg: 26,
      aoaLimitRangeDeg: [26, 27.5],
      // [RUWP27] touchdown 225-240 km/h (Su-27S/SK).
      touchdownKcas: [Math.round(225 * KMH_TO_KT * 10) / 10, Math.round(240 * KMH_TO_KT * 10) / 10],
      // [DCS27] take-off run 450 m at the normal take-off mass of the Su-27SK table, 23,430 kg
      // (Fomin: 650-700 m for the Su-27S, 700-800 m for the SK).
      takeoff: { groundRollM: 450, massKg: 23430, reheat: null, flapLabel: 'AUTO' },
      // [DCS27] landing run 620 m at normal landing mass with the brake parachute (Fomin 620-700 m).
      landingRoll: { m: 620, chute: true },
      // [RUWP27] full internal fuel 9,400 kg (normal load 5,240 kg).
      internalFuelKg: 9400,
      // [RUWP27] brake-parachute container on the tail boom between the engines.
      dragChute: true,
      notPublished: [
        {
          field: 'stallCleanKt',
          kind: 'derived',
          basis: 'published 200 km/h stall speed (taken at the 21,000 kg landing mass, CL 1.76) scaled to MTOW at the same CL',
        },
        {
          field: 'stallLandingMassKg',
          kind: 'estimate',
          basis: 'the source gives no mass for its 200 km/h stall speed; the 21,000 kg maximum landing mass is assumed',
        },
        { field: 'cruiseKtas', kind: 'design-point', basis: 'Mach 0.85 at 36,089 ft; no cruise figure is published' },
        { field: 'cruiseMach', kind: 'design-point', basis: 'Mach 0.85 subsonic transit; not published' },
        { field: 'cruiseAltFt', kind: 'design-point', basis: '36,089 ft (ISA tropopause); not published' },
        {
          field: 'maxSpeedKt',
          kind: 'derived',
          basis: 'published sea-level maximum speed 1,400 km/h (Su-27SK table), a calibrated airspeed at sea level',
        },
      ],
    },
    sources: [
      {
        label: '[RUWP27] Russian Wikipedia, Su-27: performance table (Fomin, Gordon, Su-27SK flight manual)',
        url: 'https://ru.wikipedia.org/wiki/%D0%A1%D1%83-27',
      },
      {
        label: '[DCS27] Eagle Dynamics, DCS: Su-27 Flight Manual (Sukhoi Su-27SK performance table; secondary)',
        url: 'https://cdn.akamai.steamstatic.com/steam/apps/250310/manuals/DCS_Su-27_Flight_Manual_EN.pdf',
      },
      {
        label: '[WPAL31] Wikipedia, Saturn AL-31 (AL-31F)',
        url: 'https://en.wikipedia.org/wiki/Saturn_AL-31',
      },
      {
        label: '[WPSU27] Wikipedia, Sukhoi Su-27, specifications (cross-check)',
        url: 'https://en.wikipedia.org/wiki/Sukhoi_Su-27',
      },
      {
        label: '[SUSNIP] Search extracts of Russian pages: maximum permissible AoA 26 deg (C)',
        url: 'https://structure.mil.ru/structure/forces/air/weapons/aviation/more.htm?id=10365632@morfMilitaryModel',
      },
      {
        label:
          '[CC0M] ESTIMATE: stations, heights, eye and nozzles measured from the CC0 Su-27P1M visual model by mgg8 (not a published drawing)',
        url: 'https://sketchfab.com/3d-models/50ced2045d794dd394f7982983ffdb73',
      },
      {
        label: '[DERIVED] clean 1-g speed: published 200 km/h at 21,000 kg scaled to MTOW, V x sqrt(30,000 / 21,000)',
        url: 'https://ru.wikipedia.org/wiki/%D0%A1%D1%83-27#%D0%A2%D0%B0%D0%BA%D1%82%D0%B8%D0%BA%D0%BE-%D1%82%D0%B5%D1%85%D0%BD%D0%B8%D1%87%D0%B5%D1%81%D0%BA%D0%B8%D0%B5_%D1%85%D0%B0%D1%80%D0%B0%D0%BA%D1%82%D0%B5%D1%80%D0%B8%D1%81%D1%82%D0%B8%D0%BA%D0%B8',
      },
    ],
  },
  flaps: FLAPS,
  // [RUWP27] single large dorsal airbrake behind the cockpit.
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
      { id: 'nose', pos: P(0, 0, 2.15) }, // radome tip
      { id: 'tail', pos: P(LENGTH_M, 0, 2.1) }, // end of the tail boom (parachute container)
      { id: 'wingtipL', pos: P(16.0, -SPAN_M / 2, 1.9) }, // outer edge of the tip rail
      { id: 'wingtipR', pos: P(16.0, SPAN_M / 2, 1.9) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.45) }, // centre section between the nacelles
      { id: 'finTipL', pos: P(18.0, -2.17, HEIGHT_M) }, // twin fins on the tail booms
      { id: 'finTipR', pos: P(18.0, 2.17, HEIGHT_M) },
      { id: 'nacelleBottomL', pos: P(13.0, -1.45, 1.2) },
      { id: 'nacelleBottomR', pos: P(13.0, 1.45, 1.2) },
      { id: 'ventralFinL', pos: P(16.8, -2.09, 0.975) },
      { id: 'ventralFinR', pos: P(16.8, 2.09, 0.975) },
      { id: 'tailplaneTipL', pos: P(19.9, -4.45, 2.25) },
      { id: 'tailplaneTipR', pos: P(19.9, 4.45, 2.25) },
    ],
    // ESTIMATE [CC0M]: 0.30 m below the highest point of the canopy (4.04 m at 5.7 m).
    eye: P(5.6, 0, 3.74),
    // Nozzle exit centres (thrust lines). ESTIMATE [CC0M].
    engines: [P(19.85, -1.55, 1.75), P(19.85, 1.55, 1.75)],
    intakes: [P(8.75, -1.45, 1.75), P(8.75, 1.45, 1.75)],
  },
  // DESIGN POINT (design.md App. A): empty + half the internal fuel + 100 kg = 21,100 kg.
  defaultMassKg: 16300 + 9400 / 2 + 100,
};
