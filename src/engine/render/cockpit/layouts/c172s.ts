/**
 * Cessna 172S Skyhawk SP cockpit, classic analog panel ("six-pack"), modelled by us.
 *
 * References: Cessna Model 172S Information Manual (POH) section 7 "Airplane & Systems
 * Description" (instrument panel figure 7-2: six-pack in front of the pilot, radio stack in the
 * centre, throttle and mixture plungers below it, flap lever with position indicator to their
 * right; fixed tricycle gear), section 6 (station datum: firewall front face = FS 0) and
 * figure 1-1 (dimensions); Textron Aviation Skyhawk interior dimensions (cabin width 39.5 in /
 * 1.00 m, height 48 in / 1.22 m). Pilot eye point from the aircraft data (FS 38 in, 0.25 m left).
 * Panel depth, windshield rake and wing/strut positions are scaled from the POH three-view.
 */
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import type { MeshKit } from '../build/kit';
import {
  board,
  crownSection,
  dialBezel,
  drawingPoint,
  face,
  knob,
  loft,
  makeFacet,
  pedalParts,
  rotateMotion,
  seat,
  slab,
  translateMotion,
} from './common';
import { facetNormal, facetPoint, type CockpitLayout, type P3, type PartSpec } from './types';

const ID = 'c172s';
const DATA = AIRCRAFT_DATA[ID];
const EYE_X = DATA.geometry.eye[1];
const IN = 0.0254;
/** Station of the firewall (FS 0) aft of the spinner tip, as in the aircraft data. */
const FIREWALL_STATION_M = 51 * IN;

const COLORS = {
  panel: 0x2b2d30,
  glare: 0x17181a,
  trim: 0xa9a294,
  wall: 0xb3ac9e,
  roof: 0xc9c3b6,
  floor: 0x3e3a35,
  frame: 0x9a9385,
  seat: 0x6d6658,
  seatFrame: 0x2a2a2a,
  yoke: 0x262626,
  metal: 0x8d9095,
  black: 0x0d0d0d,
  white: 0xeeeeec,
  under: 0xd3d3cf,
  red: 0xb3201a,
};

/** The main instrument panel, 0.70 m ahead of the eye, tilted back 8 degrees. */
const PANEL = makeFacet([0, -0.33, -0.7], 1.04, 0.4, 0, 8);
const vOf = (y: number) => (y + 0.33) / Math.cos(8 * (Math.PI / 180));
const TOP_ROW = vOf(-0.225);
const BOTTOM_ROW = vOf(-0.325);
const COLS = [EYE_X - 0.095, EYE_X, EYE_X + 0.095];
const DIAL = 0.075;
/** Engine controls under the radio stack: throttle, mixture, then the flap lever and its indicator. */
const CONTROLS_V = -0.115;
const THROTTLE_U = 0.03;
const MIXTURE_U = 0.09;
const FLAP_U = 0.2;

/** Magnetic compass on the windshield centre strip. */
const COMPASS = makeFacet([0, 0.236, -0.556], 0.05, 0.025, 0, 0);

function cab(): CockpitLayout['cab'] {
  return {
    band: {
      sill: [
        [-0.56, -0.2, 0.8],
        [-0.57, -0.2, 0.42],
        [-0.57, -0.2, 0.34],
        [-0.545, -0.16, -0.765],
        [-0.53, -0.14, -0.8],
        [-0.4, -0.13, -0.9],
        [-0.2, -0.13, -0.955],
        [0, -0.13, -0.97],
      ],
      head: [
        [-0.56, 0.22, 0.8],
        [-0.57, 0.24, 0.42],
        [-0.57, 0.245, 0.34],
        [-0.538, 0.258, -0.502],
        [-0.52, 0.27, -0.525],
        [-0.38, 0.28, -0.57],
        [-0.19, 0.285, -0.595],
        [0, 0.29, -0.6],
      ],
      segments: ['glass', 'post', 'glass', 'post', 'glass', 'glass', 'glass'],
      centre: 'glass',
    },
    frameDepth: 0.025,
    floorY: -0.98,
    floorInset: 0.96,
    roofY: 0.3,
    roofInset: 0.92,
    colors: { wall: COLORS.wall, frame: COLORS.frame, roof: COLORS.roof, floor: COLORS.floor, aft: COLORS.wall },
  };
}

