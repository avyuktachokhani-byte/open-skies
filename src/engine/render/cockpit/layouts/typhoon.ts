/**
 * Eurofighter Typhoon (single seat) cockpit, modelled by us.
 *
 * References (cockpits.md, Eurofighter Technical Guide 2013): three identical multifunction
 * head-down displays (MHDD, 6 x 6 in) below a wide-angle HUD; centre stick (photo caption only)
 * and two throttles on the left (VTAS: voice, throttle and stick); Martin-Baker Mk.16A seat. The
 * left MHDD shows the attitude format, the centre one the horizontal situation (its map is not
 * simulated), the right one the engine and configuration format. The helmet symbology is not
 * drawn: the HUD carries it. No flap control (the flaps are scheduled by the flight controls).
 */
import { makeFacet } from './types';
import { WESTERN_COLORS, canopyBow, fighterCockpit, type FighterPanel } from './fighterCockpit';

const MAIN = makeFacet([0, -0.44, -0.72], 0.68, 0.3, 0, 12);
const LEFT_AUX = makeFacet([-0.3, -0.5, -0.57], 0.16, 0.12, 25, 25);
const RIGHT_AUX = makeFacet([0.3, -0.5, -0.57], 0.16, 0.12, -25, 25);
const MHDD = 0.152;
const SQUARE: readonly [number, number] = [400, 400];

const panels: FighterPanel[] = [
  {
    id: 'mhdds',
    painter: 'fighter',
    facet: MAIN,
    hz: 20,
    board: true,
    displays: [
      { face: 'mfd-flight', roles: ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], u: -0.2, v: 0, width: MHDD, shape: 'rect', px: SQUARE },
      { face: 'mfd-hsi', roles: ['heading'], u: 0, v: -0.01, width: MHDD, shape: 'rect', px: SQUARE },
      { face: 'mfd-engine', roles: ['engine', 'flaps', 'gear'], u: 0.2, v: 0, width: MHDD, shape: 'rect', px: SQUARE },
    ],
  },
  {
    id: 'left',
    painter: 'fighter',
    facet: LEFT_AUX,
    hz: 10,
    board: true,
    displays: [{ face: 'gear', roles: ['gear', 'flaps'], u: 0, v: 0, width: 0.075, shape: 'rect', px: [200, 200] }],
  },
  {
    id: 'standby',
    painter: 'fighter',
    facet: RIGHT_AUX,
    hz: 20,
    board: true,
    displays: [
      { face: 'stby-adi', roles: ['attitude'], u: -0.035, v: 0, width: 0.06, shape: 'circle', px: [200, 200] },
      { face: 'stby-alt', roles: ['altitude'], u: 0.04, v: 0, width: 0.055, shape: 'circle', px: [200, 200] },
    ],
  },
];

export const TYPHOON_COCKPIT = fighterCockpit({
  id: 'typhoon',
  description:
    'Eurofighter Typhoon cockpit modelled by us from the Eurofighter Technical Guide: wide-angle HUD, three 6-inch MHDDs, centre stick, two throttles (VTAS) and the Mk.16A seat under a bubble canopy.',
  instrumentFit: 'HUD and three MHDDs',
  colors: { ...WESTERN_COLORS, panel: 0x3c4146, tub: 0x4a4f54 },
  band: {
    sill: [
      [-0.4, -0.31, 0.72],
      [-0.42, -0.31, 0.2],
      [-0.4, -0.3, -0.32],
      [-0.33, -0.29, -0.64],
      [-0.18, -0.28, -0.85],
      [0, -0.28, -0.92],
    ],
    head: [
      [-0.38, 0.3, 0.72],
      [-0.4, 0.36, 0.2],
      [-0.38, 0.31, -0.32],
      [-0.29, 0.22, -0.6],
      [-0.15, 0.16, -0.79],
      [0, 0.14, -0.85],
    ],
    segments: ['glass', 'glass', 'glass', 'glass', 'glass'],
    centre: 'glass',
  },
  floorY: -1.05,
  panels,
  hud: true,
  upFrontPanel: false,
  stick: 'centre',
  stickTravelDeg: [14, 12],
  throttles: 2,
  flapDetents: 1,
  seatReclineDeg: 18,
  glare: { y: -0.26, aftZ: -0.75, foreZ: -0.88, halfWidth: 0.31 },
  labels: [],
  restLookPitchDeg: -15,
  extra: (kit) => canopyBow(kit, -0.33, -0.3, 0.4, 0.33, 0.012, 0x2a2d30),
});
