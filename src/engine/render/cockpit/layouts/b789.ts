/**
 * Boeing 787-9 flight deck, modelled by us.
 *
 * References: Boeing 787 Airplane Characteristics for Airport Planning (section 4.4.1: pilot eye
 * position, in the aircraft data); Boeing's 2005 flight-deck announcement and FlightGlobal's
 * flight-deck description (five 12 x 9-inch displays across the panel, formats as on the 777:
 * PFD outboard and ND inboard in front of each pilot, EICAS in the centre; mode control panel on
 * the glareshield between the two EFIS control panels); published flight-deck photographs for
 * the landing gear lever between the captain's inboard display and the EICAS, the floor-mounted
 * control columns with open-topped wheels, the four large windows and the pedestal (thrust
 * levers, speed brake lever on the left, flap lever with gates UP / 1 / 5 / 15 / 20 / 25 / 30 on
 * the right).
 */
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import type { MeshKit } from '../build/kit';
import {
  columnAndWheel,
  darkWindow,
  gearLever,
  glareshieldShelf,
  keypad,
  knobOn,
  panelBox,
  pedestal,
  quadrantLever,
  type PedestalShape,
} from './airliner';
import { DEG, board, detentAngle, displayBezel, face, makeFacet, pedalParts, seat } from './common';
import type { CockpitLayout, LabelSpec, PartSpec } from './types';

const ID = 'b789';
const DATA = AIRCRAFT_DATA[ID];
const EYE_X = DATA.geometry.eye[1];

const COLORS = {
  panel: 0x3d4044,
  glare: 0x2a2c2f,
  wall: 0xc0c3c5,
  frame: 0xa3a7aa,
  roof: 0xd2d4d5,
  floor: 0x38393c,
  pedestal: 0x43464a,
  bezel: 0x1d1e20,
  seat: 0x5d6064,
  seatFrame: 0x2a2b2d,
  lever: 0xa9adb1,
  white: 0xeeeeea,
  column: 0x2b2c2e,
  wheel: 0x1a1a1b,
  red: 0xb02a1e,
};

/** Main instrument panel, 0.92 m ahead of the eye, tilted back 8 degrees. */
const MAIN = makeFacet([0, -0.52, -0.92], 2.0, 0.42, 0, 8);
/** 12 x 9-inch display. */
const DU_W = 0.305;
const DU_H = 0.229;
const DU_BORDER = 0.016;
const DU_V = 0.055;
const EICAS_U = 0;
const ND_U = -0.435;
const PFD_U = -0.77;
const GEAR_U = -0.225;
const GLARE = makeFacet([0, -0.262, -0.84], 1.84, 0.09, 0, 0);
const GLARE_LIP: readonly [number, number] = [-0.215, -0.84];
const DECK_Y = -0.72;
const PEDESTAL: PedestalShape = { halfWidth: 0.27, frontTop: [DECK_Y, -0.92], knee: [DECK_Y, -0.6], aftZ: 0.4, floorY: -1.2 };
const CDU = makeFacet([0, DECK_Y + 0.09, -0.72], 0.54, 0.22, 0, 50);
const WINDSHIELD_SILL = [
  [-1.06, -0.27, -0.96],
  [-0.52, -0.3, -1.08],
  [-0.03, -0.32, -1.13],
] as const;

