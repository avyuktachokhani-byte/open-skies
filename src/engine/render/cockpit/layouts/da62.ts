/**
 * Diamond DA62 cockpit, Garmin G1000 NXi, modelled by us.
 *
 * References: Diamond Aircraft DA62 product pages and brochure (G1000 NXi with two 10-inch
 * displays: PFD in front of the pilot, MFD right of centre with the engine indication strip, the
 * audio panel between them; centre control sticks; two power levers on the centre console;
 * electrically operated flaps selected by a three-position switch with indicator lights; landing
 * gear selector with three green lights), DA 62 AFM section 7 (cockpit and systems description,
 * flap positions UP / T/O / LDG as placarded in the aircraft data), Diamond's published cabin
 * width (1.28 m at the front seats) and the three-view for the canopy, nose, wing and nacelles.
 * Positions of the airframe outside the cabin come from the aircraft data (engine centreline
 * 1.75 m either side, propeller plane station, wing-joint leading edge) via `drawingPoint`.
 */
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import type { MeshKit } from '../build/kit';
import {
  DEG,
  board,
  crownSection,
  detentAngle,
  displayBezel,
  drawingPoint,
  face,
  loft,
  makeFacet,
  pedalParts,
  rotateMotion,
  seat,
  slab,
} from './common';
import { facetNormal, facetPoint, type CockpitLayout, type LabelSpec, type P3, type PartSpec } from './types';

const ID = 'da62';
const DATA = AIRCRAFT_DATA[ID];
const EYE_X = DATA.geometry.eye[1];

const COLORS = {
  panel: 0x232528,
  glare: 0x141517,
  wall: 0x7d7c77,
  frame: 0x8d8c88,
  roof: 0xcfcdc7,
  floor: 0x38393c,
  console: 0x2c2e31,
  seat: 0x4a4c50,
  seatFrame: 0x222326,
  bezel: 0x1c1d20,
  stick: 0x1a1a1a,
  metal: 0x9a9da2,
  black: 0x0c0c0c,
  white: 0xf0f0ee,
  red: 0xb52a1f,
};

/** Instrument panel, 0.74 m ahead of the eye, tilted back 12 degrees. */
const PANEL = makeFacet([0, -0.3, -0.74], 1.12, 0.34, 0, 12);
/** G1000 NXi GDU 1050: 10.4-inch 4:3 screen, 0.211 x 0.158 m. */
const SCREEN_W = 0.211;
const SCREEN_H = 0.158;
const SCREEN_V = 0.035;
const PFD_U = EYE_X;
const MFD_U = 0.045;
const GMA_U = (PFD_U + MFD_U) / 2;
/** Lower row: gear selector under the audio panel, flap switch right of the MFD. */
const LOWER_V = -0.115;
const GEAR_U = GMA_U;
const FLAP_U = 0.27;
/** Engine centreline and propeller plane from the aircraft data (estimates there, published diameter). */
const ENGINE_Y = 1.75;
const HUB_HEIGHT = 1.27;
const PROP_STATION = 1.75;
/** Centre console between the seats carrying the two power levers. */
const CONSOLE = makeFacet([0, -0.5, -0.6], 0.17, 0.26, 0, 65);

function cab(): CockpitLayout['cab'] {
  return {
    band: {
      sill: [
        [-0.62, -0.2, 0.8],
        [-0.63, -0.2, 0.3],
        [-0.63, -0.2, 0.22],
        [-0.62, -0.19, -0.5],
        [-0.6, -0.18, -0.545],
        [-0.45, -0.16, -0.86],
        [-0.23, -0.15, -1.0],
        [0, -0.15, -1.04],
      ],
      head: [
        [-0.5, 0.26, 0.8],
        [-0.52, 0.3, 0.3],
        [-0.52, 0.31, 0.22],
        [-0.5, 0.33, -0.17],
        [-0.487, 0.33, -0.2],
        [-0.36, 0.31, -0.42],
        [-0.18, 0.3, -0.52],
        [0, 0.29, -0.55],
      ],
      segments: ['glass', 'post', 'glass', 'post', 'glass', 'glass', 'glass'],
      centre: 'glass',
    },
    frameDepth: 0.03,
    floorY: -0.95,
    floorInset: 0.92,
    roofY: 0.36,
    roofInset: 0.9,
    colors: { wall: COLORS.wall, frame: COLORS.frame, roof: COLORS.roof, floor: COLORS.floor, aft: COLORS.wall },
  };
}

