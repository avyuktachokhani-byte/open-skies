/**
 * Airbus A350-900 flight deck, modelled by us.
 *
 * References: Airbus A350 Aircraft Characteristics for Airport Planning (section 4-4-0: pilot eye
 * position, in the aircraft data); Airbus, Thales, Leeham News and FlightGlobal descriptions of
 * the A350 flight deck (six identical 15-inch landscape displays: the outer ones carry the
 * onboard information system, each pilot's inner display the PFD on its outboard half and the
 * ND with the vertical display on its inboard half, the EWD and SD one above the other in the
 * centre; FCU on the glareshield; sidesticks on the lateral consoles; keyboard-and-cursor units
 * on the forward pedestal ahead of the thrust levers, speed brake lever on the left, flap lever
 * with detents 0 / 1 / 2 / 3 / FULL on the right); published flight-deck photographs for the
 * landing gear lever right of the upper centre display and the window arrangement.
 */
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import type { MeshKit } from '../build/kit';
import { AIRBUS_TLA, flapLeverDetents, thrustLeverAngleDeg } from '../instruments/math';
import {
  darkWindow,
  gearLever,
  glareshieldShelf,
  keypad,
  knobOn,
  panelBox,
  pedestal,
  quadrantLever,
  sidestick,
  type PedestalShape,
} from './airliner';
import { DEG, board, displayBezel, face, makeFacet, pedalParts, seat } from './common';
import type { CockpitLayout, LabelSpec, PartSpec } from './types';

const ID = 'a359';
const DATA = AIRCRAFT_DATA[ID];
const EYE_X = DATA.geometry.eye[1];

const COLORS = {
  panel: 0x707d88,
  glare: 0x2b3035,
  wall: 0xa9b2b8,
  frame: 0x8e989f,
  roof: 0xbcc3c8,
  floor: 0x3b3f44,
  pedestal: 0x6c7984,
  console: 0x7d8993,
  bezel: 0x23272b,
  seat: 0x434a52,
  seatFrame: 0x262a2e,
  lever: 0xa3a9ae,
  grip: 0x1c1d1f,
  white: 0xe9e9e5,
  red: 0xa8231c,
};

/** Main instrument panel, 0.9 m ahead of the eye, tilted back 12 degrees; the displays' tops just clear the glareshield. */
const MAIN = makeFacet([0, -0.6, -0.9], 2.04, 0.62, 0, 12);
/** 15-inch 4:3 display: 0.305 x 0.229 m picture. */
const DU_W = 0.305;
const DU_H = 0.229;
const DU_BORDER = 0.014;
const UPPER_V = 0.127;
const LOWER_V = UPPER_V - DU_H - 2 * DU_BORDER - 0.008;
const INNER_U = -0.4;
const OUTER_U = INNER_U - DU_W - 2 * DU_BORDER - 0.02;
/** The PFD is the outboard half of the inner display, the ND the inboard half. */
const PFD_U = INNER_U - DU_W / 4;
const ND_U = INNER_U + DU_W / 4;
/** Gear lever in the column between the EWD and the first officer's inner display. */
const GEAR_U = 0.2;
const GLARE = makeFacet([0, -0.255, -0.82], 1.9, 0.09, 0, 0);
const GLARE_LIP: readonly [number, number] = [-0.21, -0.82];
const DECK_Y = -0.87;
const FLOOR_Y = -1.28;
const PEDESTAL: PedestalShape = { halfWidth: 0.27, frontTop: [DECK_Y, -0.92], knee: [DECK_Y, -0.6], aftZ: 0.4, floorY: FLOOR_Y };
const KCCU = makeFacet([0, DECK_Y + 0.04, -0.76], 0.54, 0.24, 0, 70);
const WINDSHIELD_SILL = [
  [-1.0, -0.28, -0.9],
  [-0.52, -0.31, -1.07],
  [-0.03, -0.33, -1.14],
] as const;

function cab(): CockpitLayout['cab'] {
  return {
    band: {
      sill: [[-1.08, -0.25, 0.5], [-1.1, -0.25, 0.1], [-1.1, -0.25, -0.02], [-1.06, -0.26, -0.8], ...WINDSHIELD_SILL],
      head: [
        [-0.96, 0.26, 0.5],
        [-0.97, 0.3, 0.1],
        [-0.97, 0.3, -0.02],
        [-0.92, 0.31, -0.55],
        [-0.86, 0.31, -0.63],
        [-0.46, 0.34, -0.76],
        [-0.03, 0.36, -0.82],
      ],
      segments: ['glass', 'post', 'glass', 'post', 'glass', 'glass'],
      centre: 'post',
    },
    frameDepth: 0.05,
    floorY: FLOOR_Y,
    floorInset: 0.95,
    roofY: 0.44,
    roofInset: 0.9,
    colors: { wall: COLORS.wall, frame: COLORS.frame, roof: COLORS.roof, floor: COLORS.floor, aft: COLORS.wall },
  };
}