/** Engine cowling and spinner seen over the glareshield. */
function cowling(kit: MeshKit): void {
  const zWindshield = -0.975;
  const zSpinner = drawingPoint(ID, 0.3, 0, 1.25)[2];
  const sections = [
    crownSection(zWindshield, 0.52, -0.135, -0.62),
    crownSection(-1.35, 0.5, -0.148, -0.66),
    crownSection(-1.75, 0.45, -0.19, -0.68),
    crownSection(zSpinner + 0.05, 0.3, -0.27, -0.6),
  ];
  kit.color(COLORS.white);
  loft(kit, sections);
  const hub = drawingPoint(ID, 0.3, 0, 1.25);
  kit.color(COLORS.white).cylinder([hub[0], hub[1], zSpinner + 0.05], [hub[0], hub[1], drawingPoint(ID, 0, 0, 1.25)[2]], 0.17, 0.02, 16);
  // Cowling front face around the spinner.
  kit.color(COLORS.under).quad(sections[3][0], sections[3][8], [0.3, -0.6, zSpinner + 0.05], [-0.3, -0.6, zSpinner + 0.05]);
}

/** High wing with its lift struts, both sides. */
function wings(kit: MeshKit): void {
  const firewall = FIREWALL_STATION_M;
  const rootLE = firewall + 22 * IN;
  const chord = 64 * IN;
  // Wing tip station and height as in the aircraft data's hull points (wingtipL / wingtipR).
  const tipStation = 2.57;
  const tipHeight = 2.25;
  for (const side of [-1, 1]) {
    const y = (lateral: number) => side * lateral;
    const rootLow = 1.99;
    const breakLateral = 2.55;
    const tipLateral = DATA.published.wingSpanM / 2;
    const p = (station: number, lateral: number, height: number): P3 => drawingPoint(ID, station, y(lateral), height);
    kit.color(COLORS.under);
    slab(kit, p(rootLE, 0.58, rootLow), p(rootLE + chord, 0.58, rootLow), p(rootLE, breakLateral, rootLow + 0.08), p(rootLE + chord, breakLateral, rootLow + 0.08), 0.2, 0.18);
    slab(
      kit,
      p(rootLE, breakLateral, rootLow + 0.08),
      p(rootLE + chord, breakLateral, rootLow + 0.08),
      p(tipStation - 0.5, tipLateral, tipHeight - 0.08),
      p(tipStation + 0.62, tipLateral, tipHeight - 0.08),
      0.18,
      0.11,
    );
    // Lift strut from the lower fuselage to the wing.
    kit.color(COLORS.white).cylinder(p(2.42, 0.6, 0.92), p(2.36, 2.62, rootLow + 0.08), 0.03, 0.03, 8);
  }
}

