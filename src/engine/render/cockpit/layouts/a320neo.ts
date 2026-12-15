/**
 * Airbus A320neo flight deck, modelled by us.
 *
 * References: Airbus A320 Aircraft Characteristics for Airport Planning (section 4-4-0: pilot eye
 * position, in the aircraft data); A320 FCOM DSC-31-40 "EFIS" and DSC-31-45 "ECAM" (six
 * 7.25-inch display units: PFD outboard and ND inboard in front of each pilot, the E/WD over the
 * SD on the centre panel, the standby instrument left of the E/WD); FlyByWire A32NX flight deck
 * documentation (centre instrument panel: LDG GEAR indicator over the gear lever right of the
 * ECAM displays; glareshield FCU between the two EFIS control panels; pedestal with MCDUs ahead
 * of the thrust levers, speed brake lever on the left and flap lever with detents
 * 0 / 1 / 2 / 3 / FULL on the right; sidesticks on the lateral consoles). Window and post
 * positions are scaled from the flight-deck window arrangement (two windshield panes either
 * side of a centre post, sliding window, fixed aft window).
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

const ID = 'a320neo';
const DATA = AIRCRAFT_DATA[ID];
const EYE_X = DATA.geometry.eye[1];

const COLORS = {
  panel: 0x55606a,
  glare: 0x2a2f34,
  wall: 0x9ca3a8,
  frame: 0x858c92,
  roof: 0xb6bbbf,
  floor: 0x34373b,
  pedestal: 0x4d5760,
  console: 0x59646d,
  bezel: 0x22262a,
  seat: 0x3d4248,
  seatFrame: 0x24272a,
  lever: 0x9aa0a6,
  grip: 0x1c1d1f,
  white: 0xe8e8e4,
  red: 0xa8231c,
};

/** Main instrument panel across the flight deck, 0.88 m ahead of the eye, tilted back 10 degrees. */
const MAIN = makeFacet([0, -0.56, -0.9], 1.84, 0.52, 0, 10);
/** 7.25-inch display unit: 0.184 m bezel, 0.158 m square picture. */
const DU = 0.158;
const DU_BORDER = 0.013;
const UPPER_V = 0.13;
const LOWER_V = UPPER_V - DU - 2 * DU_BORDER - 0.012;
const PFD_U = EYE_X - 0.16;
const ND_U = PFD_U + DU + 2 * DU_BORDER + 0.03;
const ISIS_U = -0.235;
const GEAR_U = 0.235;
/** Glareshield front face carrying the FCU and the EFIS control panels. */
const GLARE = makeFacet([0, -0.265, -0.82], 1.7, 0.09, 0, 0);
const GLARE_LIP: readonly [number, number] = [-0.22, -0.82];

/** Pedestal top, metres below the eye. */
const DECK_Y = -0.78;
const PEDESTAL: PedestalShape = { halfWidth: 0.25, frontTop: [DECK_Y, -0.9], knee: [DECK_Y, -0.6], aftZ: 0.35, floorY: -1.18 };
/** The MCDUs stand on the forward pedestal, tilted back towards the pilots. */
const MCDU = makeFacet([0, DECK_Y + 0.045, -0.76], 0.5, 0.19, 0, 55);

function cab(): CockpitLayout['cab'] {
  return {
    band: {
      sill: [
        [-1.02, -0.26, 0.55],
        [-1.04, -0.26, 0.1],
        [-1.04, -0.26, -0.03],
        [-1.0, -0.27, -0.8],
        [-0.96, -0.28, -0.9],
        [-0.5, -0.3, -1.06],
        [-0.03, -0.32, -1.13],
      ],
      head: [
        [-0.9, 0.28, 0.55],
        [-0.92, 0.3, 0.1],
        [-0.92, 0.3, -0.03],
        [-0.88, 0.31, -0.56],
        [-0.84, 0.31, -0.64],
        [-0.45, 0.34, -0.76],
        [-0.03, 0.36, -0.82],
      ],
      segments: ['glass', 'post', 'glass', 'post', 'glass', 'glass'],
      centre: 'post',
    },
    frameDepth: 0.045,
    floorY: -1.18,
    floorInset: 0.95,
    roofY: 0.42,
    roofInset: 0.9,
    colors: { wall: COLORS.wall, frame: COLORS.frame, roof: COLORS.roof, floor: COLORS.floor, aft: COLORS.wall },
  };
}

