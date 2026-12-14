/**
 * Airbus A350-900 — A350-941 with Rolls-Royce Trent XWB-84 engines, weight variant WV010
 * (MTOW 280 000 kg, MLW 207 000 kg) — published figures and airframe geometry.
 *
 * Sources:
 *  [AC]    Airbus, "A350 Aircraft Characteristics - Airport and Maintenance Planning",
 *          revision Jul 01/26: weights (2-1-1), dimensions (2-2-0), ground clearances (2-3-0),
 *          final approach speed (3-5-0), cockpit eye position (4-4-0), pavement loads (7-3-0).
 *  [TCDS]  UK CAA Type-Certificate Data Sheet UK.TC.A.00157, Airbus A350, Issue 1, 3 Feb 2026
 *          (validation of EASA.A.151): engines, maximum operating altitude.
 *  [ECTL]  EUROCONTROL Aircraft Performance Database, A359.
 *  [FAA]   FAA Aircraft Characteristics Database, A359.
 *  [WIKI]  Wikipedia, Airbus A350.
 *  [ICAS]  H. Strueber (Airbus), "The Aerodynamic Design of the A350 XWB-900 High Lift System",
 *          ICAS 2014: high-lift configurations.
 *  [CARDS] Brainscape "A350 Limitations" study cards (unofficial): VMO.
 *
 * Everything in `published` is a published number unless a comment says DERIVED.
 */

import type { AircraftData, FlapSetting } from '../../types';
import {
  bodyPoint,
  gearContact,
  highLiftPosition,
  stratosphereKtas,
  type AircraftDimensions,
  type GroundStance,
} from './stance';

/** [AC] 2-2-0: nose to nose gear 4.63 m; wheelbase 28.66 m. */
const NOSE_GEAR_STATION_M = 4.63;
const WHEELBASE_M = 28.66;
const MAIN_STATION_M = NOSE_GEAR_STATION_M + WHEELBASE_M;

/**
 * Parked stance.
 *  - CG station, DERIVED from the [AC] 7-3-0 pavement loads for WV007 (268 900 kg ramp weight):
 *    25 410 kg on the nose gear with the CG at 23.14 % MAC and 128 150 kg on each main gear with
 *    the CG at 38.1 % MAC. Moments about the main gear put those two CG positions 2.71 m and
 *    1.34 m ahead of the main-gear centre, so 25 % MAC is 2.54 m ahead of it.
 *  - Ground pitch, DERIVED from the [AC] 2-3-0 door-sill clearances (door 1 at 5.04 m, door 4 at
 *    5.28 m, both on the same cabin floor): the nose sits about 0.25 deg low.
 *  - CG height is an ESTIMATE: just below the cabin floor (belly fairing 1.96 m above the
 *    ground, fuselage 6.09 m deep).
 */
const STANCE: GroundStance = {
  cgStationM: MAIN_STATION_M - 2.54,
  cgHeightM: 4.8,
  groundPitchDeg: -0.25,
  gearStaticDeflectionM: 0.3,
};

export const A359_DIMENSIONS: AircraftDimensions = {
  wheelbaseM: WHEELBASE_M, // [AC] 28.66 m; [FAA] 94.03 ft
  trackM: 10.6, // [AC] 10.60 m between main-gear bogie centres
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

const SPAN_M = 64.75; // [AC]
const FUSELAGE_LENGTH_M = 65.26; // [AC]; the swept fin tip makes the overall length 66.80 m
const TAILPLANE_SPAN_M = 18.79; // [AC]
const ENGINE_Y_M = 10.5; // [AC] engine centreline from the aircraft centreline
const INTAKE_STATION_M = 21.97; // [AC] nacelle front face
const NACELLE_BOTTOM_HEIGHT_M = 0.76; // [AC] clearance N1

/**
 * Flap lever positions as shown on the A350 slat/flap display: 0 / 1 / 1+F / 2 / 3 / FULL.
 * [ICAS] describes them as "a flap-less setting for holding pattern, three take-off and a
 * landing configuration". As on the A320, the lever itself has five detents and detent 1 gives
 * either CONF 1 (leading edge only) or CONF 1+F; here both are separate, selectable settings.
 *
 * Airbus does not publish the surface angles of each configuration in any of the sources cited
 * above, so `deg` (trailing-edge flap angle, used for display and animation only) is an
 * APPROXIMATE value, and the leading-edge fraction (two-thirds for every setting except FULL)
 * is an assumption carried over from the A320.
 */
const FLAP_FULL_DEG = 37;
const FLAPS: FlapSetting[] = [
  { label: '0', deg: 0, position: 0 },
  { label: '1', deg: 0, position: highLiftPosition(2 / 3, 0) },
  { label: '1+F', deg: 6, position: highLiftPosition(2 / 3, 6 / FLAP_FULL_DEG) },
  { label: '2', deg: 20, position: highLiftPosition(2 / 3, 20 / FLAP_FULL_DEG) },
  { label: '3', deg: 26, position: highLiftPosition(2 / 3, 26 / FLAP_FULL_DEG) },
  { label: 'FULL', deg: FLAP_FULL_DEG, position: 1 },
];

const CRUISE_MACH = 0.85;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);
const TRACK_HALF = A359_DIMENSIONS.trackM / 2;

