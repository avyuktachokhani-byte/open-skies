/**
 * Airbus A320neo — A320-251N with CFM LEAP-1A26 engines, weight variant WV055
 * (MTOW 79 000 kg, MLW 67 400 kg) — published figures and airframe geometry.
 *
 * Sources:
 *  [AC]    Airbus, "A320 Aircraft Characteristics - Airport and Maintenance Planning",
 *          revision Jul 01/26: weights (2-1-1), dimensions (2-2-0), ground clearances (2-3-0),
 *          final approach speed (3-5-0), cockpit eye position (4-4-0), gear footprint (7-2-0),
 *          pavement loads (7-3-0).
 *  [TCDS]  UK CAA Type-Certificate Data Sheet UK.TC.A.00010 (A318/A319/A320/A321), issue of
 *          10 Nov 2026 (mirrors EASA.A.064): VMO/MMO, VFE table with slat/flap angles,
 *          maximum operating altitude.
 *  [ECTL]  EUROCONTROL Aircraft Performance Database, A20N.
 *  [FAA]   FAA Aircraft Characteristics Database, A20N.
 *  [WIKI]  Wikipedia, Airbus A320neo family / Airbus A320 family / CFM International LEAP.
 *  [FBW]   FlyByWire Simulations A32NX (open source), NXSpeeds.js: the A320neo VS1g table per
 *          configuration and gross weight, transcribed from the A320 FCOM.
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

/** [AC] 2-2-0: nose to nose-gear 5.07 m; wheelbase 12.64 m; track 7.59 m. */
const NOSE_GEAR_STATION_M = 5.07;
const WHEELBASE_M = 12.64;
const MAIN_STATION_M = NOSE_GEAR_STATION_M + WHEELBASE_M;

/**
 * Parked stance.
 *  - CG station, DERIVED from [AC] 7-3-0 (maximum pavement loads, A320neo WV056, 70 400 kg):
 *    static nose-gear load 9 780 kg at 17 % MAC and 33 080 kg per main leg at 40 % MAC put the
 *    CG 1.756 m and 0.761 m ahead of the main gear; interpolating, 25 % MAC is 1.41 m ahead
 *    of the main gear, i.e. 16.30 m aft of the nose.
 *  - Ground pitch, DERIVED from [AC] 2-3-0 door-sill clearances at maximum ramp weight
 *    (door 1 3.38-3.45 m, door 4 3.50-3.60 m): the cabin floor sits about 0.3 deg nose down.
 *  - CG height is an ESTIMATE: just below the cabin floor (fuselage belly 1.60 m and crown
 *    5.9 m above the ground per [AC] 2-3-0).
 */
const STANCE: GroundStance = {
  cgStationM: MAIN_STATION_M - 1.41,
  cgHeightM: 3.35,
  groundPitchDeg: -0.3,
  gearStaticDeflectionM: 0.2,
};