function structure(kit: MeshKit): void {
  board(kit, PANEL, COLORS.panel, 0.04);
  // Glareshield: from the windshield base back to a lip over the panel.
  kit.color(COLORS.glare);
  kit.quad([-0.53, -0.14, -0.8], [0.53, -0.14, -0.8], [0.51, -0.14, -0.66], [-0.51, -0.14, -0.66]);
  kit.quad([-0.4, -0.13, -0.9], [0.4, -0.13, -0.9], [0.53, -0.14, -0.8], [-0.53, -0.14, -0.8]);
  kit.quad([-0.4, -0.13, -0.9], [0, -0.13, -0.97], [0.4, -0.13, -0.9], [0, -0.13, -0.8]);
  kit.quad([-0.51, -0.14, -0.66], [0.51, -0.14, -0.66], [0.51, -0.155, -0.665], [-0.51, -0.155, -0.665]);
  // Lower trim strip and the centre radio stack (empty faceplates: no radios are simulated).
  kit.onFacet(PANEL, 0, 0, 0, () => {
    kit.color(COLORS.trim).box([-0.52, -0.2, 0], [0.52, -0.185, 0.012]);
    kit.color(0x111214).box([-0.005, -0.06, 0], [0.175, 0.175, 0.006]);
    for (let i = 0; i < 4; i += 1) {
      const top = 0.165 - i * 0.056;
      kit.color(0x1b1c1f).box([0.003, top - 0.048, 0.006], [0.167, top, 0.016]);
      kit.color(0x070809).box([0.04, top - 0.034, 0.016], [0.125, top - 0.014, 0.018]);
      kit.color(COLORS.metal).cylinder([0.148, top - 0.024, 0.016], [0.148, top - 0.024, 0.028], 0.008, 0.007, 10);
      kit.color(COLORS.metal).cylinder([0.02, top - 0.024, 0.016], [0.02, top - 0.024, 0.024], 0.006, 0.005, 10);
    }
    // Glove box on the right, switch row bottom left.
    kit.color(0x34363a).box([0.3, -0.12, 0], [0.5, 0.0, 0.01]);
    kit.color(COLORS.metal).box([0.39, -0.03, 0.01], [0.41, -0.02, 0.016]);
    for (let i = 0; i < 8; i += 1) {
      kit.color(i < 2 ? COLORS.red : 0x3c3d40).box([-0.49 + i * 0.03, -0.165, 0], [-0.475 + i * 0.03, -0.13, 0.014]);
    }
  });
  for (const x of COLS) {
    dialBezel(kit, PANEL, x, TOP_ROW, DIAL, COLORS.black);
    dialBezel(kit, PANEL, x, BOTTOM_ROW, DIAL, COLORS.black);
  }
  dialBezel(kit, PANEL, -0.06, BOTTOM_ROW, 0.07, COLORS.black);
  // Mixture plunger (red): the simulation has no mixture control, so it stays at full rich.
  const mixture = facetPoint(PANEL, MIXTURE_U, CONTROLS_V, 0);
  const n = facetNormal(PANEL);
  kit.color(COLORS.metal).cylinder(mixture, [mixture[0] + n[0] * 0.02, mixture[1] + n[1] * 0.02, mixture[2] + n[2] * 0.02], 0.005, 0.005, 8);
  knob(kit, [mixture[0] + n[0] * 0.028, mixture[1] + n[1] * 0.028, mixture[2] + n[2] * 0.028], 0.013, COLORS.red);
  // Flap lever slot.
  kit.onFacet(PANEL, FLAP_U, CONTROLS_V, 0, () => kit.color(COLORS.black).box([-0.006, -0.045, 0], [0.006, 0.045, 0.004]));
  // Compass housing on the windshield centre strip.
  kit.color(COLORS.black).boxAt([0, 0.236, -0.585], [0.075, 0.05, 0.06]);
  kit.color(COLORS.frame).boxAt([0, 0.27, -0.6], [0.04, 0.04, 0.05]);
  // Seats.
  const seatStyle = { cushion: COLORS.seat, frame: COLORS.seatFrame, width: 0.44, cushionY: -0.72, backZ: 0.22, topY: 0.02 };
  seat(kit, EYE_X, seatStyle);
  seat(kit, -EYE_X, seatStyle);
  // Door armrests.
  kit.color(COLORS.trim).box([-0.56, -0.38, -0.3], [-0.5, -0.33, 0.2]);
  kit.color(COLORS.trim).box([0.5, -0.38, -0.3], [0.56, -0.33, 0.2]);
  cowling(kit);
  wings(kit);
}

function yokePart(id: string, x: number): PartSpec {
  const shaftExit = facetPoint(PANEL, x, -0.075, 0);
  return {
    id,
    role: 'pitchRoll',
    pivot: shaftExit,
    // Pull = aft (+z), up to 8 cm; turning the wheel right = clockwise as the pilot sees it.
    motions: [translateMotion([0, 0, 1], (c) => c.pitch * 0.08), rotateMotion([0, 0, 1], (c) => -c.roll * 45 * (Math.PI / 180))],
    build: (kit) => {
      kit.color(COLORS.metal).cylinder([0, 0, -0.16], [0, 0, 0.2], 0.012, 0.012, 10);
      kit.color(COLORS.yoke);
      kit.boxAt([0, 0.005, 0.205], [0.07, 0.05, 0.035]);
      for (const side of [-1, 1]) {
        kit.cylinder([side * 0.03, 0, 0.205], [side * 0.12, -0.03, 0.21], 0.014, 0.014, 8);
        kit.cylinder([side * 0.12, -0.03, 0.21], [side * 0.15, 0.08, 0.215], 0.017, 0.015, 10);
        kit.cylinder([side * 0.15, 0.08, 0.215], [side * 0.11, 0.1, 0.215], 0.012, 0.012, 8);
      }
    },
  };
}

