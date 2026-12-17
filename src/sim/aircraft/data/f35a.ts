/**
 * Lockheed Martin F-35A Lightning II (conventional take-off and landing) with one Pratt & Whitney
 * F135-PW-100 — published figures and airframe geometry. Flight only: no weapons, no stores.
 *
 * Sources (ids as in the jets-research figures table):
 *  [LMFF20]  Lockheed Martin, "F-35 Lightning II Program Status and Fast Facts", 4 May 2020:
 *            dimensions, wing area, masses, internal fuel, Mach 1.6, 9.0 g.
 *  [WPF35]   Wikipedia, Lockheed Martin F-35 Lightning II, F-35A specifications (MTOW number,
 *            ceiling, drag-chute pod).
 *  [WPF135]  Wikipedia, Pratt & Whitney F135 (military thrust 28,000 lbf).
 *  [DVIDS35] SAF/PA F-35A fact sheet, 2017 ("43,000 lbs of thrust").
 *  [FI2013]  Flight International, Feb 2013: 700 KCAS maximum airspeed, 50 deg AoA limit.
 *  [CC0M]    Geometry no source above gives (gear, stations, heights, eye, nozzle) was MEASURED
 *            from the CC0 visual model "F-35B Lightning II" (Sketchfab user mgg8): span 10.75 m,
 *            length 15.64 m, height 4.36 m, within 0.5 % of the published F-35A figures. It is an
 *            artist's model of the B variant, not a drawing: every such number is an ESTIMATE.
 *
 * Disagreement recorded by jets-research: Lockheed's Fast Facts gives 25,000 lb MIL / 40,000 lb MAX
 * (uninstalled); Pratt & Whitney, the USAF and Wikipedia give 28,000 / 43,000 lb. The latter is used.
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

/** ESTIMATE [CC0M]: nose wheel 3.52 m, main wheels 9.42 m aft of the nose; track 3.44 m. */
const NOSE_GEAR_STATION_M = 3.52;
const MAIN_STATION_M = 9.42;
const TRACK_M = 3.44;

/** Parked stance, ESTIMATES: CG for 12 % nose-wheel load; level; CG on the engine axis; 0.10 m compression. */
const STANCE: GroundStance = {
  cgStationM: Math.round((MAIN_STATION_M - 0.12 * (MAIN_STATION_M - NOSE_GEAR_STATION_M)) * 100) / 100,
  cgHeightM: 1.85,
  groundPitchDeg: 0,
  gearStaticDeflectionM: 0.1,
};

export const F35A_DIMENSIONS: AircraftDimensions = {
  // ESTIMATE [CC0M]: not published.
  wheelbaseM: Math.round((MAIN_STATION_M - NOSE_GEAR_STATION_M) * 100) / 100,
  trackM: TRACK_M,
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

/** [LMFF20] span 35 ft (10.7 m), length 51.4 ft (15.7 m), height 14.4 ft (4.38 m), horizontal tail span 22.5 ft (6.86 m). */
const SPAN_M = 10.7;
const LENGTH_M = 15.7;
const HEIGHT_M = 4.38;
const TAILPLANE_SPAN_M = 6.86;
/** [LMFF20] 460 ft2 (42.7 m2). */
const WING_AREA_M2 = 42.7;

/**
 * No flap lever: leading-edge flaps and flaperons are scheduled by the flight-control system.
 * This is the general understanding; jets-research found it in no opened source (UNKNOWN).
 */
const FLAPS: FlapSetting[] = [{ label: 'AUTO', deg: 0, position: 0 }];

const DESIGN_CRUISE_MACH = 0.85;
/** [WPF35] 65,918 lb (29,900 kg, RAAF figure); [LMFF20] "70,000 lb class". */
const MTOW_KG = 29900;
/** ESTIMATE: CL 1.56, the F-16 value at its AoA limit (NASA TP-1538 Fig. 9); no F-35 lift data published. */
const CL_MAX_ESTIMATE = 1.56;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);