function structure(kit: MeshKit): void {
  board(kit, MAIN, COLORS.panel, 0.05);
  // Glareshield top from the windshield sill back to the lip, and its front face.
  kit.color(COLORS.glare);
  glareshieldShelf(kit, [[-0.96, -0.28, -0.9], [-0.5, -0.3, -1.06], [-0.03, -0.32, -1.13]], GLARE_LIP[0], GLARE_LIP[1]);
  board(kit, GLARE, COLORS.glare, 0.02);
  // Underside of the glareshield between its face and the top of the main panel.
  kit.quad([-0.9, -0.31, -0.82], [0.9, -0.31, -0.82], [0.9, -0.31, -0.96], [-0.9, -0.31, -0.96]);
  // FCU in the middle, EFIS control panels either side.
  panelBox(kit, GLARE, 0, 0, 0.62, 0.075, 0.03, COLORS.panel);
  for (const u of [-0.21, -0.07, 0.07, 0.21]) {
    darkWindow(kit, GLARE, u, 0.018, 0.07, 0.022, 0.03);
    knobOn(kit, GLARE, u, -0.016, 0.012, 0.03, 0x1f2124);
  }
  for (const side of [-1, 1]) {
    panelBox(kit, GLARE, side * 0.5, 0, 0.2, 0.075, 0.03, COLORS.panel);
    knobOn(kit, GLARE, side * 0.45, -0.005, 0.014, 0.03, 0x1f2124);
    knobOn(kit, GLARE, side * 0.55, -0.005, 0.014, 0.03, 0x1f2124);
  }
  // Display units.
  for (const side of [-1, 1]) {
    displayBezel(kit, MAIN, side * PFD_U, UPPER_V, DU, DU, DU_BORDER, COLORS.bezel);
    displayBezel(kit, MAIN, side * ND_U, UPPER_V, DU, DU, DU_BORDER, COLORS.bezel);
  }
  displayBezel(kit, MAIN, 0, UPPER_V, DU, DU, DU_BORDER, COLORS.bezel);
  displayBezel(kit, MAIN, 0, LOWER_V, DU, DU, DU_BORDER, COLORS.bezel);
  displayBezel(kit, MAIN, ISIS_U, UPPER_V, 0.08, 0.08, 0.01, COLORS.bezel);
  displayBezel(kit, MAIN, GEAR_U, UPPER_V + 0.02, 0.08, 0.04, 0.008, COLORS.bezel);
  // Gear lever slot and the autobrake panel under it.
  kit.onFacet(MAIN, GEAR_U, LOWER_V + 0.02, 0, () => kit.color(0x111316).box([-0.012, -0.05, 0], [0.012, 0.05, 0.004]));
  panelBox(kit, MAIN, GEAR_U, LOWER_V - 0.075, 0.1, 0.03, 0.006, 0x3f4851);
  // Pedestal: MCDUs on the forward slope, lever quadrant behind.
  pedestal(kit, PEDESTAL, COLORS.pedestal);
  for (const side of [-1, 1]) {
    // MCDU: housing standing on the pedestal, dark screen (the FMS is not simulated), keyboard.
    kit.onFacet(MCDU, side * 0.12, 0, 0, () => kit.color(0x2d3237).box([-0.1, -0.095, -0.1], [0.1, 0.095, 0]));
    darkWindow(kit, MCDU, side * 0.12, 0.045, 0.13, 0.075, 0);
    keypad(kit, MCDU, side * 0.12, -0.045, 6, 4, 0.02, 0x3f444a);
  }
  // Lever slots in the pedestal top.
  kit.color(0x1c1f22).box([-0.12, DECK_Y - 0.005, -0.42], [0.12, DECK_Y + 0.004, -0.12]);
  kit.color(0x1c1f22).box([-0.2, DECK_Y - 0.005, -0.17], [-0.17, DECK_Y + 0.004, 0.07]);
  kit.color(0x1c1f22).box([0.17, DECK_Y - 0.005, -0.17], [0.2, DECK_Y + 0.004, 0.07]);
  // Lateral consoles carrying the sidesticks.
  for (const side of [-1, 1]) {
    kit.color(COLORS.console).box(side < 0 ? [-1.0, -1.18, -0.75] : [0.8, -1.18, -0.75], side < 0 ? [-0.8, -0.5, 0.35] : [1.0, -0.5, 0.35]);
  }
  // Seats.
  const seatStyle = { cushion: COLORS.seat, frame: COLORS.seatFrame, width: 0.5, cushionY: -0.8, backZ: 0.28, topY: 0.12 };
  seat(kit, EYE_X, seatStyle);
  seat(kit, -EYE_X, seatStyle);
}