function cab(): CockpitLayout['cab'] {
  return {
    band: {
      sill: [[-1.1, -0.24, 0.4], [-1.12, -0.25, -0.3], [-1.1, -0.26, -0.86], ...WINDSHIELD_SILL],
      head: [
        [-0.95, 0.24, 0.4],
        [-0.95, 0.3, -0.2],
        [-0.94, 0.32, -0.6],
        [-0.9, 0.32, -0.67],
        [-0.45, 0.35, -0.76],
        [-0.03, 0.37, -0.82],
      ],
      segments: ['glass', 'glass', 'post', 'glass', 'glass'],
      centre: 'post',
    },
    frameDepth: 0.05,
    floorY: -1.2,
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
  kit.quad([-0.95, -0.307, -0.84], [0.95, -0.307, -0.84], [0.95, -0.307, -0.97], [-0.95, -0.307, -0.97]);
  // Mode control panel in the middle, EFIS control panels either side.
  panelBox(kit, GLARE, 0, 0, 0.86, 0.078, 0.03, 0x4a4d52);
  for (const u of [-0.33, -0.17, 0.02, 0.2, 0.34]) {
    darkWindow(kit, GLARE, u, 0.017, 0.055, 0.02, 0.03);
    knobOn(kit, GLARE, u, -0.018, 0.011, 0.03, 0x1c1d1f);
  }
  for (const side of [-1, 1]) {
    panelBox(kit, GLARE, side * 0.63, 0, 0.26, 0.078, 0.03, 0x4a4d52);
    knobOn(kit, GLARE, side * 0.57, -0.004, 0.014, 0.03, 0x1c1d1f);
    knobOn(kit, GLARE, side * 0.69, -0.004, 0.014, 0.03, 0x1c1d1f);
  }
  // Five displays.
  for (const u of [-PFD_U, -ND_U, EICAS_U, ND_U, PFD_U]) {
    displayBezel(kit, MAIN, u, DU_V, DU_W, DU_H, DU_BORDER, COLORS.bezel);
  }
  // Gear lever column between the captain's ND and the EICAS, with its slot.
  panelBox(kit, MAIN, GEAR_U, DU_V - 0.03, 0.085, 0.24, 0.008, 0x34373b);
  kit.onFacet(MAIN, GEAR_U, DU_V - 0.06, 0, () => kit.color(0x101113).box([-0.01, -0.05, 0.008], [0.01, 0.05, 0.012]));
  // Pedestal with the CDU keyboards, lever slots.
  pedestal(kit, PEDESTAL, COLORS.pedestal);
  for (const side of [-1, 1]) {
    kit.onFacet(CDU, side * 0.13, 0, 0, () => kit.color(0x2f3236).box([-0.11, -0.1, -0.1], [0.11, 0.1, 0]));
    keypad(kit, CDU, side * 0.13, -0.005, 7, 5, 0.026, 0x55595e);
  }
  kit.color(0x16171a).box([-0.13, DECK_Y - 0.005, -0.44], [0.13, DECK_Y + 0.004, -0.12]);
  kit.color(0x16171a).box([-0.22, DECK_Y - 0.005, -0.2], [-0.19, DECK_Y + 0.004, 0.08]);
  kit.color(0x16171a).box([0.19, DECK_Y - 0.005, -0.2], [0.22, DECK_Y + 0.004, 0.08]);
  // Side walls' lower consoles (tiller, oxygen masks) and the seats.
  for (const side of [-1, 1]) {
    kit.color(COLORS.wall).box(side < 0 ? [-1.05, -1.2, -0.75] : [0.88, -1.2, -0.75], side < 0 ? [-0.88, -0.55, 0.35] : [1.05, -0.55, 0.35]);
  }
  const seatStyle = { cushion: COLORS.seat, frame: COLORS.seatFrame, width: 0.52, cushionY: -0.8, backZ: 0.3, topY: 0.12 };
  seat(kit, EYE_X, seatStyle);
  seat(kit, -EYE_X, seatStyle);
}

function parts(): PartSpec[] {
  const flapDetents = DATA.flaps.length;
  const columnColors = { column: COLORS.column, wheel: COLORS.wheel, grip: 0x2c2c2e };
  const pedalColors = { pedal: 0x2a2c2f, arm: 0x80858a };
  // Forward thrust levers: idle 24 degrees aft of upright, full forward 24 degrees ahead of it.
  const thrust = (c: { throttle: number }) => (0.5 - c.throttle) * 48 * DEG;
  const lever = { length: 0.19, knob: 'grip' as const, shaftColor: COLORS.lever, knobColor: COLORS.white, width: 0.055 };
  return [
    ...columnAndWheel('capt', { pivot: [EYE_X, -1.2, -0.76], length: 0.74, leanDeg: 9, colors: columnColors }),
    ...columnAndWheel('fo', { pivot: [-EYE_X, -1.2, -0.76], length: 0.74, leanDeg: 9, colors: columnColors }),
    ...pedalParts('capt', EYE_X, -0.85, -1.1, pedalColors),
    ...pedalParts('fo', -EYE_X, -0.85, -1.1, pedalColors),
    quadrantLever('thrustL', 'throttle', [-0.07, DECK_Y, -0.3], thrust, lever),
    quadrantLever('thrustR', 'throttle', [0.07, DECK_Y, -0.3], thrust, lever),
    quadrantLever(
      'flapLever',
      'flapLever',
      [0.205, DECK_Y, -0.06],
      // UP fully forward, 30 fully aft.
      (c) => detentAngle(c.flapIndex, flapDetents, 48) - 22 * DEG,
      { length: 0.12, knob: 'flap', shaftColor: COLORS.lever, knobColor: COLORS.white },
    ),
    quadrantLever('speedbrake', 'speedbrake', [-0.205, DECK_Y, -0.06], (c) => (-20 + c.speedbrake * 44) * DEG, {
      length: 0.11,
      knob: 'tee',
      shaftColor: COLORS.lever,
      knobColor: COLORS.white,
    }),
    gearLever(MAIN, GEAR_U, DU_V - 0.06, 0.04, { arm: COLORS.lever, knob: COLORS.white }),
  ];
}

function labels(): LabelSpec[] {
  const white = '#f0f0ec';
  const out: LabelSpec[] = [
    { text: 'GEAR', facet: MAIN, u: GEAR_U, v: DU_V + 0.065, height: 0.008, color: white },
    { text: 'UP', facet: MAIN, u: GEAR_U + 0.03, v: DU_V - 0.02, height: 0.006, color: white },
    { text: 'DN', facet: MAIN, u: GEAR_U + 0.03, v: DU_V - 0.1, height: 0.006, color: white },
  ];
  const deck = makeFacet([0, DECK_Y + 0.006, 0], 0.6, 1.0, 0, 90);
  const flaps = DATA.flaps;
  flaps.forEach((flap, i) => {
    const angle = detentAngle(i, flaps.length, 48) - 22 * DEG;
    const z = -0.06 + Math.sin(angle) * 0.12;
    out.push({ text: flap.label, facet: deck, u: 0.255, v: -z, height: 0.008, color: white });
  });
  out.push({ text: 'FLAPS', facet: deck, u: 0.23, v: -0.17, height: 0.007, color: white });
  out.push({ text: 'SPEED BRAKE', facet: deck, u: -0.22, v: -0.17, height: 0.007, color: white });
  return out;
}

export const B789_COCKPIT: CockpitLayout = {
  aircraft: ID,
  description:
    'Boeing 787-9 flight deck (five large displays, MCP, control columns, thrust, flap, speed brake and gear levers), modelled by Open Skies from Boeing airport-planning data, Boeing and FlightGlobal flight-deck descriptions and published photographs.',
  instrumentFit: 'Boeing 787 displays: PFD, ND and EICAS',
  cab: cab(),
  build: structure,
  surfaces: [
    {
      id: 'pfd',
      painter: 'boeing',
      canvasWidth: 800,
      canvasHeight: 600,
      hz: 25,
      faces: [
        face('pfd', ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], [0, 0, 800, 600], MAIN, PFD_U, DU_V, DU_W),
        face('pfd', ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], [0, 0, 800, 600], MAIN, -PFD_U, DU_V, DU_W),
      ],
    },
    {
      id: 'nd',
      painter: 'boeing',
      canvasWidth: 800,
      canvasHeight: 600,
      hz: 12,
      faces: [
        face('nd', ['heading'], [0, 0, 800, 600], MAIN, ND_U, DU_V, DU_W),
        face('nd', ['heading'], [0, 0, 800, 600], MAIN, -ND_U, DU_V, DU_W),
      ],
    },
    {
      id: 'eicas',
      painter: 'boeing',
      canvasWidth: 800,
      canvasHeight: 600,
      hz: 12,
      faces: [face('eicas', ['engine', 'flaps', 'gear'], [0, 0, 800, 600], MAIN, EICAS_U, DU_V, DU_W)],
    },
  ],
  parts: parts(),
  labels: labels(),
  restLookPitch: -15 * DEG,
};