function structure(kit: MeshKit): void {
  board(kit, MAIN, COLORS.panel, 0.05);
  kit.color(COLORS.glare);
  glareshieldShelf(kit, WINDSHIELD_SILL, GLARE_LIP[0], GLARE_LIP[1]);
  board(kit, GLARE, COLORS.glare, 0.02);
  kit.quad([-0.98, -0.3, -0.82], [0.98, -0.3, -0.82], [0.98, -0.3, -0.98], [-0.98, -0.3, -0.98]);
  // FCU in the middle, EFIS control panels either side.
  panelBox(kit, GLARE, 0, 0, 0.7, 0.075, 0.03, COLORS.panel);
  for (const u of [-0.24, -0.08, 0.08, 0.24]) {
    darkWindow(kit, GLARE, u, 0.018, 0.075, 0.022, 0.03);
    knobOn(kit, GLARE, u, -0.016, 0.012, 0.03, 0x1f2124);
  }
  for (const side of [-1, 1]) {
    panelBox(kit, GLARE, side * 0.6, 0, 0.32, 0.075, 0.03, COLORS.panel);
    for (const du of [-0.1, 0, 0.1]) {
      knobOn(kit, GLARE, side * 0.6 + du, -0.004, 0.013, 0.03, 0x1f2124);
    }
  }
  // Six displays: outer (OIS), inner (PFD | ND), centre upper (EWD) and lower (SD).
  for (const u of [OUTER_U, INNER_U, -INNER_U, -OUTER_U, 0]) {
    displayBezel(kit, MAIN, u, UPPER_V, DU_W, DU_H, DU_BORDER, COLORS.bezel);
  }
  displayBezel(kit, MAIN, 0, LOWER_V, DU_W, DU_H, DU_BORDER, COLORS.bezel);
  // Gear lever right of the EWD, with its slot.
  kit.onFacet(MAIN, GEAR_U, UPPER_V - 0.02, 0, () => kit.color(0x14171a).box([-0.012, -0.06, 0], [0.012, 0.06, 0.004]));
  // Pedestal: KCCUs on the forward part, lever slots.
  pedestal(kit, PEDESTAL, COLORS.pedestal);
  for (const side of [-1, 1]) {
    kit.onFacet(KCCU, side * 0.13, 0, 0, () => kit.color(0x5c6872).box([-0.115, -0.12, -0.08], [0.115, 0.12, 0]));
    keypad(kit, KCCU, side * 0.13, 0.02, 9, 4, 0.022, 0x2f3439);
    knobOn(kit, KCCU, side * 0.13, -0.075, 0.02, 0, 0x2a2e33);
  }
  kit.color(0x1c1f22).box([-0.13, DECK_Y - 0.005, -0.44], [0.13, DECK_Y + 0.004, -0.12]);
  kit.color(0x1c1f22).box([-0.22, DECK_Y - 0.005, -0.2], [-0.19, DECK_Y + 0.004, 0.08]);
  kit.color(0x1c1f22).box([0.19, DECK_Y - 0.005, -0.2], [0.22, DECK_Y + 0.004, 0.08]);
  // Lateral consoles carrying the sidesticks, with their armrests.
  for (const side of [-1, 1]) {
    kit.color(COLORS.console).box(side < 0 ? [-1.06, FLOOR_Y, -0.8] : [0.84, FLOOR_Y, -0.8], side < 0 ? [-0.84, -0.55, 0.35] : [1.06, -0.55, 0.35]);
  }
  const seatStyle = { cushion: COLORS.seat, frame: COLORS.seatFrame, width: 0.52, cushionY: -0.85, backZ: 0.3, topY: 0.12 };
  seat(kit, EYE_X, seatStyle);
  seat(kit, -EYE_X, seatStyle);
}