function parts(): PartSpec[] {
  const n = facetNormal(PANEL);
  const throttleAt = facetPoint(PANEL, THROTTLE_U, CONTROLS_V, 0);
  const flapAt = facetPoint(PANEL, FLAP_U, CONTROLS_V, 0);
  const down: P3 = [-PANEL.up[0], -PANEL.up[1], -PANEL.up[2]];
  const flapDetents = DATA.flaps.length;
  return [
    yokePart('yokeL', EYE_X),
    yokePart('yokeR', -EYE_X),
    ...pedalParts('pilot', EYE_X, -0.62, -0.86, { pedal: COLORS.black, arm: COLORS.metal }),
    ...pedalParts('copilot', -EYE_X, -0.62, -0.86, { pedal: COLORS.black, arm: COLORS.metal }),
    {
      id: 'throttle',
      role: 'throttle',
      pivot: throttleAt,
      // Push-pull plunger: pushed in = full throttle, pulled out 7 cm = idle.
      motions: [translateMotion(n, (c) => (1 - c.throttle) * 0.07)],
      build: (kit) => {
        kit.color(COLORS.metal).cylinder([-n[0] * 0.08, -n[1] * 0.08, -n[2] * 0.08], [n[0] * 0.02, n[1] * 0.02, n[2] * 0.02], 0.005, 0.005, 8);
        kit.color(COLORS.black).cylinder([n[0] * 0.018, n[1] * 0.018, n[2] * 0.018], [n[0] * 0.042, n[1] * 0.042, n[2] * 0.042], 0.019, 0.017, 16);
      },
    },
    {
      id: 'flapLever',
      role: 'flapLever',
      pivot: flapAt,
      // The lever moves down its slot detent by detent: UP at the top, FULL at the bottom.
      motions: [translateMotion(down, (c) => (flapDetents <= 1 ? 0 : (c.flapIndex / (flapDetents - 1)) * 0.07 - 0.035))],
      build: (kit) => {
        kit.color(COLORS.metal).box([-0.003, -0.003, 0], [0.003, 0.003, 0.025]);
        kit.color(0xe9e6dc).box([-0.016, -0.007, 0.02], [0.016, 0.003, 0.034]);
      },
    },
  ];
}

const label = (text: string, u: number, v: number, height = 0.008) => ({ text, facet: PANEL, u, v, height, color: '#e8e6df' });

export const C172S_COCKPIT: CockpitLayout = {
  aircraft: ID,
  description:
    'Cessna 172S cockpit with the classic analog six-pack, modelled by Open Skies from the Cessna 172S Information Manual (panel layout, dimensions).',
  instrumentFit: 'classic six-pack (analog)',
  cab: cab(),
  build: structure,
  surfaces: [
    {
      id: 'sixpack',
      painter: 'analog',
      canvasWidth: 768,
      canvasHeight: 512,
      hz: 25,
      faces: [
        face('asi', ['airspeed'], [0, 0, 256, 256], PANEL, COLS[0], TOP_ROW, DIAL, 'circle'),
        face('ai', ['attitude'], [256, 0, 256, 256], PANEL, COLS[1], TOP_ROW, DIAL, 'circle'),
        face('alt', ['altitude'], [512, 0, 256, 256], PANEL, COLS[2], TOP_ROW, DIAL, 'circle'),
        face('tc', [], [0, 256, 256, 256], PANEL, COLS[0], BOTTOM_ROW, DIAL, 'circle'),
        face('hi', ['heading'], [256, 256, 256, 256], PANEL, COLS[1], BOTTOM_ROW, DIAL, 'circle'),
        face('vsi', ['verticalSpeed'], [512, 256, 256, 256], PANEL, COLS[2], BOTTOM_ROW, DIAL, 'circle'),
      ],
    },
    {
      id: 'aux',
      painter: 'analog',
      canvasWidth: 512,
      canvasHeight: 256,
      hz: 12,
      faces: [
        face('tach', ['engine'], [0, 0, 256, 256], PANEL, -0.06, BOTTOM_ROW, 0.07, 'circle'),
        face('flaps', ['flaps'], [256, 0, 77, 256], PANEL, FLAP_U + 0.03, CONTROLS_V, 0.021),
        face('compass', ['heading'], [334, 0, 178, 89], COMPASS, 0, 0, 0.05),
      ],
    },
  ],
  parts: parts(),
  labels: [label('THROTTLE', THROTTLE_U, CONTROLS_V + 0.03), label('MIXTURE', MIXTURE_U, CONTROLS_V + 0.03), label('FLAPS', FLAP_U, CONTROLS_V - 0.058)],
  restLookPitch: -12 * (Math.PI / 180),
};