export const F35A_DATA: AircraftData = {
  id: 'f35a',
  name: 'F-35A Lightning II',
  manufacturer: 'Lockheed Martin',
  short: 'F-35A',
  category: 'fighter',
  published: {
    mtowKg: MTOW_KG,
    // [LMFF20] 29,300 lb (13,290 kg).
    emptyKg: Math.round(29300 * LB_TO_KG),
    wingAreaM2: WING_AREA_M2,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    heightM: HEIGHT_M,
    engine: {
      kind: 'afterburning-turbofan',
      count: 1,
      model: 'Pratt & Whitney F135-PW-100',
      // [DVIDS35] 43,000 lb with afterburner (Lockheed Fast Facts: 40,000 lb).
      thrustKn: Math.round(43000 * LBF_TO_KN * 100) / 100,
      // [WPF135] military 28,000 lbf (Lockheed Fast Facts: 25,000 lb).
      dryThrustKn: Math.round(28000 * LBF_TO_KN * 100) / 100,
    },
    // ESTIMATE: 1-g speed at CL 1.56, sea level, MTOW.
    stallCleanKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    // ESTIMATE: the same (no high-lift data published).
    stallLandingKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_MAX_ESTIMATE)),
    stallLandingMassKg: MTOW_KG,
    cruiseMach: DESIGN_CRUISE_MACH,
    cruiseAltFt: 36089,
    cruiseKtas: stratosphereKtas(DESIGN_CRUISE_MACH),
    // [FI2013] maximum airspeed 700 KCAS (A and C variants).
    maxSpeedKt: 700,
    mmo: 1.6,
    // [WPF35] 50,000 ft.
    serviceCeilingFt: 50000,
    // UNPUBLISHED: no source gives a climb rate. NaN, see fighter.notPublished.
    climbRateFpm: Number.NaN,
    seats: '1',
    fighter: {
      // [LMFF20] "Mach 1.6 (~1,200 mph)" with full internal weapons load; altitude not stated.
      maxMach: 1.6,
      maxMachAltFt: null,
      // [LMFF20] "Max g-rating 9.0".
      gLimitPos: 9,
      gLimitNeg: null,
      // [FI2013] "all variants ... capable of flying at Mach 1.6 and 50 deg angle-of-attack".
      aoaLimitDeg: 50,
      // [LMFF20] 18,250 lb.
      internalFuelKg: Math.round(18250 * LB_TO_KG),
      // [WPF35] no brake parachute on USAF F-35As (an optional pod exists, first fitted by Norway).
      dragChute: false,
      notPublished: [
        {
          field: 'stallCleanKt',
          kind: 'estimate',
          basis: '1-g speed at CL 1.56 (the F-16 value at its AoA limit, NASA TP-1538), sea level, MTOW; no lift data published',
        },
        { field: 'stallLandingKt', kind: 'estimate', basis: 'as the clean value; no high-lift data published' },
        { field: 'stallLandingMassKg', kind: 'design-point', basis: 'MTOW (no landing mass is published)' },
        { field: 'cruiseKtas', kind: 'design-point', basis: 'Mach 0.85 at 36,089 ft; no cruise figure is published' },
        { field: 'cruiseMach', kind: 'design-point', basis: 'Mach 0.85 subsonic transit; not published' },
        { field: 'cruiseAltFt', kind: 'design-point', basis: '36,089 ft (ISA tropopause); not published' },
        { field: 'climbRateFpm', kind: 'unpublished', basis: 'no climb rate is published for the F-35A (NaN)' },
      ],
    },
    sources: [
      {
        label: '[LMFF20] Lockheed Martin, F-35 Lightning II Program Status and Fast Facts, May 2020',
        url: 'https://www.lockheedmartin.com/content/dam/lockheed-martin/aero/documents/F-35/F35FastFacts5_2020.pdf',
      },
      {
        label: '[WPF35] Wikipedia, Lockheed Martin F-35 Lightning II, F-35A specifications',
        url: 'https://en.wikipedia.org/wiki/Lockheed_Martin_F-35_Lightning_II',
      },
      {
        label: '[WPF135] Wikipedia, Pratt & Whitney F135 (F135-PW-100 military thrust)',
        url: 'https://en.wikipedia.org/wiki/Pratt_%26_Whitney_F135',
      },
      {
        label: '[DVIDS35] SAF/PA F-35A Lightning II CTOL fact sheet, 2017 (43,000 lb thrust)',
        url: 'https://www.dvidshub.net/news/printable/229011',
      },
      {
        label: '[FI2013] Flight International, F-35 kinematics, Feb 2013 (700 KCAS, 50 deg AoA)',
        url: 'https://www.flightglobal.com/in-focus-lockheed-claims-f-35-kinematics-better-than-or-equal-to-typhoon-or-super-hornet/108711.article',
      },
      {
        label:
          '[CC0M] ESTIMATE: gear, stations, heights, eye and nozzle measured from the CC0 F-35B visual model by mgg8 (not a published drawing)',
        url: 'https://sketchfab.com/3d-models/1161f64164ce481189ce67d39502c068',
      },
    ],
  },
  flaps: FLAPS,
  // Speedbrake function by control-surface deflection: the general understanding, found in no
  // opened source (jets-research: UNKNOWN).
  hasSpoilers: true,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, NOSE_GEAR_STATION_M, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_M / 2), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_M / 2), steerable: false, braked: true },
    ],
    gearRetractable: true,
    // ESTIMATES [CC0M] except span, length, height and tailplane span.
    hull: [
      { id: 'nose', pos: P(0, 0, 1.8) },
      { id: 'tail', pos: P(13.75, 0, 1.45) }, // nozzle exit, lower edge
      { id: 'wingtipL', pos: P(10.7, -SPAN_M / 2, 2.0) },
      { id: 'wingtipR', pos: P(10.7, SPAN_M / 2, 2.0) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.05) },
      { id: 'finTipL', pos: P(14.0, -2.17, HEIGHT_M) }, // twin fins canted outwards
      { id: 'finTipR', pos: P(14.0, 2.17, HEIGHT_M) },
      { id: 'tailplaneTipL', pos: P(15.1, -TAILPLANE_SPAN_M / 2, 2.0) },
      { id: 'tailplaneTipR', pos: P(15.1, TAILPLANE_SPAN_M / 2, 2.0) },
    ],
    // ESTIMATE [CC0M]: 0.30 m below the highest point of the canopy (3.11 m at 3.3 m).
    eye: P(3.2, 0, 2.81),
    // Nozzle exit centre (thrust line). ESTIMATE [CC0M].
    engines: [P(13.7, 0, 1.85)],
    // Two side intakes feed the one engine.
    intakes: [P(4.3, -1.35, 1.9), P(4.3, 1.35, 1.9)],
  },
  // DESIGN POINT (design.md App. A): empty + half the internal fuel + 100 kg = 17,529 kg.
  defaultMassKg: Math.round(29300 * LB_TO_KG + (18250 * LB_TO_KG) / 2 + 100),
};
