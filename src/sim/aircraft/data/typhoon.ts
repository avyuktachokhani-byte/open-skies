/**
 * Eurofighter Typhoon, single seat (Tranche 2/3) with two Eurojet EJ200 — published figures and
 * airframe geometry. Flight only: no weapons, no stores, no pylons.
 *
 * Sources (ids as in the jets-research figures table):
 *  [EFTG13]  Eurofighter Jagdflugzeug GmbH, "Eurofighter Typhoon Technical Guide", 2013:
 *            dimensions, wing area, masses, EJ200 ratings, Mach 2.0, g limits +9/-3, ceiling,
 *            brakes-off to lift-off < 8 s, airbrake.
 *  [AWTY]    Aerospaceweb.org Typhoon data (Mach 2.0 quoted at 11,000 m).
 *  [WPTY]    Wikipedia, Eurofighter Typhoon (internal fuel, sea-level speed (C), climb rate (C)).
 *  [FI2007]  Flight International, "Storm force training", 2007 (automatic flaps and slats,
 *            rotation 125 kt with reheat in a two-seater).
 *  [FI2013]  Flight International, Feb 2013 ("a 25 deg AOA limit", a competitor's claim, C).
 *  [FDN1998] Flight Daily News, Sep 1998 (roll rate "in excess of 200 deg per second").
 *  [SNIPCHUTE] search extracts only: the type carries a brake parachute (C).
 *  [CC0M]    Geometry no source above gives (gear, stations, heights, eye, nozzles, foreplanes) was
 *            MEASURED from the CC0 visual model "Eurofighter Typhoon DA2" (Sketchfab user mgg8):
 *            span 11.04 m (over the tip pods), height 5.27 m; its 1.0 m flight-test nose boom is
 *            left out, which makes its length 15.97 m against the published 15.96 m. An artist's
 *            model, not a drawing: every such number is an ESTIMATE. Cross-check against the
 *            Technical Guide three-view (p. 9): stations agree within about 0.4 m.
 */

import type { AircraftData, FlapSetting } from '../../types';
import {
  bodyPoint,
  gearContact,
  KMH_TO_KT,
  oneGSpeedKt,
  stratosphereKtas,
  type AircraftDimensions,
  type GroundStance,
} from './stance';

/** ESTIMATE [CC0M]: nose wheel 5.48 m, main wheels 9.61 m aft of the nose; track 3.79 m. */
const NOSE_GEAR_STATION_M = 5.48;
const MAIN_STATION_M = 9.61;
const TRACK_M = 3.79;

/** Parked stance, ESTIMATES: CG for 12 % nose-wheel load; level; CG on the engine axis; 0.10 m compression. */
const STANCE: GroundStance = {
  cgStationM: Math.round((MAIN_STATION_M - 0.12 * (MAIN_STATION_M - NOSE_GEAR_STATION_M)) * 100) / 100,
  cgHeightM: 1.75,
  groundPitchDeg: 0,
  gearStaticDeflectionM: 0.1,
};

export const TYPHOON_DIMENSIONS: AircraftDimensions = {
  // ESTIMATE [CC0M]: not published.
  wheelbaseM: Math.round((MAIN_STATION_M - NOSE_GEAR_STATION_M) * 100) / 100,
  trackM: TRACK_M,
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

/** [EFTG13] span 10.95 m, length overall 15.96 m, height 5.28 m, wing area 51.2 m2. */
const SPAN_M = 10.95;
const LENGTH_M = 15.96;
const HEIGHT_M = 5.28;
const WING_AREA_M2 = 51.2;

/**
 * The pilot never selects flaps: leading-edge slats and the inboard and outboard flaperons are
 * scheduled by the flight-control system [FI2007] [EFTG13].
 */
const FLAPS: FlapSetting[] = [{ label: 'AUTO', deg: 0, position: 0 }];

const DESIGN_CRUISE_MACH = 0.85;
/** [EFTG13] maximum take-off mass "> 23,500 kg". */
const MTOW_KG = 23500;
/** ESTIMATE: CL 1.56, the F-16 value at its 25 deg AoA limit (NASA TP-1538 Fig. 9); no Typhoon lift data published. */
const CL_MAX_ESTIMATE = 1.56;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);

