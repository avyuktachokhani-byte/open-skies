/**
 * Cessna 172S Skyhawk SP — published figures and airframe geometry.
 *
 * PRIMARY SOURCE: Cessna Model 172S Nav III Information Manual (a duplicate of the Pilot's
 * Operating Handbook at issue; serials 172S9810 and on, Revision 3, 12 Oct 2006), cited as [POH].
 * Cross-checks: Textron Aviation's Skyhawk specification page [TXT], the FAA Aircraft
 * Characteristics Database [FAA] and Wikipedia [WIKI].
 *
 * Everything in `published` is a published number unless a comment says DERIVED.
 */

import type { AircraftData, FlapSetting } from '../../types';
import { bodyPoint, gearContact, type AircraftDimensions, type GroundStance } from './stance';

const LB = 0.45359237;
const FT = 0.3048;
const IN = 0.0254;

/**
 * Parked stance.
 *  - CG station: [POH] section 6 puts the datum at the firewall front face (FS 0), the MAC
 *    leading edge at FS 25.90 in and the MAC at 58.80 in, so 25 % MAC = FS 40.6 in. That is
 *    inside the certified CG range at the default mass (35.0 to 47.3 in; the forward limit
 *    moves to 41.0 in at 2550 lb). DERIVED: the spinner tip is taken as FS -51 in (scaled from
 *    the POH side view using the published 27 ft 2 in length), giving 2.33 m aft of the nose.
 *  - CG height and ground pitch: ESTIMATES (not published). The thrust line height IS
 *    published indirectly: 11 1/4 in propeller ground clearance + half the 76 in propeller.
 */
const STANCE: GroundStance = {
  cgStationM: (51 + 40.6) * IN, // 2.327 m
  cgHeightM: 1.15,
  groundPitchDeg: 1.0,
  gearStaticDeflectionM: 0.05,
};

/**
 * [POH] section 6 equipment list: main wheel arm FS 58.2 in, nose wheel arm FS -6.8 in (their
 * difference is the 65 in wheelbase). 51 in is the estimated spinner-tip offset explained above.
 */
const MAIN_STATION_M = (51 + 58.2) * IN;

export const C172S_DIMENSIONS: AircraftDimensions = {
  // [POH] Figure 1-1 note: "Wheel base length is 65 in."
  wheelbaseM: 65 * IN, // 1.651 m
  // [FAA] Aircraft Characteristics Database, C172: main gear width 8.4 ft.
  trackM: 8.4 * FT, // 2.56 m
  noseGearStationM: MAIN_STATION_M - 65 * IN,
  stance: STANCE,
};

/** [POH] Figure 1-1: propeller 76 in maximum diameter, 11 1/4 in ground clearance. */
const PROP_DIAMETER_M = 76 * IN;
const PROP_CLEARANCE_M = 11.25 * IN;
const THRUST_LINE_HEIGHT_M = PROP_CLEARANCE_M + PROP_DIAMETER_M / 2; // 1.251 m
const SPAN_M = (36 + 1 / 12) * FT; // 36 ft 1 in
const LENGTH_M = (27 + 2 / 12) * FT; // 27 ft 2 in
const HEIGHT_M = (8 + 11 / 12) * FT; // 8 ft 11 in
const TAILPLANE_SPAN_M = (11 + 4 / 12) * FT; // 11 ft 4 in, [POH] Figure 1-1

/**
 * [POH] flap lever detents: UP, 10 deg, 20 deg and FULL (30 deg); Vfe 110 KIAS at 10 deg,
 * 85 KIAS beyond. `position` is the mechanical fraction of full travel.
 * [POH] Figure 5-3 stall speeds at 2550 lb: UP 53, 10 deg 50-51, FULL 48 KCAS.
 */
const FLAPS: FlapSetting[] = [
  { label: 'UP', deg: 0, position: 0 },
  { label: '10°', deg: 10, position: 1 / 3 },
  { label: '20°', deg: 20, position: 2 / 3 },
  { label: 'FULL', deg: 30, position: 1 },
];

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);
const TRACK_HALF = C172S_DIMENSIONS.trackM / 2;

