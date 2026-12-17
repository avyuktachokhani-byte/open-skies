/**
 * Lockheed Martin (General Dynamics) F-16C Fighting Falcon, Block 50 with one General Electric
 * F110-GE-129 — published figures and airframe geometry. Flight only: no weapons, no stores; the
 * wingtip launch rails are part of the airframe and stay (empty).
 *
 * Sources (ids as in the jets-research figures table):
 *  [TP1538]   NASA TP-1538, Nguyen et al. 1979, F-16 simulation model: reference geometry and mass
 *             (Table I), three-view (Fig. 2), lift curve (Fig. 9), FLCS limits (App. A).
 *  [WPF16]    Wikipedia, General Dynamics F-16 Fighting Falcon, specifications (cites the USAF fact
 *             sheet, Frawley, and the Hellenic AF F-16C/D Block 50/52+ flight manual).
 *  [AFFS16]   USAF fact sheet "F-16 Fighting Falcon" (internal fuel; seen as a search extract only).
 *  [WPF110]   Wikipedia, General Electric F110 (F110-GE-129 ratings).
 *  [AWF16]    Aerospaceweb.org F-16 data (gear track and wheelbase, climb rate, field lengths).
 *  [C1SV]     Code One (Lockheed Martin), J. B. Dryden, "Semper Viper!" (roll-rate command).
 *  [DASH1F16] F-16 flight manual as quoted on simulator forums (approach AoA, ALT FLAPS angle):
 *             reliability C, not verified against the manual itself.
 *  [CC0M]     Geometry not given by any source above (gear stations, heights, eye, nozzle) was
 *             MEASURED from the CC0 visual model "General Dynamics F-16C Fighting Falcon" (Sketchfab
 *             user mgg8, airmuseums.co.uk) whose span (9.44 m), length (15.12 m), height (5.03 m),
 *             track (2.36 m) and wheelbase (4.00 m) agree with the published figures to 1 %. It is
 *             an artist's model, not a published drawing: every such number is an ESTIMATE.
 *
 * Everything in `published` is a published number unless a comment says DERIVED / ESTIMATE /
 * DESIGN POINT; `published.fighter.notPublished` lists the required fields that are not published.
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

/** [AWF16] wheelbase 13.17 ft (4.0 m), track 7.79 ft (2.37 m). */
const WHEELBASE_M = 4.0;
const TRACK_M = 2.37;
/** ESTIMATE [CC0M]: main-wheel axle 9.20 m aft of the nose (pitot) tip; nose wheel = mains - wheelbase. */
const MAIN_STATION_M = 9.2;
const NOSE_GEAR_STATION_M = Math.round((MAIN_STATION_M - WHEELBASE_M) * 100) / 100;

/** [TP1538] Table I: wing area 27.87 m2, reference span 9.144 m, mean aerodynamic chord 3.45 m. */
const WING_AREA_M2 = 27.87;
const REF_SPAN_M = 9.144;
const MAC_M = 3.45;
/** [AWF16] leading-edge sweep 40 deg; trailing edge unswept. */
const LE_SWEEP_DEG = 40;
/** ESTIMATE [CC0M]: wing trailing edge 10.85 m aft of the nose tip. */
const WING_TE_STATION_M = 10.85;

/**
 * Nominal CG at the TP-1538 reference position, 0.35 MAC — DERIVED. The straight-tapered wing
 * with S = 27.87 m2, b = 9.144 m and MAC = 3.45 m has root chord cr and tip chord ct with
 * cr + ct = 2S/b and cr^2 + cr ct + ct^2 = 1.5 MAC (cr + ct): cr = 4.965 m, ct = 1.131 m. With the
 * trailing edge unswept, the root leading edge is cr ahead of it; the MAC lies at
 * y = (b/6)(1 + 2 lambda)/(1 + lambda) = 1.807 m, its leading edge 1.807 tan 40 deg = 1.516 m aft
 * of the root leading edge. CG = TE - cr + 1.516 + 0.35 MAC = 8.61 m aft of the nose tip
 * (14.7 % of the weight on the nose wheel).
 */
