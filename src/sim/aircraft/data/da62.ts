/**
 * Diamond DA62 (2300 kg MTOM version) — published figures and airframe geometry.
 *
 * Sources:
 *  [DAI]  Diamond Aircraft DA62 technical specifications (web page and 2025 product folder).
 *  [TCDS] UK CAA Type-Certificate Data Sheet UK.TC.A.00101, DA 62, Issue 1, 11 Mar 2025
 *         (same content as EASA.A.629): dimensions, engine, propeller, speeds, masses, flap
 *         angles, CG range and datum.
 *  [AFM]  DA 62 Airplane Flight Manual, Doc. No. 11.01.05-E Rev. 0 (re-issue of 7.01.25-E):
 *         section 1.4 dimensions (track, wheelbase, MAC), 2.2 airspeeds, chapter 5 stalling speeds.
 *  [WIKI] Wikipedia, Diamond DA62 (cross-check).
 *
 * Everything in `published` is a published number unless a comment says DERIVED.
 */

import type { AircraftData, FlapSetting } from '../../types';
import { bodyPoint, gearContact, type AircraftDimensions, type GroundStance } from './stance';

/**
 * Parked stance — NOT published; ESTIMATES built on the published datum and CG range.
 *  - [TCDS] datum: 2.196 m ahead of the stub-wing leading edge at the wing joint; CG range at
 *    2300 kg is 2.460 to 2.530 m aft of datum (2.340 m forward limit below 1800 kg). The MAC is
 *    1.247 m [AFM] but its leading-edge station is not published, so "25 % MAC" cannot be
 *    located exactly; the nominal CG is taken in the middle of the certified range, 2.47 m aft
 *    of datum.
 *  - The datum is taken 0.50 m aft of the nose tip (ESTIMATE from the aircraft's proportions),
 *    so the CG is 2.97 m aft of the nose and the wing-joint leading edge 2.70 m.
 */
const DATUM_STATION_M = 0.5;
const STANCE: GroundStance = {
  cgStationM: DATUM_STATION_M + 2.47,
  cgHeightM: 1.05,
  groundPitchDeg: 1.0,
  gearStaticDeflectionM: 0.07,
};

/** ESTIMATE: mains 0.24 m aft of the nominal CG (about 12.5 % of the weight on the nose wheel). */
const MAIN_STATION_M = STANCE.cgStationM + 0.24;

export const DA62_DIMENSIONS: AircraftDimensions = {
  // [AFM] 1.4 Dimensions, landing gear: wheelbase 1.91 m (6 ft 3 in).
  wheelbaseM: 1.91,
  // [AFM] 1.4 Dimensions, landing gear: track 2.95 m (9 ft 8 in).
  trackM: 2.95,
  noseGearStationM: MAIN_STATION_M - 1.91,
  stance: STANCE,
};

/** [TCDS] MT-Propeller MTV-6-R-C-F/CF 194-80, three blades, diameter 1940 mm. */
const PROP_DIAMETER_M = 1.94;
/** ESTIMATES: engine centrelines 1.75 m either side, propeller tip 0.30 m clear of the ground. */
const ENGINE_Y_M = 1.75;
const PROP_STATION_M = 1.75;
const PROP_CLEARANCE_M = 0.3;
const HUB_HEIGHT_M = PROP_CLEARANCE_M + PROP_DIAMETER_M / 2;
const SPAN_M = 14.57;
const LENGTH_M = 9.17;
const HEIGHT_M = 2.82;

/**
 * Flap selector positions as placarded: UP / T/O / LDG ([AFM]; the TCDS calls T/O "approach").
 * [TCDS] deflections: cruise 0 deg, approach 20 deg, landing 42 deg.
 * [AFM] stalling speeds at 2300 kg, power off: UP 72, T/O 69, LDG 68 KCAS.
 */
const FLAPS: FlapSetting[] = [
  { label: 'UP', deg: 0, position: 0 },
  { label: 'T/O', deg: 20, position: 20 / 42 },
  { label: 'LDG', deg: 42, position: 1 },
];

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);
const TRACK_HALF = DA62_DIMENSIONS.trackM / 2;