function parts(): PartSpec[] {
  const { detentOf, labels } = flapLeverDetents(DATA.flaps);
  const flapSlots = labels.length;
  // Thrust levers: IDLE 22 degrees aft of upright, TOGA 45 degrees of travel forward.
  const thrust = (c: { throttle: number }) => (22 - thrustLeverAngleDeg(c.throttle, AIRBUS_TLA.toga)) * DEG;
  const lever = { length: 0.18, knob: 'grip' as const, shaftColor: COLORS.lever, knobColor: COLORS.grip, width: 0.045 };
  const pedalColors = { pedal: 0x2a2d30, arm: 0x7c838a };
  return [
    sidestick('sidestickCapt', [-0.9, -0.5, -0.36], { boot: 0x1a1a1a, grip: COLORS.grip, button: COLORS.red }),
    sidestick('sidestickFo', [0.9, -0.5, -0.36], { boot: 0x1a1a1a, grip: COLORS.grip, button: COLORS.red }),
    ...pedalParts('capt', EYE_X, -0.8, -1.08, pedalColors),
    ...pedalParts('fo', -EYE_X, -0.8, -1.08, pedalColors),
    quadrantLever('thrust1', 'throttle', [-0.065, DECK_Y, -0.27], thrust, lever),
    quadrantLever('thrust2', 'throttle', [0.065, DECK_Y, -0.27], thrust, lever),
    quadrantLever(
      'flapLever',
      'flapLever',
      [0.185, DECK_Y, -0.05],
      // 0 fully forward, FULL fully aft; CONF 1+F shares the lever position of 1.
      (c) => (-22 + ((detentOf[Math.round(c.flapIndex)] ?? 0) / Math.max(flapSlots - 1, 1)) * 44) * DEG,
      { length: 0.11, knob: 'flap', shaftColor: COLORS.lever, knobColor: COLORS.white },
    ),
    quadrantLever('speedbrake', 'speedbrake', [-0.185, DECK_Y, -0.05], (c) => (-18 + c.speedbrake * 40) * DEG, {
      length: 0.1,
      knob: 'tee',
      shaftColor: COLORS.lever,
      knobColor: COLORS.white,
    }),
    gearLever(MAIN, GEAR_U, LOWER_V + 0.02, 0.04, { arm: COLORS.lever, knob: COLORS.white }),
  ];
}

const placard = (text: string, u: number, v: number, height = 0.008): LabelSpec => ({ text, facet: MAIN, u, v, height, color: '#f2f2ee' });

