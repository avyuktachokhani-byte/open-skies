/**
 * Boeing 787-9 Dreamliner with General Electric GEnx-1B74/75 engines, baseline weights
 * (MTOW 561,500 lb) — published figures and airframe geometry.
 *
 * Engine choice: GEnx-1B (the Rolls-Royce Trent 1000 is the alternative; Boeing's airport
 * planning data are common to both).
 *
 * Sources:
 *  [ACAP]  Boeing, "787 Airplane Characteristics for Airport Planning", D6-58333 Rev Q,
 *          October 2025: weights (2.1.2), dimensions (2.2.2), ground clearances (2.3.2),
 *          cockpit eye position and taxi attitude (4.4.1), gear footprint (7.2), gear loading
 *          versus CG (7.4.2).
 *  [TCDS]  UK CAA Type-Certificate Data Sheet UK.TC.A.00128, Boeing 787, Issue 2, 7 Aug 2026
 *          (validation of FAA T00021SE): VMO/MMO, maximum operating altitude, engine ratings.
 *  [FAA]   FAA Aircraft Characteristics Database, B789: approach speed at maximum landing weight.
 *  [ECTL]  EUROCONTROL Aircraft Performance Database, B789.
 *  [WIKI]  Wikipedia, Boeing 787 Dreamliner.
 *  [AI]    Airlines-Inform, Boeing 787-9 (wing area).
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

const LB = 0.45359237;

/** [ACAP] 2.2.2: nose to nose gear 17 ft 9 in (5.41 m); wheelbase 84 ft 9 in (25.83 m). */
const NOSE_GEAR_STATION_M = 5.41;
const WHEELBASE_M = 25.83;
const MAIN_STATION_M = NOSE_GEAR_STATION_M + WHEELBASE_M;

/**
 * Parked stance.
 *  - Ground pitch: PUBLISHED, [ACAP] 4.4.1 "taxi attitude" for the 787-9 is -0.52 deg.
 *  - CG station, DERIVED from the [ACAP] 7.4.2 chart (percent MAC against percent of weight on
 *    the main gear): 25 % MAC corresponds to 92.7 % of the weight on the main gear, so the CG is
 *    7.3 % of the 25.83 m wheelbase = 1.89 m ahead of the main-gear centre.
 *  - CG height is an ESTIMATE: just below the cabin floor (belly 1.75-1.85 m above the ground
 *    per [ACAP] 2.3.2, fuselage 5.94 m deep).
 */
const STANCE: GroundStance = {
  cgStationM: MAIN_STATION_M - 1.89,
  cgHeightM: 4.3,
  groundPitchDeg: -0.52,
  gearStaticDeflectionM: 0.3,
};

export const B789_DIMENSIONS: AircraftDimensions = {
  wheelbaseM: WHEELBASE_M, // [ACAP] 84 ft 9 in (25.83 m); [FAA] 84.8 ft
  trackM: 9.8, // [ACAP] 32 ft 2 in (9.80 m) between main-gear truck centres
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

const SPAN_M = 60.12; // [ACAP] 197 ft 3 in
const LENGTH_M = 62.81; // [ACAP] 206 ft 1 in
const ENGINE_Y_M = 9.91; // [ACAP] 32 ft 6 in from the centreline
const INTAKE_STATION_M = 20.8; // [ACAP] 68 ft 3 in, nacelle front face
const NACELLE_BOTTOM_HEIGHT_M = 0.72; // [ACAP] clearance F (GE engines) 0.69-0.76 m

/**
 * Flap lever detents on the 787 are UP / 1 / 5 / 10 / 15 / 17 / 18 / 20 / 25 / 30. To keep
 * the selector usable this data set carries SEVEN of them: UP, 1, 5, 15, 20, 25, 30 (10, 17
 * and 18 are additional take-off settings and are omitted).
 * Flaps 1 extends the leading-edge slats to their middle position with the trailing-edge flaps
 * still up; 5 to 20 add trailing-edge flap; 25 and 30 (the landing settings) also move the
 * slats to full extension. `deg` is the trailing-edge flap angle, taken as equal to the detent
 * number (0 at flaps 1, where only the slats move).
 */
const FLAPS: FlapSetting[] = [
  { label: 'UP', deg: 0, position: 0 },
  { label: '1', deg: 0, position: highLiftPosition(0.5, 0) },
  { label: '5', deg: 5, position: highLiftPosition(0.5, 5 / 30) },
  { label: '15', deg: 15, position: highLiftPosition(0.5, 15 / 30) },
  { label: '20', deg: 20, position: highLiftPosition(0.5, 20 / 30) },
  { label: '25', deg: 25, position: highLiftPosition(1, 25 / 30) },
  { label: '30', deg: 30, position: 1 },
];

const CRUISE_MACH = 0.85;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);
const TRACK_HALF = B789_DIMENSIONS.trackM / 2;