function parts(): PartSpec[] {
  const { detentOf, labels } = flapLeverDetents(DATA.flaps);
  const flapSlots = labels.length;
  const thrust = (c: { throttle: number }) => (22 - thrustLeverAngleDeg(c.throttle, AIRBUS_TLA.toga)) * DEG;
  const lever = { length: 0.18, knob: 'grip' as const, shaftColor: COLORS.lever, knobColor: COLORS.grip, width: 0.05 };
  const pedalColors = { pedal: 0x2a2d30, arm: 0x7c838a };
  const stickColors = { boot: 0x1a1a1a, grip: COLORS.grip, button: COLORS.red };
  return [
    sidestick('sidestickCapt', [-0.95, -0.55, -0.4], stickColors),
    sidestick('sidestickFo', [0.95, -0.55, -0.4], stickColors),
    ...pedalParts('capt', EYE_X, -0.95, -1.12, pedalColors),
    ...pedalParts('fo', -EYE_X, -0.95, -1.12, pedalColors),
    quadrantLever('thrust1', 'throttle', [-0.07, DECK_Y, -0.28], thrust, lever),
    quadrantLever('thrust2', 'throttle', [0.07, DECK_Y, -0.28], thrust, lever),
    quadrantLever(
      'flapLever',
      'flapLever',
      [0.205, DECK_Y, -0.06],
      // 0 fully forward, FULL fully aft; CONF 1+F shares the lever position of 1.
      (c) => (-22 + ((detentOf[Math.round(c.flapIndex)] ?? 0) / Math.max(flapSlots - 1, 1)) * 44) * DEG,
      { length: 0.11, knob: 'flap', shaftColor: COLORS.lever, knobColor: COLORS.white },
    ),
    quadrantLever('speedbrake', 'speedbrake', [-0.205, DECK_Y, -0.06], (c) => (-18 + c.speedbrake * 40) * DEG, {
      length: 0.1,
      knob: 'tee',
      shaftColor: COLORS.lever,
      knobColor: COLORS.white,
    }),
    gearLever(MAIN, GEAR_U, UPPER_V - 0.02, 0.045, { arm: COLORS.lever, knob: COLORS.white }),
  ];
}

function labels(): LabelSpec[] {
  const white = '#f2f2ee';
  const out: LabelSpec[] = [
    { text: 'L/G', facet: MAIN, u: GEAR_U, v: UPPER_V + 0.075, height: 0.008, color: white },
    { text: 'UP', facet: MAIN, u: GEAR_U + 0.035, v: UPPER_V + 0.025, height: 0.007, color: white },
    { text: 'DOWN', facet: MAIN, u: GEAR_U + 0.04, v: UPPER_V - 0.065, height: 0.007, color: white },
    { text: 'SPD', facet: GLARE, u: -0.24, v: 0.034, height: 0.006, color: white },
    { text: 'HDG', facet: GLARE, u: -0.08, v: 0.034, height: 0.006, color: white },
    { text: 'ALT', facet: GLARE, u: 0.08, v: 0.034, height: 0.006, color: white },
    { text: 'V/S', facet: GLARE, u: 0.24, v: 0.034, height: 0.006, color: white },
  ];
  const deck = makeFacet([0, DECK_Y + 0.006, 0], 0.6, 1.0, 0, 90);
  const { labels: detents } = flapLeverDetents(DATA.flaps);
  detents.forEach((label, i) => {
    const angle = (-22 + (i / Math.max(detents.length - 1, 1)) * 44) * DEG;
    const z = -0.06 + Math.sin(angle) * 0.11;
    out.push({ text: label, facet: deck, u: 0.26, v: -z, height: 0.008, color: white });
  });
  out.push({ text: 'FLAPS', facet: deck, u: 0.23, v: -0.17, height: 0.007, color: white });
  out.push({ text: 'SPEED BRAKE', facet: deck, u: -0.22, v: -0.17, height: 0.007, color: white });
  return out;
}

const PFD_ROLES = ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading', 'flaps', 'gear'] as const;

export const A359_COCKPIT: CockpitLayout = {
  aircraft: ID,
  description:
    'Airbus A350-900 flight deck (six 15-inch displays, FCU, sidesticks, thrust, flap, speed brake and gear levers), modelled by Open Skies from Airbus airport-planning data, published flight-deck descriptions and photographs.',
  instrumentFit: 'Airbus A350 displays: PFD, ND with VD, EWD and SD (OIS not simulated)',
  cab: cab(),
  build: structure,
  surfaces: [
    {
      id: 'inner',
      painter: 'airbus',
      canvasWidth: 800,
      canvasHeight: 600,
      hz: 25,
      faces: [
        face('pfd350', PFD_ROLES, [0, 0, 400, 600], MAIN, PFD_U, UPPER_V, DU_W / 2),
        face('nd350', ['heading'], [400, 0, 400, 600], MAIN, ND_U, UPPER_V, DU_W / 2),
        // First officer: ND inboard, PFD outboard.
        face('nd350', ['heading'], [400, 0, 400, 600], MAIN, -ND_U, UPPER_V, DU_W / 2),
        face('pfd350', PFD_ROLES, [0, 0, 400, 600], MAIN, -PFD_U, UPPER_V, DU_W / 2),
      ],
    },
    {
      id: 'centre',
      painter: 'airbus',
      canvasWidth: 1600,
      canvasHeight: 600,
      hz: 12,
      faces: [
        face('ewd350', ['engine', 'flaps'], [0, 0, 800, 600], MAIN, 0, UPPER_V, DU_W),
        face('sd350', ['gear'], [800, 0, 800, 600], MAIN, 0, LOWER_V, DU_W),
      ],
    },
  ],
  parts: parts(),
  labels: labels(),
  restLookPitch: -16 * DEG,
};
