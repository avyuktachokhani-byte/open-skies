/**
 * F/A-18E Super Hornet cockpit (the original E/F cockpit), modelled by us.
 *
 * References (cockpits.md, after Flight International, Gerzanics 2000): 20-degree HUD as the
 * primary flight display; the 75 x 130 mm up-front control display under it; two 130 mm-square
 * DDIs either side, each with 20 buttons round the edge; the 130 mm colour MPCD below the UFCD
 * (its moving map is not simulated, so it shows the HSI format without the map); the engine and
 * fuel display left of the MPCD (engine side only: fuel is not simulated); a full set of standby
 * instruments right of the MPCD; centre stick; two throttles on the left; NACES seat under a
 * one-piece canopy. The left DDI shows the ADI format, the right DDI the engine format; the
 * UFCD's communication and navigation data are not simulated and it stays dark.
 */
import { makeFacet } from './types';
import { WESTERN_COLORS, canopyBow, fighterCockpit, type FighterPanel } from './fighterCockpit';

const MAIN = makeFacet([0, -0.43, -0.72], 0.7, 0.34, 0, 12);
const LOWER = makeFacet([0, -0.6, -0.64], 0.6, 0.16, 0, 35);
const DIAL: readonly [number, number] = [200, 200];
const SQUARE: readonly [number, number] = [400, 400];

const panels: FighterPanel[] = [
  {
    id: 'ddis',
    painter: 'fighter',
    facet: MAIN,
    hz: 20,
    board: true,
    displays: [
      { face: 'mfd-flight', roles: ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading'], u: -0.205, v: 0.03, width: 0.13, shape: 'rect', px: SQUARE },
      { face: 'mfd-engine', roles: ['engine', 'flaps', 'gear'], u: 0.205, v: 0.03, width: 0.13, shape: 'rect', px: SQUARE },
      { face: 'mfd-dark', roles: [], u: 0, v: 0.085, width: 0.1, shape: 'rect', px: SQUARE },
    ],
  },
  {
    id: 'lower',
    painter: 'fighter',
    facet: LOWER,
    hz: 20,
    board: true,
    displays: [
      { face: 'mfd-hsi', roles: ['heading'], u: 0, v: 0, width: 0.13, shape: 'rect', px: SQUARE },
      { face: 'mfd-engine', roles: ['engine'], u: -0.165, v: 0, width: 0.11, shape: 'rect', px: SQUARE },
      { face: 'stby-adi', roles: ['attitude'], u: 0.14, v: 0.025, width: 0.055, shape: 'circle', px: DIAL },
      { face: 'stby-asi', roles: ['airspeed'], u: 0.2, v: 0.025, width: 0.05, shape: 'circle', px: DIAL },
      { face: 'stby-alt', roles: ['altitude'], u: 0.2, v: -0.035, width: 0.05, shape: 'circle', px: DIAL },
      { face: 'vvi', roles: ['verticalSpeed'], u: 0.14, v: -0.04, width: 0.045, shape: 'circle', px: DIAL },
      { face: 'gear', roles: ['gear', 'flaps'], u: -0.255, v: 0, width: 0.06, shape: 'rect', px: DIAL },
    ],
  },
];

export const FA18E_COCKPIT = fighterCockpit({
  id: 'fa18e',
  description:
    'F/A-18E Super Hornet cockpit modelled by us from Flight International (2000): 20-degree HUD, UFCD, two 130 mm DDIs, MPCD, engine display, standby instruments, centre stick and two throttles.',
  instrumentFit: 'HUD, UFCD, two DDIs, MPCD and standby instruments',
  colors: WESTERN_COLORS,
  band: {
    sill: [
      [-0.42, -0.32, 0.75],
      [-0.44, -0.32, 0.2],
      [-0.42, -0.31, -0.35],
      [-0.36, -0.3, -0.62],
      [-0.2, -0.29, -0.84],
      [0, -0.29, -0.9],
    ],
    head: [
      [-0.4, 0.3, 0.75],
      [-0.42, 0.36, 0.2],
      [-0.4, 0.32, -0.35],
      [-0.32, 0.22, -0.6],
      [-0.16, 0.15, -0.78],
      [0, 0.13, -0.83],
    ],
    segments: ['glass', 'glass', 'glass', 'glass', 'glass'],
    centre: 'glass',
  },
  floorY: -1.05,
  panels,
  hud: true,
  upFrontPanel: true,
  stick: 'centre',
  stickTravelDeg: [14, 12],
  throttles: 2,
  flapDetents: 3,
  seatReclineDeg: 18,
  glare: { y: -0.25, aftZ: -0.76, foreZ: -0.88, halfWidth: 0.32 },
  labels: [{ text: 'FLAP', facet: makeFacet([-0.37, -0.525, -0.34], 0.1, 0.03, 0, 90), u: 0, v: -0.03, height: 0.008, color: '#e8e8e2' }],
  restLookPitchDeg: -15,
  extra: (kit) => canopyBow(kit, -0.36, -0.31, 0.42, 0.34, 0.012, 0x2a2d30),
});