/** The long composite nose ahead of the windshield. */
function nose(kit: MeshKit): void {
  const tip = drawingPoint(ID, 0, 0, 0.95);
  kit.color(COLORS.white);
  loft(kit, [
    crownSection(-1.03, 0.56, -0.15, -0.6),
    crownSection(-1.7, 0.47, -0.29, -0.62),
    crownSection(-2.3, 0.33, -0.43, -0.64),
    crownSection(tip[2] + 0.12, 0.14, tip[1] + 0.05, tip[1] - 0.04),
  ]);
}

/** Low wing and the two engine nacelles with their spinners (engine centrelines from the aircraft data). */
function airframe(kit: MeshKit): void {
  const span = DATA.published.wingSpanM / 2;
  for (const side of [-1, 1]) {
    const p = (station: number, lateral: number, height: number): P3 => drawingPoint(ID, station, side * lateral, height);
    kit.color(COLORS.white);
    // Wing: root leading edge at the wing joint (station 2.70 m), tip leading edge swept back slightly.
    slab(kit, p(2.62, 0.62, 0.82), p(4.15, 0.62, 0.82), p(3.05, span, 1.3), p(3.85, span, 1.3), 0.2, 0.1);
    // Nacelle from behind the spinner back over the wing, round in section; the spinner ahead of it.
    const front = p(1.85, ENGINE_Y, HUB_HEIGHT);
    const mid = p(2.6, ENGINE_Y, HUB_HEIGHT + 0.03);
    const aft = p(4.6, ENGINE_Y, HUB_HEIGHT - 0.12);
    kit.color(COLORS.white).cylinder(front, mid, 0.3, 0.37, 14);
    kit.color(COLORS.white).cylinder(mid, aft, 0.37, 0.12, 14);
    kit.color(0x2a2a2a).cylinder(p(PROP_STATION - 0.13, ENGINE_Y, HUB_HEIGHT), front, 0.02, 0.16, 12);
  }
}