function referenceCgStation(): number {
  const sum = (2 * WING_AREA_M2) / REF_SPAN_M;
  const product = sum * sum - 1.5 * MAC_M * sum;
  const root = (sum + Math.sqrt(sum * sum - 4 * product)) / 2;
  const taper = (sum - root) / root;
  const yMac = (REF_SPAN_M / 6) * ((1 + 2 * taper) / (1 + taper));
  const macLe = WING_TE_STATION_M - root + yMac * Math.tan((LE_SWEEP_DEG * Math.PI) / 180);
  return Math.round((macLe + 0.35 * MAC_M) * 100) / 100;
}

/**
 * Parked stance. ESTIMATES [CC0M]: fuselage reference line level on the ground; CG height on
 * the engine axis (1.8 m); 0.10 m strut-and-tyre compression at rest.
 */
const STANCE: GroundStance = {
  cgStationM: referenceCgStation(),
  cgHeightM: 1.8,
  groundPitchDeg: 0,
  gearStaticDeflectionM: 0.1,
};

export const F16C_DIMENSIONS: AircraftDimensions = {
  wheelbaseM: WHEELBASE_M,
  trackM: TRACK_M,
  noseGearStationM: NOSE_GEAR_STATION_M,
  stance: STANCE,
};

/** [TP1538] Fig. 2: span 9.45 m over the (empty) wingtip launchers, length 15.09 m, height 5.01 m. */
const SPAN_M = 9.45;
const LENGTH_M = 15.09;
const HEIGHT_M = 5.01;
/** [AWF16] tailplane span 5.57 m. */
const TAILPLANE_SPAN_M = 5.57;

/**
 * The F-16 has no flap lever: the leading-edge flaps are scheduled by the flight-control computer
 * and the flaperons droop as flaps with the gear down [TP1538]. The ALT FLAPS switch (NORM /
 * EXTEND) lowers them with the gear up. AUTO is the normal position; ALT FLAPS 20 deg is the
 * flight manual as quoted on forums [DASH1F16] (C, not verified).
 */
const FLAPS: FlapSetting[] = [
  { label: 'AUTO', deg: 0, position: 0 },
  { label: 'ALT FLAPS', deg: 20, position: 1 },
];

/** Subsonic transit DESIGN POINT (no cruise figure is published for a fighter). */
const DESIGN_CRUISE_MACH = 0.85;
const MTOW_KG = Math.round(42300 * LB_TO_KG);
/** [TP1538] Fig. 9: untrimmed CL 1.56 at 25 deg, the FLCS angle-of-attack limit. */
const CL_AT_AOA_LIMIT = 1.56;

const P = (stationM: number, yM: number, heightM: number) => bodyPoint(STANCE, stationM, yM, heightM);