export const DA62_DATA: AircraftData = {
  id: 'da62',
  name: 'Diamond DA62',
  manufacturer: 'Diamond Aircraft',
  short: 'DA62',
  category: 'twin-piston',
  published: {
    // [TCDS] maximum take-off mass 2300 kg (with MAM 62-001); [DAI] 2,300 kg.
    mtowKg: 2300,
    // [DAI] empty weight without options 1,598 kg ([WIKI] quotes 1,570 kg from 2015).
    emptyKg: 1598,
    // [TCDS] maximum landing mass 2300 kg.
    mlwKg: 2300,
    // [TCDS] / [AFM] wing area 17.10 m2.
    wingAreaM2: 17.1,
    // [TCDS] span 14.57 m, length 9.17 m, height 2.82 m (the web page rounds to 14.55 / 9.19 m).
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    heightM: HEIGHT_M,
    engine: {
      kind: 'piston',
      count: 2,
      model: 'Austro Engine AE330 (E4P)',
      // [TCDS] maximum take-off power 100 % = 132 kW per engine; [DAI] 180 HP.
      powerKw: 132,
    },
    // [AFM] stalling speed, gear and flaps UP, 2300 kg: 72 KCAS (73 KIAS).
    stallCleanKt: 72,
    // [AFM] stalling speed, gear down, flaps LDG, 2300 kg: 68 KCAS (69 KIAS); [DAI] 68 kts CAS.
    stallLandingKt: 68,
    stallLandingMassKg: 2300,
    // [DAI] cruise speed at 85 % power, 12,000 ft: 180 kts TAS (maximum 192 kts TAS at 14,000 ft).
    cruiseKtas: 180,
    cruiseAltFt: 12000,
    cruisePowerFraction: 0.85,
    // [AFM] never-exceed speed 205 KIAS ([TCDS] 201 KEAS).
    maxSpeedKt: 205,
    // [TCDS] maximum operating altitude 6096 m (20,000 ft); [DAI] certified service ceiling 20,000 ft.
    serviceCeilingFt: 20000,
    // [DAI] maximum rate of climb at MTOM, sea level: 5.2 m/s (1,028 ft/min).
    climbRateFpm: 1028,
    // [DAI] maximum range with auxiliary tank, FL160, 50 % power, no reserves: 1,288 nm.
    rangeNm: 1288,
    seats: 'up to 7',
    sources: [
      {
        label: '[DAI] Diamond Aircraft, DA62 technical specifications',
        url: 'https://www.diamondaircraft.com/en/private-owners/aircraft/da62/tech-specs/',
      },
      {
        label: '[DAI] Diamond Aircraft, DA62 product folder 2025 (facts and specifications)',
        url: 'https://www.diamondaircraft.com/fileadmin/diamondaircraft/documents/da62/DA62_Product_Folder_2025_SCREEN.pdf',
      },
      {
        label: '[TCDS] UK CAA Type-Certificate Data Sheet UK.TC.A.00101, DA 62, Issue 1',
        url: 'https://www.caa.co.uk/Documents/Download/3934/ca692457-336e-4190-840e-cd26cf498935/3664',
      },
      {
        label: '[AFM] DA 62 Airplane Flight Manual 11.01.05-E (dimensions, airspeeds, stalling speeds)',
        url: 'https://www.manualslib.com/manual/1626359/Diamond-Da-62.html',
      },
      {
        label: '[WIKI] Wikipedia, Diamond DA62 (cross-check)',
        url: 'https://en.wikipedia.org/wiki/Diamond_DA62',
      },
    ],
  },
  flaps: FLAPS,
  hasSpoilers: false,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, DA62_DIMENSIONS.noseGearStationM, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_HALF), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_HALF), steerable: false, braked: true },
    ],
    gearRetractable: true,
    // Only span, length, height, track, wheelbase and propeller diameter are published; the
    // remaining stations and heights are ESTIMATES from the aircraft's proportions.
    hull: [
      { id: 'nose', pos: P(0, 0, 0.95) },
      { id: 'tail', pos: P(9.0, 0, 1.25) },
      { id: 'wingtipL', pos: P(3.3, -SPAN_M / 2, 1.4) },
      { id: 'wingtipR', pos: P(3.3, SPAN_M / 2, 1.4) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 0.55) },
      { id: 'finTip', pos: P(8.7, 0, HEIGHT_M) },
      { id: 'propArcBottomL', pos: P(PROP_STATION_M, -ENGINE_Y_M, PROP_CLEARANCE_M) },
      { id: 'propArcBottomR', pos: P(PROP_STATION_M, ENGINE_Y_M, PROP_CLEARANCE_M) },
      // T-tail: tailplane on top of the fin.
      { id: 'tailplaneTipL', pos: P(LENGTH_M - 0.2, -1.7, 2.7) },
      { id: 'tailplaneTipR', pos: P(LENGTH_M - 0.2, 1.7, 2.7) },
    ],
    // Left front seat: 0.30 m left of the centreline, eye 1.55 m above the ground.
    eye: P(DATUM_STATION_M + 2.2, -0.3, 1.55),
    engines: [P(PROP_STATION_M, -ENGINE_Y_M, HUB_HEIGHT_M), P(PROP_STATION_M, ENGINE_Y_M, HUB_HEIGHT_M)],
    propDiameterM: PROP_DIAMETER_M,
  },
  // 90 % of MTOM: four on board with most of the main-tank fuel.
  defaultMassKg: 2070,
};