export const A320NEO_DIMENSIONS: AircraftDimensions = {
  wheelbaseM: WHEELBASE_M, // [AC] 12.64 m (41.47 ft); [FAA] 41.5 ft
  trackM: 7.59, // [AC] 7.59 m (24.90 ft) between main-leg centres
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

const SPAN_M = 35.8; // [AC] with sharklets
const LENGTH_M = 37.57; // [AC]
const TAILPLANE_SPAN_M = 12.45; // [AC]
const ENGINE_Y_M = 5.75; // [AC] engine centreline from the aircraft centreline
const INTAKE_STATION_M = 11.14; // [AC] nacelle front face, LEAP-1A
const NACELLE_BOTTOM_HEIGHT_M = 0.46; // [AC] clearance N1 at maximum ramp weight

/**
 * High-lift configurations as shown on the ECAM: 0 / 1 / 1+F / 2 / 3 / FULL.
 * The real lever has five detents (0, 1, 2, 3, FULL); detent 1 gives CONF 1+F on the ground
 * and for take-off (the flaps retract automatically at 210 kt, per [TCDS]) and CONF 1 (slats
 * only) when selected in flight at speed. Here both are separate, selectable settings so the
 * configuration is always explicit.
 * Slat / flap angles from [TCDS] (A320 with LEAP-1A): 1 = 18/0, 1+F = 18/10, 2 = 22/15,
 * 3 = 22/20, FULL = 27/40; VFE 230 / 215 / 200 / 185 / 177 kt.
 * `deg` is the trailing-edge flap angle; `position` blends slat and flap travel (see
 * highLiftPosition). For shaping lift versus configuration, [FBW] gives VS1g at 65 t:
 * clean 155, CONF 1 127, 1+F 117, 2 114, 3 112, FULL 105 kt.
 */
const FLAPS: FlapSetting[] = [
  { label: '0', deg: 0, position: 0 },
  { label: '1', deg: 0, position: highLiftPosition(18 / 27, 0) },
  { label: '1+F', deg: 10, position: highLiftPosition(18 / 27, 10 / 40) },
  { label: '2', deg: 15, position: highLiftPosition(22 / 27, 15 / 40) },
  { label: '3', deg: 20, position: highLiftPosition(22 / 27, 20 / 40) },
  { label: 'FULL', deg: 40, position: 1 },
];

const CRUISE_MACH = 0.78;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);
const TRACK_HALF = A320NEO_DIMENSIONS.trackM / 2;