export const F16C_DATA: AircraftData = {
  id: 'f16c',
  name: 'F-16C Fighting Falcon',
  manufacturer: 'Lockheed Martin',
  short: 'F-16C',
  category: 'fighter',
  published: {
    // [WPF16] Block 50/52 maximum take-off weight 42,300 lb (19,187 kg); also f-16.net, Aerospaceweb.
    // The USAF fact sheet gives 37,500 lb for the generic F-16C/D.
    mtowKg: MTOW_KG,
    // [WPF16] Block 50 empty weight 18,900 lb (8,573 kg); other sources 18,238-19,700 lb.
    emptyKg: Math.round(18900 * LB_TO_KG),
    wingAreaM2: WING_AREA_M2,
    wingSpanM: SPAN_M,
    lengthM: LENGTH_M,
    // [TP1538] 5.01 m; [WPF16] 16 ft (4.88 m); f-16.net 16 ft 8.5 in (5.09 m). TP-1538 is used
    // because the geometry is built to the same drawing.
    heightM: HEIGHT_M,
    engine: {
      kind: 'afterburning-turbofan',
      count: 1,
      model: 'General Electric F110-GE-129',
      // [WPF110] maximum (full afterburner) 29,500 lbf; GE: "thrust class 29,000 lb".
      thrustKn: Math.round(29500 * LBF_TO_KN * 100) / 100,
      // [WPF110] intermediate (MIL, dry) 17,155 lbf.
      dryThrustKn: Math.round(17155 * LBF_TO_KN * 100) / 100,
    },
    // DERIVED: 1-g speed at the 25 deg AoA limit (CL 1.56 [TP1538] Fig. 9), sea level, at MTOW.
    stallCleanKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_AT_AOA_LIMIT)),
    // DERIVED the same way: the lift increment of the drooped flaperons is not published.
    stallLandingKt: Math.round(oneGSpeedKt(MTOW_KG, WING_AREA_M2, CL_AT_AOA_LIMIT)),
    stallLandingMassKg: MTOW_KG,
    cruiseMach: DESIGN_CRUISE_MACH,
    cruiseAltFt: 36089,
    cruiseKtas: stratosphereKtas(DESIGN_CRUISE_MACH),
    // DERIVED: the published sea-level maximum speed, 800 kt [WPF16], is also a calibrated
    // airspeed (at sea level CAS = TAS); used as the airspeed limit.
    maxSpeedKt: 800,
    mmo: 2.05,
    // [WPF16] 50,000 ft (USAF: "above 50,000 feet").
    serviceCeilingFt: 50000,
    // [AWF16] maximum climb rate 50,000 ft/min, conditions not stated (C).
    climbRateFpm: 50000,
    seats: '1',
    fighter: {
      // The climb rate is C grade (conditions not stated).
      unverified: ['climbRateFpm'],
      // [WPF16] Mach 2.05 at 40,000 ft, clean (f-16.net: maximum short-endurance speed).
      maxMach: 2.05,
      maxMachAltFt: 40000,
      // [WPF16] 800 kt (Mach 1.2) at sea level.
      maxSeaLevelKtas: 800,
      // [TP1538] FLCS g limiter, 9 g (Category I).
      gLimitPos: 9,
      // Not published in any opened source (forums quote -3.0 g).
      gLimitNeg: null,
      // [TP1538] App. A limiter: about 25 deg in 1-g flight; confirmed for production aircraft by
      // the NASA MATV paper ("the current 25 degrees angle of attack").
      aoaLimitDeg: 25,
      // [C1SV] 324 deg/s maximum roll-rate command within the first 90 deg (TP-1538 sim: 308).
      rollRateDegS: 324,
      rollRateNote: 'maximum roll-rate command, Category I (Code One)',
      // [DASH1F16] on-speed AoA 13 deg (C); no published approach speed.
      approach: { aoaDeg: 13, flapLabel: 'AUTO' },
      // [AWF16] F-16A with 4,000 lb external load, conditions not stated (C).
      takeoff: { groundRollM: Math.round(1750 * 0.3048), reheat: null, flapLabel: 'AUTO' },
      landingRoll: { m: Math.round(2650 * 0.3048), chute: false },
      // [AFFS16] 7,000 lb JP-8 (Aerospaceweb 7,160 lb).
      internalFuelKg: Math.round(7000 * LB_TO_KG),
      // [WPF16] no brake parachute on USAF Block 50/52 (some export F-16s carry one).
      dragChute: false,
      notPublished: [
        {
          field: 'stallCleanKt',
          kind: 'derived',
          basis: '1-g speed at the 25 deg AoA limit, CL 1.56 (NASA TP-1538 Fig. 9), sea level, MTOW',
        },
        {
          field: 'stallLandingKt',
          kind: 'derived',
          basis: 'as the clean value: the flaperon (flap) lift increment is not published',
        },
        { field: 'stallLandingMassKg', kind: 'design-point', basis: 'MTOW (no landing mass is published)' },
        { field: 'cruiseKtas', kind: 'design-point', basis: 'Mach 0.85 at 36,089 ft; no cruise figure is published' },
        { field: 'cruiseMach', kind: 'design-point', basis: 'Mach 0.85 subsonic transit; not published' },
        { field: 'cruiseAltFt', kind: 'design-point', basis: '36,089 ft (ISA tropopause); not published' },
        {
          field: 'maxSpeedKt',
          kind: 'derived',
          basis: 'published sea-level maximum speed 800 kt, which is a calibrated airspeed at sea level',
        },
      ],
    },
    sources: [
      {
        label: '[TP1538] NASA TP-1538, F-16 simulator study (Table I, Fig. 2 three-view, Fig. 9 lift curve, App. A FLCS)',
        url: 'https://ntrs.nasa.gov/api/citations/19800005879/downloads/19800005879.pdf',
      },
      {
        label: '[WPF16] Wikipedia, General Dynamics F-16 Fighting Falcon, specifications (Block 50)',
        url: 'https://en.wikipedia.org/wiki/General_Dynamics_F-16_Fighting_Falcon',
      },
      {
        label: '[AFFS16] US Air Force fact sheet, F-16 Fighting Falcon (internal fuel)',
        url: 'https://www.af.mil/About-Us/Fact-Sheets/Display/Article/104505/f-16-fighting-falcon/',
      },
      {
        label: '[WPF110] Wikipedia, General Electric F110 (F110-GE-129 dry and afterburning thrust)',
        url: 'https://en.wikipedia.org/wiki/General_Electric_F110',
      },
      {
        label: '[AWF16] Aerospaceweb.org F-16 data (gear track and wheelbase, climb rate, field lengths)',
        url: 'https://aerospaceweb.org/aircraft/fighter/f16/',
      },
      {
        label: '[C1SV] Code One, J. B. Dryden, "Semper Viper!" (324 deg/s roll-rate command)',
        url: 'https://www.codeonemagazine.com/f16_article.html?item_id=174',
      },
      {
        label: '[MATV] NASA, F-16 Multi-Axis Thrust Vectoring flight test (production 25 deg AoA limit)',
        url: 'https://ntrs.nasa.gov/api/citations/19950007831/downloads/19950007831.pdf',
      },
      {
        label: '[DASH1F16] F-16 flight manual as quoted on a simulator forum (approach AoA, ALT FLAPS): C, unverified',
        url: 'https://forum.falcon-bms.com/post/101235',
      },
      {
        label:
          '[CC0M] ESTIMATE: gear stations, heights, eye and nozzle measured from the CC0 visual model by mgg8 (not a published drawing)',
        url: 'https://sketchfab.com/3d-models/428df58bfd654a3190f6f620d2f7913f',
      },
      {
        label: '[DERIVED] 1-g minimum speeds: V = sqrt(2 m g / (rho0 S CL)) with CL 1.56 at the 25 deg limit (TP-1538 Fig. 9)',
        url: 'https://ntrs.nasa.gov/api/citations/19800005879/downloads/19800005879.pdf#fig9',
      },
    ],
  },
  flaps: FLAPS,
  // [TP1538] split speedbrakes either side of the nozzle, 60 deg.
  hasSpoilers: true,
  geometry: {
    gear: [
      { id: 'nose', pos: gearContact(STANCE, NOSE_GEAR_STATION_M, 0), steerable: true, braked: false },
      { id: 'mainL', pos: gearContact(STANCE, MAIN_STATION_M, -TRACK_M / 2), steerable: false, braked: true },
      { id: 'mainR', pos: gearContact(STANCE, MAIN_STATION_M, TRACK_M / 2), steerable: false, braked: true },
    ],
    gearRetractable: true,
    // Stations and heights: ESTIMATES [CC0M] except span, length, height and tailplane span.
    hull: [
      { id: 'nose', pos: P(0, 0, 1.84) }, // pitot tip
      { id: 'tail', pos: P(14.65, 0, 1.25) }, // nozzle exit, lower lip
      { id: 'wingtipL', pos: P(10.2, -SPAN_M / 2, 1.92) }, // outer edge of the launch rail
      { id: 'wingtipR', pos: P(10.2, SPAN_M / 2, 1.92) },
      { id: 'belly', pos: P(STANCE.cgStationM, 0, 1.0) },
      { id: 'finTip', pos: P(14.43, 0, HEIGHT_M) },
      { id: 'intakeLip', pos: P(4.5, 0, 1.0) }, // lower lip of the ventral intake
      { id: 'ventralFinL', pos: P(10.9, -0.6, 0.55) },
      { id: 'ventralFinR', pos: P(10.9, 0.6, 0.55) },
      { id: 'tailplaneTipL', pos: P(14.0, -TAILPLANE_SPAN_M / 2, 1.65) },
      { id: 'tailplaneTipR', pos: P(14.0, TAILPLANE_SPAN_M / 2, 1.65) },
    ],
    // ESTIMATE [CC0M]: 0.30 m below the highest point of the canopy (3.17 m at 4.2 m).
    eye: P(4.1, 0, 2.87),
    // Nozzle exit centre: the thrust line. ESTIMATE [CC0M].
    engines: [P(14.6, 0, 1.75)],
    intakes: [P(4.45, 0, 1.35)],
  },
  // DESIGN POINT (design.md App. A): empty + half the internal fuel + 100 kg = 10,261 kg.
  defaultMassKg: Math.round(18900 * LB_TO_KG + (7000 * LB_TO_KG) / 2 + 100),
};