function structure(kit: MeshKit): void {
  board(kit, PANEL, COLORS.panel, 0.04);
  // Glareshield hood: from the windshield base back over the displays, with a lip.
  kit.color(COLORS.glare);
  kit.quad([-0.55, -0.15, -0.665], [0.55, -0.15, -0.665], [0.55, -0.13, -0.665], [-0.55, -0.13, -0.665]);
  kit.quad([-0.55, -0.13, -0.665], [0.55, -0.13, -0.665], [0.45, -0.155, -0.86], [-0.45, -0.155, -0.86]);
  kit.quad([-0.45, -0.155, -0.86], [0.45, -0.155, -0.86], [0.23, -0.15, -1.0], [-0.23, -0.15, -1.0]);
  kit.tri([-0.23, -0.15, -1.0], [0.23, -0.15, -1.0], [0, -0.15, -1.04]);
  // Displays: PFD, audio panel, MFD.
  displayBezel(kit, PANEL, PFD_U, SCREEN_V, SCREEN_W, SCREEN_H, 0.032, COLORS.bezel);
  displayBezel(kit, PANEL, MFD_U, SCREEN_V, SCREEN_W, SCREEN_H, 0.032, COLORS.bezel);
  for (const u of [PFD_U, MFD_U]) {
    kit.onFacet(PANEL, u, SCREEN_V, 0, () => {
      // Bezel softkeys under the screen and the dual knobs in the corners.
      for (let i = 0; i < 12; i += 1) {
        const x = -0.105 + i * 0.0191;
        kit.color(0x3a3c40).box([x - 0.006, -0.105, 0.012], [x + 0.006, -0.097, 0.016]);
      }
      for (const [x, y] of [[-0.125, 0.07], [0.125, 0.07], [-0.125, -0.06], [0.125, -0.06]] as const) {
        kit.color(0x2e3034).cylinder([x, y, 0.012], [x, y, 0.024], 0.009, 0.008, 10);
      }
    });
  }
  kit.onFacet(PANEL, GMA_U, SCREEN_V, 0, () => {
    kit.color(COLORS.bezel).box([-0.024, -0.105, 0], [0.024, 0.105, 0.014]);
    for (let i = 0; i < 9; i += 1) {
      kit.color(0x3a3c40).box([-0.013, 0.08 - i * 0.019, 0.014], [0.013, 0.09 - i * 0.019, 0.018]);
    }
  });
  // Lower panel: switch row under the PFD, gear selector, flap switch, stowage on the right.
  kit.onFacet(PANEL, 0, LOWER_V, 0, () => {
    for (let i = 0; i < 7; i += 1) {
      const x = PFD_U - 0.11 + i * 0.034;
      kit.color(i === 0 ? COLORS.red : 0x3a3c40).box([x - 0.008, -0.022, 0], [x + 0.008, 0.012, 0.014]);
    }
    kit.color(0x2e3034).box([0.36, -0.035, 0], [0.52, 0.03, 0.008]);
  });
  kit.onFacet(PANEL, GEAR_U, LOWER_V, 0, () => kit.color(COLORS.black).box([-0.006, -0.03, 0], [0.006, 0.03, 0.004]));
  kit.onFacet(PANEL, FLAP_U, LOWER_V, 0, () => kit.color(COLORS.black).box([-0.012, -0.022, 0], [0.012, 0.022, 0.006]));
  // Centre console with the power lever quadrant, and the fuel/ECU panel aft of it.
  kit.onFacet(CONSOLE, 0, 0, 0, () => {
    kit.color(COLORS.console).box([-0.085, -0.15, -0.3], [0.085, 0.15, 0]);
    kit.color(COLORS.black).box([-0.05, -0.08, 0], [-0.03, 0.08, 0.003]);
    kit.color(COLORS.black).box([0.03, -0.08, 0], [0.05, 0.08, 0.003]);
  });
  kit.color(COLORS.console).box([-0.085, -0.95, -0.5], [0.085, -0.56, 0.25]);
  // Kick panel behind the pedals, closing the footwells under the instrument panel.
  kit.color(COLORS.glare).quad([-0.56, -0.95, -1.0], [0.56, -0.95, -1.0], [0.56, -0.47, -0.79], [-0.56, -0.47, -0.79]);
  // Seats.
  const seatStyle = { cushion: COLORS.seat, frame: COLORS.seatFrame, width: 0.46, cushionY: -0.7, backZ: 0.25, topY: 0.08 };
  seat(kit, EYE_X, seatStyle);
  seat(kit, -EYE_X, seatStyle);
  nose(kit);
  airframe(kit);
}

function stickPart(id: string, x: number): PartSpec {
  return {
    id,
    role: 'pitchRoll',
    pivot: [x, -0.8, -0.55],
    // Stick back = top aft (rotation about +x); right = top to the right (rotation about -z).
    motions: [rotateMotion([1, 0, 0], (c) => c.pitch * 16 * DEG), rotateMotion([0, 0, 1], (c) => -c.roll * 16 * DEG)],
    build: (kit) => {
      kit.color(COLORS.black).cylinder([0, -0.02, 0], [0, 0.06, 0], 0.05, 0.03, 12);
      kit.color(COLORS.metal).cylinder([0, 0.04, 0], [0, 0.32, 0.03], 0.012, 0.011, 10);
      kit.color(COLORS.stick).cylinder([0, 0.3, 0.028], [0, 0.42, 0.04], 0.02, 0.018, 12);
      kit.color(COLORS.red).cylinder([0, 0.42, 0.04], [0, 0.43, 0.041], 0.008, 0.008, 8);
    },
  };
}