export const A320NEO_DATA: AircraftData = {
  id: 'a320neo',
  name: 'Airbus A320neo',
  manufacturer: 'Airbus',
  short: 'A320neo',
  category: 'narrowbody-jet',
  published: {
    // [AC] WV055: MTOW 79 000 kg, MLW 67 400 kg, MZFW 64 300 kg; [ECTL] 79 000 kg; [FAA] 174,165 lb.
    mtowKg: 79000,
    // [WIKI] operating empty weight 44.3 t (MZFW 64.3 t minus the 20 t maximum payload of [AC]).
    emptyKg: 44300,
    mlwKg: 67400,
    // [WIKI] A320 family table: 124 m2 with sharklets (the pre-sharklet reference area usually
    // quoted is 122.6 m2).
    wingAreaM2: 124,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    // [AC] / [ECTL] 11.76 m.
    heightM: 11.76,
    engine: {
      kind: 'turbofan',
      count: 2,
      model: 'CFM International LEAP-1A26',
      // [WIKI] LEAP-1A26 take-off thrust 120.64 kN (27,120 lbf) from the EASA engine TCDS E.110;
      // [ECTL] 2 x 120.6 kN.
      thrustKn: 120.64,
    },
    /*
     * Stall speeds — an airliner's stall speeds are not headline figures.
     *
     * Landing configuration (CONF FULL) at MLW — DERIVED from a published approach speed:
     *   [AC] 3-5-0: "The final approach speed is 131.5 kt at a MLW of 67 400 kg", defined as
     *   the threshold speed at the maximum certificated flap setting. CS/FAR 25.125 sets that
     *   reference speed at 1.23 x VSR (the 1-g stall speed), so VS1g = 131.5 / 1.23 = 106.9 kt.
     *   Cross-check: the FCOM-derived table in [FBW] gives 105 + 0.8 x (67.4 - 65) = 106.9 kt.
     *
     * Clean at MTOW — FCOM-DERIVED TABLE, not an Airbus headline figure:
     *   [FBW] clean-configuration VS1g between 75 t and 80 t is 166 + 1.2 x (m - 75) kt, i.e.
     *   170.8 kt at 79 t (clean 1-g CLmax of 1.32 on the 124 m2 wing).
     */
    stallCleanKt: 171,
    stallLandingKt: 107,
    stallLandingMassKg: 67400,
    // [ECTL] cruise Mach 0.78 (TAS 450 kt); [WIKI] cruise Mach 0.78.
    cruiseMach: CRUISE_MACH,
    // Typical cruise level (not a published limit).
    cruiseAltFt: 37000,
    // DERIVED: Mach 0.78 in the ISA stratosphere = 447 KTAS.
    cruiseKtas: stratosphereKtas(CRUISE_MACH),
    // [TCDS] VMO 350 kt IAS, MMO 0.82.
    maxSpeedKt: 350,
    mmo: 0.82,
    // [TCDS] maximum operating altitude 39 100 ft, 39 800 ft with modification 30748
    // ([ECTL] ceiling FL390).
    serviceCeilingFt: 39800,
    // [ECTL] initial climb (to 5000 ft): 2200 ft/min at 175 kt IAS, listed against a 79 000 kg
    // MTOW. This is a typical operational figure, not a certified one.
    climbRateFpm: 2200,
    // [WIKI] typical range 3,500 nmi with 165 passengers (Airbus); [ECTL] 3500 NM.
    rangeNm: 3500,
    seats: '150-180 in two classes, 194 maximum',
    sources: [
      {
        label: '[AC] Airbus A320 Aircraft Characteristics - Airport and Maintenance Planning (Jul 2026)',
        url: 'https://mediaassets.airbus.com/pm_38_916_916266-iujedqawwy.pdf?fileName=aca32001-jul-2026-2.pdf',
      },
      {
        label: '[TCDS] UK CAA Type-Certificate Data Sheet UK.TC.A.00010, A318/A319/A320/A321',
        url: 'https://www.caa.co.uk/Documents/Download/3934/ca692457-336e-4190-840e-cd26cf498935/4023',
      },
      {
        label: '[ECTL] EUROCONTROL Aircraft Performance Database, A20N (climb rate, cruise, range)',
        url: 'https://learningzone.eurocontrol.int/ilp/customs/ATCPFDB/details.aspx?ICAO=A20N',
      },
      {
        label: '[FAA] FAA Aircraft Characteristics Database (A20N)',
        url: 'https://www.faa.gov/airports/engineering/aircraft_char_database',
      },
      {
        label: '[WIKI] Wikipedia, Airbus A320neo family (empty weight, range, engine thrust)',
        url: 'https://en.wikipedia.org/wiki/Airbus_A320neo_family',
      },
      {
        label:
          '[FBW] FlyByWire A32NX NXSpeeds.js, FCOM-derived VS1g table: clean stall DERIVED from it (170.8 kt at 79 t); landing stall DERIVED as published approach speed 131.5 kt / 1.23',
        url: 'https://github.com/flybywiresim/aircraft/blob/v0.11.0/fbw-a32nx/src/base/flybywire-aircraft-a320-neo/html_ui/Pages/A32NX_Utils/NXSpeeds.js',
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
      { id: 'nose', pos: P(0, 0, 3.3) }, // height: estimate
      { id: 'tail', pos: P(LENGTH_M, 0, 4.74) }, // clearance AP
      { id: 'wingtipL', pos: P(23.0, -SPAN_M / 2, 4.05) }, // clearance W2, tip station from 2-2-0
      { id: 'wingtipR', pos: P(23.0, SPAN_M / 2, 4.05) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.6) }, // clearance BF1
      { id: 'finTip', pos: P(36.4, 0, 11.98) }, // clearance VT
      { id: 'nacelleBottomL', pos: P(INTAKE_STATION_M + 1.5, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      { id: 'nacelleBottomR', pos: P(INTAKE_STATION_M + 1.5, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M) },
      { id: 'tailplaneTipL', pos: P(36.0, -TAILPLANE_SPAN_M / 2, 5.46) }, // clearance HT
      { id: 'tailplaneTipR', pos: P(36.0, TAILPLANE_SPAN_M / 2, 5.46) },
    ],
    // [AC] 4-4-0: pilot eye 2.41 m aft of the nose, 0.53 m off the centreline, 4.56 m above ground.
    eye: P(2.41, -0.53, 4.56),
    // Intake centres: nacelle bottom clearance plus an estimated 1.22 m nacelle radius.
    engines: [
      P(INTAKE_STATION_M, -ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.22),
      P(INTAKE_STATION_M, ENGINE_Y_M, NACELLE_BOTTOM_HEIGHT_M + 1.22),
    ],
  },
  // 80 % of MTOW: a full cabin part-way through a medium sector.
  defaultMassKg: 63200,
};