export const B789_DATA: AircraftData = {
  id: 'b789',
  name: 'Boeing 787-9 Dreamliner',
  manufacturer: 'Boeing',
  short: 'B787-9',
  category: 'widebody-jet',
  published: {
    // [ACAP] maximum design take-off weight 561,500 lb (254,692 kg). [FAA] and [ECTL] still list
    // the earlier 560,000 lb (254,011 kg); a 571,500 lb increased-weight option also exists.
    mtowKg: 254692,
    // [WIKI] operating empty weight 284,000 lb (128,850 kg), from earlier ACAP revisions.
    emptyKg: Math.round(284000 * LB),
    // [ACAP] maximum design landing weight 425,000 lb (192,776 kg); [FAA] 425,000 lb.
    mlwKg: 192776,
    // [AI] 360.5 m2. Boeing does not publish a wing area; this is the commonly quoted reference
    // area ([WIKI] gives an aspect ratio of 9.6, which implies about 377 m2 of gross area).
    wingAreaM2: 360.5,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    // [ACAP] 2.2.2: 55 ft 10 in (17.02 m).
    heightM: 17.02,
    engine: {
      kind: 'turbofan',
      count: 2,
      model: 'General Electric GEnx-1B74/75',
      // [TCDS] GEnx-1B74/75/P2 take-off (5 min) rating 341.2 kN (76,700 lbf), flat rated to
      // 31.7 deg C. (GE's data sheet quotes 74,100 lbf; Boeing markets the 787-9 at 71,000 lbf.)
      thrustKn: 341.2,
    },
    /*
     * Stall speeds — not published by Boeing; both values are DERIVED.
     *
     * Landing configuration (flaps 30) at MLW:
     *   [FAA] approach speed at maximum landing weight 144 kt (VREF, flaps 30, 425,000 lb).
     *   FAR 25.125 sets VREF at 1.23 x VSR (1-g stall speed), so VS1g = 144 / 1.23 = 117.1 kt
     *   (a landing CLmax of 2.36 on the 360.5 m2 reference area).
     *
     * Clean at MTOW — ENGINEERING ESTIMATE, expect +/- 5 %:
     *   No clean stall or minimum clean speed table for the 787 is publicly available. The
     *   value assumes the same clean 1-g CLmax as the A320 (1.32, from the FCOM-derived table
     *   cited in a320neo.ts) applied to the 787-9 reference wing area at MTOW:
     *   V = sqrt(2 W / (rho S CLmax)) = 180 kt.
     */
    stallCleanKt: 180,
    stallLandingKt: 117,
    stallLandingMassKg: 192776,
    // [ECTL] cruise Mach 0.85 (TAS 490 kt).
    cruiseMach: CRUISE_MACH,
    // Typical cruise level (not a published limit).
    cruiseAltFt: 39000,
    // DERIVED: Mach 0.85 in the ISA stratosphere = 488 KTAS.
    cruiseKtas: stratosphereKtas(CRUISE_MACH),
    // [TCDS] "VMO/MMO = 350 KEAS / 0.90 M".
    maxSpeedKt: 350,
    mmo: 0.9,
    // [TCDS] maximum operating altitude 43,100 ft; [ECTL] ceiling FL430.
    serviceCeilingFt: 43100,
    // [ECTL] initial climb (to 5000 ft): 2700 ft/min at 190 kt IAS, listed against a 254 011 kg
    // MTOW. This is a typical operational figure, not a certified one.
    climbRateFpm: 2700,
    // [WIKI] 7,565 nmi with 296 passengers (Boeing, baseline weights); [ECTL] 7565 NM.
    rangeNm: 7565,
    seats: '290 in two classes, 406 in one class',
    sources: [
      {
        label: '[ACAP] Boeing 787 Airplane Characteristics for Airport Planning, D6-58333 Rev Q (Oct 2025)',
        url: 'https://www.boeing.com/content/dam/boeing/v2/airports/acaps/787_ACAP_Rev_Q.pdf',
      },
      {
        label: '[TCDS] UK CAA Type-Certificate Data Sheet UK.TC.A.00128, Boeing 787, Issue 2',
        url: 'https://www.caa.co.uk/Documents/Download/3934/ca692457-336e-4190-840e-cd26cf498935/3998',
      },
      {
        label:
          '[FAA] FAA Aircraft Characteristics Database (B789): approach speed 144 kt at MLW; landing stall DERIVED as 144 / 1.23; clean stall is an ESTIMATE (clean CLmax 1.32)',
        url: 'https://www.faa.gov/airports/engineering/aircraft_char_database',
      },
      {
        label: '[ECTL] EUROCONTROL Aircraft Performance Database, B789 (climb rate, cruise, range)',
        url: 'https://learningzone.eurocontrol.int/ilp/customs/ATCPFDB/details.aspx?ICAO=B789',
      },
      {
        label: '[WIKI] Wikipedia, Boeing 787 Dreamliner (operating empty weight, range)',
        url: 'https://en.wikipedia.org/wiki/Boeing_787_Dreamliner',
      },
      {
        label: '[AI] Airlines-Inform, Boeing 787-9 (wing area 360.5 m2)',
        url: 'https://airlines-inform.com/commercial-aircraft/Boeing-787-9.html',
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
    // Heights are mid-range [ACAP] 2.3.2 ground clearances unless marked estimate.
    hull: [
      { id: 'nose', pos: P(0, 0, 4.0) }, // height: estimate
      { id: 'tail', pos: P(62.0, 0, 7.0) }, // [ACAP] 203 ft 5 in station; clearance M 6.88-7.14 m
      { id: 'wingtipL', pos: P(42.5, -SPAN_M / 2, 7.5) }, // clearance J 7.32-7.77 m
      { id: 'wingtipR', pos: P(42.5, SPAN_M / 2, 7.5) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.8) }, // clearance D 1.75-1.85 m
      { id: 'finTip', pos: P(61.5, 0, 16.95) }, // clearance N 16.81-17.09 m
      { id: 'nacelleBottomL', pos: P(INTAKE_STATION_M + 2.0, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      { id: 'nacelleBottomR', pos: P(INTAKE_STATION_M + 2.0, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      // Tailplane span is not dimensioned in [ACAP]; scaled from its plan view (estimate).
      { id: 'tailplaneTipL', pos: P(LENGTH_M - 0.3, -9.9, 7.6) },
      { id: 'tailplaneTipR', pos: P(LENGTH_M - 0.3, 9.9, 7.6) },
    ],
    // [ACAP] 4.4.1: pilot eye 2.64 m ahead of the nose gear, 0.53 m off the centreline and
    // 5.48 m above the ground.
    eye: P(NOSE_GEAR_STATION_M - 2.64, -0.53, 5.48),
    // Intake centres: nacelle bottom clearance plus an estimated 1.75 m nacelle radius.
    engines: [
      P(INTAKE_STATION_M, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.75),
      P(INTAKE_STATION_M, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.75),
    ],
  },
  // 80 % of MTOW: mid-way through a long-haul sector.
  defaultMassKg: 203800,
};