export const A359_DATA: AircraftData = {
  id: 'a359',
  name: 'Airbus A350-900',
  manufacturer: 'Airbus',
  short: 'A350-900',
  category: 'widebody-jet',
  published: {
    // [AC] 2-1-1, WV010: maximum take-off weight 280 000 kg.
    mtowKg: 280000,
    // DERIVED by [WIKI] from Airbus figures: maximum zero-fuel weight 195.7 t minus maximum
    // payload 53.3 t = 142.4 t operating empty weight.
    emptyKg: 142400,
    // [AC] 2-1-1, WV010: maximum landing weight 207 000 kg.
    mlwKg: 207000,
    // [WIKI] wing area 442 m2 (Airbus does not quote it in [AC]).
    wingAreaM2: 442,
    wingSpanM: SPAN_M,
    // [AC] 2-2-0: overall length 66.80 m.
    lengthM: 66.8,
    // [ECTL] and [WIKI]: 17.05 m. ([AC] 2-3-0 gives the fin-tip clearance as 17.11 to 17.47 m
    // depending on weight and CG.)
    heightM: 17.05,
    engine: {
      kind: 'turbofan',
      count: 2,
      model: 'Rolls-Royce Trent XWB-84',
      // [WIKI] take-off thrust 374.5 kN (84,200 lbf), from EASA TCDS E.111; [ECTL] 374 kN.
      thrustKn: 374.5,
    },
    /*
     * Stall speeds — not published by Airbus; both values are DERIVED.
     *
     * Landing configuration (CONF FULL) at MLW:
     *   [AC] 3-5-0: the final approach speed is 140 kt at a MLW of 207 000 kg ([ECTL] and
     *   [FAA] also give 140 kt). CS 25.125 sets that reference speed at 1.23 x VSR (the 1-g
     *   stall speed), so VS1g = 140 / 1.23 = 113.8 kt (a landing CLmax of 2.19 on 442 m2).
     *
     * Clean at MTOW — ENGINEERING ESTIMATE, expect +/- 5 %:
     *   No clean stall or minimum clean speed table for the A350 is publicly available. The
     *   value assumes the same clean 1-g CLmax as the A320 (1.32, from the FCOM-derived table
     *   cited in a320neo.ts) applied to the A350-900 wing area at MTOW:
     *   V = sqrt(2 W / (rho S CLmax)) = 170 kt.
     */
    stallCleanKt: 170,
    stallLandingKt: 114,
    stallLandingMassKg: 207000,
    // [ECTL] cruise Mach 0.85 (TAS 490 kt); [WIKI] Mach 0.85 cruise.
    cruiseMach: CRUISE_MACH,
    // Typical cruise level (not a published limit).
    cruiseAltFt: 39000,
    // DERIVED: Mach 0.85 in the ISA stratosphere = 488 KTAS.
    cruiseKtas: stratosphereKtas(CRUISE_MACH),
    // VMO 340 kt: [CARDS] only. [TCDS] refers to the AFM for airspeed limits, so this figure is
    // not confirmed by a primary source.
    maxSpeedKt: 340,
    // [WIKI] "maximum operating speed of Mach 0.89" (Aviation Week pilot report); [CARDS] agrees.
    mmo: 0.89,
    // [TCDS] maximum operating altitude 43 100 ft; [ECTL] ceiling FL430.
    serviceCeilingFt: 43100,
    // [ECTL] initial climb (to 5000 ft): 3000 ft/min at 220 kt IAS, listed against a 268 000 kg
    // MTOW. This is a typical operational figure, not a certified one.
    climbRateFpm: 3000,
    // [ECTL] 8100 NM; [WIKI] 8,100 nmi with 325 seats at 280 t MTOW (8,500 nmi at 283 t).
    rangeNm: 8100,
    // [AC] standard layout 315 seats (48 business, 267 economy); [TCDS] evacuation limit 440.
    seats: '315 in two classes, 440 maximum',
    sources: [
      {
        label: '[AC] Airbus A350 Aircraft Characteristics - Airport and Maintenance Planning (Jul 2026)',
        url: 'https://mediaassets.airbus.com/pm_38_916_916746-gxtwm2qvq4.pdf?fileName=a350-aircraft-characteristics-airport-and-maintenance-planning.pdf',
      },
      {
        label: '[TCDS] UK CAA Type-Certificate Data Sheet UK.TC.A.00157, Airbus A350, Issue 1',
        url: 'https://www.caa.co.uk/Documents/Download/3934/ca692457-336e-4190-840e-cd26cf498935/3888',
      },
      {
        label:
          '[ECTL] EUROCONTROL Aircraft Performance Database, A359 (climb rate, cruise, range); landing stall DERIVED as published approach speed 140 kt / 1.23; clean stall is an ESTIMATE (clean CLmax 1.32)',
        url: 'https://learningzone.eurocontrol.int/ilp/customs/ATCPFDB/details.aspx?ICAO=A359',
      },
      {
        label: '[FAA] FAA Aircraft Characteristics Database (A359)',
        url: 'https://www.faa.gov/airports/engineering/aircraft_char_database',
      },
      {
        label: '[WIKI] Wikipedia, Airbus A350 (wing area, empty weight, engine thrust, MMO)',
        url: 'https://en.wikipedia.org/wiki/Airbus_A350',
      },
      {
        label: '[ICAS] H. Strueber, The Aerodynamic Design of the A350 XWB-900 High Lift System, ICAS 2014',
        url: 'https://www.icas.org/ICAS_ARCHIVE/ICAS2014/data/papers/2014_0298_paper',
      },
      {
        label: '[CARDS] Brainscape A350 Limitations study cards (unofficial; VMO 340 kt / MMO 0.89)',
        url: 'https://www.brainscape.com/flashcards/a350-limitations-5831721/packs/8886131',
      },
    ],
  },
  flaps: FLAPS,
  hasSpoilers: true,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, NOSE_GEAR_STATION_M, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_HALF), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_HALF), steerable: false, braked: true },
    ],
    gearRetractable: true,
    // Heights are [AC] 2-3-0 ground clearances at maximum ramp weight unless marked estimate.
    hull: [
      { id: 'nose', pos: P(0, 0, 4.6) }, // height: estimate
      { id: 'tail', pos: P(FUSELAGE_LENGTH_M, 0, 6.7) }, // clearance AP
      { id: 'wingtipL', pos: P(45.5, -SPAN_M / 2, 7.02) }, // clearance W2, tip station from 2-2-0
      { id: 'wingtipR', pos: P(45.5, SPAN_M / 2, 7.02) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.96) }, // clearance BF2
      { id: 'finTip', pos: P(65.1, 0, 17.26) }, // clearance VT
      { id: 'nacelleBottomL', pos: P(INTAKE_STATION_M + 2.5, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      { id: 'nacelleBottomR', pos: P(INTAKE_STATION_M + 2.5, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      { id: 'tailplaneTipL', pos: P(65.6, -TAILPLANE_SPAN_M / 2, 7.75) }, // clearance HT
      { id: 'tailplaneTipR', pos: P(65.6, TAILPLANE_SPAN_M / 2, 7.75) },
    ],
    // [AC] 4-4-0: pilot eye 3.04 m aft of the nose and 0.53 m off the centreline. The eye height
    // is not given; ESTIMATE 6.2 m (0.39 m above the 5.82 m CP1 clearance, the same offset as on
    // the A320).
    eye: P(3.04, -0.53, 6.2),
    // Intake centres: nacelle bottom clearance plus an estimated 1.95 m nacelle radius.
    engines: [
      P(INTAKE_STATION_M, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.95),
      P(INTAKE_STATION_M, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.95),
    ],
  },
  // 80 % of MTOW: mid-way through a long-haul sector.
  defaultMassKg: 224000,
};