function parts(): PartSpec[] {
  const right = PANEL.right;
  const n = facetNormal(PANEL);
  const flapDetents = DATA.flaps.length;
  const leverAxis: P3 = [1, 0, 0];
  const powerLever = (id: string, x: number): PartSpec => ({
    id,
    role: 'throttle',
    pivot: facetPoint(CONSOLE, x, 0, 0),
    // Forward = more power: idle 25 degrees aft of upright, full power 25 degrees forward.
    motions: [rotateMotion(leverAxis, (c) => (0.5 - c.throttle) * 50 * DEG)],
    build: (kit) => {
      kit.color(COLORS.metal).box([-0.004, 0, -0.006], [0.004, 0.11, 0.006]);
      kit.color(COLORS.black).boxAt([0, 0.12, 0], [0.03, 0.03, 0.034]);
    },
  });
  return [
    stickPart('stickL', EYE_X),
    stickPart('stickR', -EYE_X),
    ...pedalParts('pilot', EYE_X, -0.6, -0.92, { pedal: COLORS.black, arm: COLORS.metal }),
    ...pedalParts('copilot', -EYE_X, -0.6, -0.92, { pedal: COLORS.black, arm: COLORS.metal }),
    powerLever('powerL', -0.04),
    powerLever('powerR', 0.04),
    {
      id: 'gearLever',
      role: 'gearLever',
      pivot: facetPoint(PANEL, GEAR_U, LOWER_V, 0),
      // Up = gear up; the lever tips 25 degrees about the panel's right axis.
      motions: [rotateMotion(right, (c) => (c.gearDown ? 25 : -25) * DEG)],
      build: (kit) => {
        kit.color(COLORS.metal).cylinder([0, 0, 0], [n[0] * 0.05, n[1] * 0.05, n[2] * 0.05], 0.004, 0.004, 8);
        kit.color(COLORS.white).cylinder([n[0] * 0.05, n[1] * 0.05, n[2] * 0.05], [n[0] * 0.062, n[1] * 0.062, n[2] * 0.062], 0.016, 0.016, 16);
      },
    },
    {
      id: 'flapSwitch',
      role: 'flapLever',
      pivot: facetPoint(PANEL, FLAP_U, LOWER_V, 0),
      // UP at the top, LDG at the bottom.
      motions: [rotateMotion(right, (c) => detentAngle(c.flapIndex, flapDetents, 50) - 25 * DEG)],
      build: (kit) => {
        kit.color(COLORS.metal).cylinder([0, 0, 0], [n[0] * 0.03, n[1] * 0.03, n[2] * 0.03], 0.003, 0.003, 8);
        kit.color(COLORS.white).boxAt([n[0] * 0.034, n[1] * 0.034, n[2] * 0.034], [0.022, 0.01, 0.012]);
      },
    },
  ];
}

const placard = (text: string, u: number, v: number, height = 0.008): LabelSpec => ({ text, facet: PANEL, u, v, height, color: '#e6e6e2' });

function labels(): LabelSpec[] {
  const out: LabelSpec[] = [
    placard('GEAR', GEAR_U, LOWER_V + 0.04),
    placard('UP', GEAR_U - 0.022, LOWER_V + 0.02, 0.006),
    placard('DN', GEAR_U - 0.022, LOWER_V - 0.02, 0.006),
    placard('FLAPS', FLAP_U, LOWER_V + 0.04),
    { text: 'POWER', facet: CONSOLE, u: 0, v: -0.11, height: 0.009, color: '#e6e6e2' },
  ];
  const detents = DATA.flaps;
  detents.forEach((flap, i) => {
    const v = LOWER_V + 0.02 - (i / Math.max(detents.length - 1, 1)) * 0.04;
    out.push(placard(flap.label, FLAP_U - 0.03, v, 0.006));
  });
  return out;
}

export const DA62_COCKPIT: CockpitLayout = {
  aircraft: ID,
  description:
    'Diamond DA62 cockpit with the Garmin G1000 NXi (PFD, MFD with engine strip), centre sticks, twin power levers, gear selector and flap switch, modelled by Open Skies from Diamond product material and the DA 62 AFM.',
  instrumentFit: 'Garmin G1000 NXi (two 10-inch displays)',
  cab: cab(),
  build: structure,
  surfaces: [
    {
      id: 'pfd',
      painter: 'g1000',
      canvasWidth: 1024,
      canvasHeight: 600,
      hz: 25,
      faces: [
        face('pfd', ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], [0, 0, 800, 600], PANEL, PFD_U, SCREEN_V, SCREEN_W),
        face('gear', ['gear'], [800, 0, 120, 160], PANEL, GEAR_U + 0.04, LOWER_V, 0.03),
        face('flaps', ['flaps'], [800, 200, 120, 160], PANEL, FLAP_U + 0.04, LOWER_V, 0.024),
      ],
    },
    {
      id: 'mfd',
      painter: 'g1000',
      canvasWidth: 800,
      canvasHeight: 600,
      hz: 12,
      faces: [face('mfd', ['engine', 'heading'], [0, 0, 800, 600], PANEL, MFD_U, SCREEN_V, SCREEN_W)],
    },
  ],
  parts: parts(),
  labels: labels(),
  restLookPitch: -12 * DEG,
};