function labels(): LabelSpec[] {
  const out: LabelSpec[] = [
    placard('L/G', GEAR_U - 0.04, LOWER_V + 0.075),
    placard('UP', GEAR_U + 0.035, LOWER_V + 0.06, 0.007),
    placard('DOWN', GEAR_U + 0.04, LOWER_V - 0.02, 0.007),
    placard('AUTO/BRK', GEAR_U, LOWER_V - 0.05, 0.007),
    { text: 'SPD', facet: GLARE, u: -0.21, v: 0.034, height: 0.006, color: '#f2f2ee' },
    { text: 'HDG', facet: GLARE, u: -0.07, v: 0.034, height: 0.006, color: '#f2f2ee' },
    { text: 'ALT', facet: GLARE, u: 0.07, v: 0.034, height: 0.006, color: '#f2f2ee' },
    { text: 'V/S', facet: GLARE, u: 0.21, v: 0.034, height: 0.006, color: '#f2f2ee' },
  ];
  const deck = makeFacet([0, DECK_Y + 0.006, 0], 0.6, 1.0, 0, 90);
  const { labels: detents } = flapLeverDetents(DATA.flaps);
  detents.forEach((label, i) => {
    const angle = (-22 + (i / Math.max(detents.length - 1, 1)) * 44) * DEG;
    // The deck facet's v runs forward: a detent label sits beside the handle's position.
    const z = -0.05 + Math.sin(angle) * 0.11;
    out.push({ text: label, facet: deck, u: 0.245, v: -z, height: 0.008, color: '#f2f2ee' });
  });
  out.push({ text: 'SPEED BRAKE', facet: deck, u: -0.21, v: -0.2, height: 0.007, color: '#f2f2ee' });
  out.push({ text: 'FLAPS', facet: deck, u: 0.21, v: -0.2, height: 0.007, color: '#f2f2ee' });
  return out;
}

export const A320NEO_COCKPIT: CockpitLayout = {
  aircraft: ID,
  description:
    'Airbus A320neo flight deck (six display units, FCU, sidesticks, thrust, flap, speed brake and gear levers), modelled by Open Skies from Airbus airport-planning data, the A320 FCOM and the FlyByWire A32NX documentation.',
  instrumentFit: 'Airbus EIS: PFD, ND, E/WD, SD and standby (ISIS)',
  cab: cab(),
  build: structure,
  surfaces: [
    {
      id: 'pfd',
      painter: 'airbus',
      canvasWidth: 900,
      canvasHeight: 600,
      hz: 25,
      faces: [
        face('pfd', ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], [0, 0, 600, 600], MAIN, PFD_U, UPPER_V, DU),
        face('pfd', ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], [0, 0, 600, 600], MAIN, -PFD_U, UPPER_V, DU),
        face('isis', ['attitude', 'airspeed', 'altitude'], [600, 0, 300, 300], MAIN, ISIS_U, UPPER_V, 0.08),
        face('gearPanel', ['gear'], [600, 300, 240, 120], MAIN, GEAR_U, UPPER_V + 0.02, 0.08),
      ],
    },
    {
      id: 'nd',
      painter: 'airbus',
      canvasWidth: 600,
      canvasHeight: 600,
      hz: 12,
      faces: [
        face('nd', ['heading'], [0, 0, 600, 600], MAIN, ND_U, UPPER_V, DU),
        face('nd', ['heading'], [0, 0, 600, 600], MAIN, -ND_U, UPPER_V, DU),
      ],
    },
    {
      id: 'ecam',
      painter: 'airbus',
      canvasWidth: 1200,
      canvasHeight: 600,
      hz: 12,
      faces: [
        face('ewd', ['engine', 'flaps'], [0, 0, 600, 600], MAIN, 0, UPPER_V, DU),
        face('sd', ['gear'], [600, 0, 600, 600], MAIN, 0, LOWER_V, DU),
      ],
    },
  ],
  parts: parts(),
  labels: labels(),
  restLookPitch: -16 * DEG,
};