export const C172S_DATA: AircraftData = {
  id: 'c172s',
  name: 'Cessna 172S Skyhawk SP',
  manufacturer: 'Cessna (Textron Aviation)',
  short: 'C172S',
  category: 'single-piston',
  published: {
    // [POH] maximum take-off and landing weight 2550 lb; [TXT] 2,550 lb (1,157 kg).
    mtowKg: Math.round(2550 * LB), // 1157
    // [POH] standard empty weight 1663 lb ([TXT] quotes a basic empty weight of 1,680 lb).
    emptyKg: Math.round(1663 * LB), // 754
    mlwKg: Math.round(2550 * LB),
    // [POH] wing area 174 sq ft; [TXT] 174 sq ft (16.17 sq m).
    wingAreaM2: 16.17,
    wingSpanM: Math.round(SPAN_M * 100) / 100, // 11.00
    lengthM: Math.round(LENGTH_M * 100) / 100, // 8.28
    heightM: Math.round(HEIGHT_M * 100) / 100, // 2.72
    engine: {
      kind: 'piston',
      count: 1,
      model: 'Lycoming IO-360-L2A',
      // [POH] 180 BHP at 2700 RPM = 134 kW.
      powerKw: 134,
    },
    // [POH] stall speed, flaps up, power off: 53 KCAS (48 KIAS) at 2550 lb.
    stallCleanKt: 53,
    // [POH] stall speed, flaps down, power off: 48 KCAS (40 KIAS) at 2550 lb; [TXT] 48 kcas.
    stallLandingKt: 48,
    stallLandingMassKg: Math.round(2550 * LB),
    // [POH] "Cruise, 75% power at 8500 feet: 124 knots"; [TXT] maximum cruise 124 ktas.
    cruiseKtas: 124,
    cruiseAltFt: 8500,
    cruisePowerFraction: 0.75,
    // [POH] Vne 163 KIAS (160 KCAS); [TXT] maximum limit speed 163 kias.
    maxSpeedKt: 163,
    // [POH] service ceiling 14,000 ft; [TXT] 14,000 ft.
    serviceCeilingFt: 14000,
    // [POH] rate of climb at sea level 730 fpm; [TXT] 730 fpm.
    climbRateFpm: 730,
    // [POH] range at 10,000 ft, 45 % power, 53 gal usable, 45 min reserve: 638 nm ([TXT] 640 nm).
    rangeNm: 638,
    seats: '4',
    sources: [
      {
        label: '[POH] Cessna 172S Nav III Information Manual, Rev. 3 (performance, weights, three-view)',
        url: 'https://umaine.edu/flyingclub/wp-content/uploads/sites/382/2016/10/CessnaAIM_172SNAVIII_SkyhawkSP172SIMAUS.pdf',
      },
      {
        label: '[TXT] Textron Aviation, Cessna Skyhawk specifications',
        url: 'https://cessna.txtav.com/en/piston/cessna-skyhawk',
      },
      {
        label: '[FAA] FAA Aircraft Characteristics Database (C172: wheelbase, main gear width)',
        url: 'https://www.faa.gov/airports/engineering/aircraft_char_database',
      },
      {
        label: '[WIKI] Wikipedia, Cessna 172 (cross-check)',
        url: 'https://en.wikipedia.org/wiki/Cessna_172',
      },
    ],
  },
  flaps: FLAPS,
  hasSpoilers: false,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, C172S_DIMENSIONS.noseGearStationM, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_HALF), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_HALF), steerable: false, braked: true },
    ],
    gearRetractable: false,
    // Stations / heights not dimensioned in the POH are scaled from its three-view (ESTIMATES).
    hull: [
      { id: 'nose', pos: P(0, 0, THRUST_LINE_HEIGHT_M) },
      { id: 'propArcBottom', pos: P(0.25, 0, PROP_CLEARANCE_M) },
      { id: 'tail', pos: P(7.4, 0, 1.0) },
      { id: 'wingtipL', pos: P(2.57, -SPAN_M / 2, 2.25) },
      { id: 'wingtipR', pos: P(2.57, SPAN_M / 2, 2.25) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 0.65) },
      { id: 'finTip', pos: P(LENGTH_M - 0.2, 0, HEIGHT_M) },
      { id: 'tailplaneTipL', pos: P(7.2, -TAILPLANE_SPAN_M / 2, 1.1) },
      { id: 'tailplaneTipR', pos: P(7.2, TAILPLANE_SPAN_M / 2, 1.1) },
    ],
    // Left seat: eye about FS 38 in, 0.25 m left of the centreline, 1.65 m above the ground.
    eye: P((51 + 38) * IN, -0.25, 1.65),
    engines: [P(0.25, 0, THRUST_LINE_HEIGHT_M)],
    propDiameterM: Math.round(PROP_DIAMETER_M * 100) / 100, // 1.93
  },
  // About 90 % of MTOW: two people, baggage and roughly two-thirds fuel.
  defaultMassKg: 1040,
};