export const TYPHOON_DATA: AircraftData = {
  id: 'typhoon',
  name: 'Eurofighter Typhoon',
  manufacturer: 'Eurofighter',
  short: 'Typhoon',
  category: 'fighter',
  published: {
    mtowKg: MTOW_KG,
    // [EFTG13] basic mass empty 11,000 kg.
    emptyKg: 11000,
    wingAreaM2: WING_AREA_M2,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    heightM: HEIGHT_M,
    engine: {
      kind: 'afterburning-turbofan',
      count: 2,
      model: 'Eurojet EJ200',
      // [EFTG13] maximum reheat thrust class 90 kN, maximum dry thrust class 60 kN.
      thrustKn: 90,
      dryThrustKn: 60,
    },
    // ESTIMATE: 1-g speed at CL 1.56, sea level, MTOW.
    stallCleanKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    // ESTIMATE: the same (no high-lift data published).
    stallLandingKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    stallLandingMassKg: MTOW_KG,
    cruiseMach: DESIGN_CRUISE_MACH,
    cruiseAltFt: 36089,
    cruiseKtas: stratosphereKtas(DESIGN_CRUISE_MACH),
    // DERIVED: the sea-level maximum speed 1,530 km/h [WPTY] (C), a calibrated airspeed at sea
    // level; no airspeed limit is published.
    maxSpeedKt: Math.round(1530 * KMH_TO_KT),
    mmo: 2.0,
    // [EFTG13] ceiling > 55,000 ft.
    serviceCeilingFt: 55000,
    // [WPTY] 315 m/s, flagged "verify source" on Wikipedia (C).
    climbRateFpm: Math.round((315 / 0.3048) * 60),
    seats: '1',
    fighter: {
      // The climb rate and the sea-level speed are C grade (Wikipedia, "verify source" / unsourced).
      unverified: ['climbRateFpm', 'maxSeaLevelKtas'],
      // [EFTG13] maximum speed Mach 2.0; [AWTY] at 36,090 ft (11,000 m).
      maxMach: 2.0,
      maxMachAltFt: 36089,
      // [WPTY] 1,530 km/h (Mach 1.25) at sea level (C).
      maxSeaLevelKtas: Math.round(1530 * KMH_TO_KT),
      // [EFTG13] "G limits +9/-3".
      gLimitPos: 9,
      gLimitNeg: -3,
      // Not published. [FI2013] a competitor's test pilot: "a 25 deg AOA limit" (C); [FDN1998]
      // display at 27 deg "increased by 20 % in production" (about 32 deg). 25 deg is used.
      aoaLimitDeg: 25,
      aoaLimitRangeDeg: [25, 32],
      // [FDN1998] "in excess of 200 deg per second".
      rollRateDegS: 200,
      rollRateNote: 'lower bound: "in excess of 200 deg per second" (BAe project pilot, 1998)',
      // [EFTG13] brakes-off to lift-off < 8 s (conditions not stated); [FI2007] rotation 125 kt
      // with reheat in a two-seater of about 16 t.
      takeoff: { liftoffTimeS: 8, reheat: null, flapLabel: 'AUTO', rotateKcas: 125 },
      // [WPTY] approximately 4,500 kg (Aerospaceweb 4,000 kg).
      internalFuelKg: 4500,
      // [SNIPCHUTE] brake parachute (C, search extracts only).
      dragChute: true,
      notPublished: [
        {
          field: 'stallCleanKt',
          kind: 'estimate',
          basis: '1-g speed at CL 1.56 (the F-16 value at its 25 deg AoA limit, NASA TP-1538), sea level, MTOW; no lift data published',
        },
        { field: 'stallLandingKt', kind: 'estimate', basis: 'as the clean value; no high-lift data published' },
        { field: 'stallLandingMassKg', kind: 'design-point', basis: 'MTOW (no landing mass is published)' },
        { field: 'cruiseKtas', kind: 'design-point', basis: 'Mach 0.85 at 36,089 ft; no cruise figure is published' },
        { field: 'cruiseMach', kind: 'design-point', basis: 'Mach 0.85 subsonic transit; not published' },
        { field: 'cruiseAltFt', kind: 'design-point', basis: '36,089 ft (ISA tropopause); not published' },
        {
          field: 'maxSpeedKt',
          kind: 'derived',
          basis: 'published sea-level maximum speed 1,530 km/h (Wikipedia, C), a calibrated airspeed at sea level',
        },
      ],
    },
    sources: [
      {
        label: '[EFTG13] Eurofighter Typhoon Technical Guide 2013 (dimensions, masses, EJ200, Mach 2.0, +9/-3 g)',
        url: 'https://www.sldinfo.com/wp-content/uploads/2015/09/EF_TecGuide_2013-1.pdf',
      },
      {
        label: '[AWTY] Aerospaceweb.org Eurofighter Typhoon data (Mach 2.0 at 11,000 m)',
        url: 'https://aerospaceweb.org/aircraft/fighter/typhoon/',
      },
      {
        label: '[WPTY] Wikipedia, Eurofighter Typhoon, specifications (fuel; sea-level speed and climb, C)',
        url: 'https://en.wikipedia.org/wiki/Eurofighter_Typhoon',
      },
      {
        label: '[FI2007] Flight International, Eurofighter Typhoon special: Storm force training, 2007',
        url: 'https://www.flightglobal.com/eurofighter-typhoon-special-storm-force-training/73226.article',
      },
      {
        label: '[FI2013] Flight International, F-35 kinematics vs Typhoon and Super Hornet, Feb 2013 (AoA limit, C)',
        url: 'https://www.flightglobal.com/in-focus-lockheed-claims-f-35-kinematics-better-than-or-equal-to-typhoon-or-super-hornet/108711.article',
      },
      {
        label: '[FDN1998] Flight Daily News, Typhoon is the ultimate, says test pilot, Sep 1998 (roll rate)',
        url: 'https://www.flightglobal.com/fixed-wing/1998/09/typhoon-is-the-ultimate-says-test-pilot/',
      },
      {
        label: '[SNIPCHUTE] Drag-chute list (search extract only, C): Typhoon brake parachute',
        url: 'https://www.wikiwand.com/en/articles/Drag_chute',
      },
      {
        label:
          '[CC0M] ESTIMATE: gear, stations, heights, eye, nozzles and foreplanes measured from the CC0 visual model by mgg8 (not a published drawing)',
        url: 'https://sketchfab.com/3d-models/5650572af6c14dc09e1fd77d98724a1a',
      },
    ],
  },
  flaps: FLAPS,
  // [EFTG13] single dorsal airbrake behind the canopy.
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
      { id: 'nose', pos: P(0, 0, 1.85) }, // radome tip
      { id: 'tail', pos: P(14.95, 0, 1.35) }, // between the nozzles, lower edge
      { id: 'wingtipL', pos: P(12.2, -SPAN_M / 2, 1.65) }, // outer edge of the tip pod
      { id: 'wingtipR', pos: P(12.2, SPAN_M / 2, 1.65) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 0.95) },
      { id: 'finTip', pos: P(15.6, 0, HEIGHT_M) },
      { id: 'intakeLip', pos: P(4.4, 0, 0.85) }, // lower lip of the chin intake
      // Foreplane tips, at the tip chord's quarter point of the exterior model (its canards sit
      // with the root under the windscreen; scripts/build-models/aircraft/typhoon.ts).
      { id: 'canardTipL', pos: P(5.2, -1.92, 2.04) },
      { id: 'canardTipR', pos: P(5.2, 1.92, 2.04) },
    ],
    // ESTIMATE [CC0M]: 0.30 m below the highest point of the canopy (3.27 m at 4.3 m).
    eye: P(4.2, 0, 2.97),
    // Nozzle exit centres (thrust lines). ESTIMATE [CC0M].
    engines: [P(14.9, -0.45, 1.7), P(14.9, 0.45, 1.7)],
    // The chin intake is divided into two ducts.
    intakes: [P(4.4, -0.43, 1.15), P(4.4, 0.43, 1.15)],
  },
  // DESIGN POINT (design.md App. A): empty + half the internal fuel + 100 kg = 13,350 kg.
  defaultMassKg: 11000 + 4500 / 2 + 100,
};
