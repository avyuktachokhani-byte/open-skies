/**
 * F-16C Block 50/52 cockpit, modelled by us.
 *
 * References (cockpits.md): side-stick on the right armrest and throttle on the left (HOTAS);
 * ACES II seat reclined 30 deg; frameless one-piece bubble canopy; HUD above the up-front
 * controls; two multifunction displays left and right below the glareshield, the right one the
 * system display (engine, gear, flaps), the left one radar and map. Centre panel with the
 * attitude director, horizontal situation indicator, airspeed / Mach and altitude indicators and
 * the vertical velocity indicator; engine RPM and nozzle-position gauges on the right; the gear
 * handle and the ALT FLAPS switch on the left. The radar and the UFC data are not simulated, so
 * the left MFD and the UFC stay dark.
 */
import { makeFacet } from './types';
import { WESTERN_COLORS, fighterCockpit, type FighterPanel } from './fighterCockpit';

const MAIN = makeFacet([0, -0.44, -0.7], 0.64, 0.3, 0, 12);
const LEFT_AUX = makeFacet([-0.3, -0.5, -0.56], 0.16, 0.12, 25, 25);
const RIGHT_AUX = makeFacet([0.3, -0.5, -0.56], 0.16, 0.12, -25, 25);
const DIAL: readonly [number, number] = [200, 200];
const MFD: readonly [number, number] = [400, 400];

const panels: FighterPanel[] = [
  {
    id: 'mfds',
    painter: 'fighter',
    facet: MAIN,
    hz: 20,
    board: true,
    displays: [
      { face: 'mfd-dark', roles: [], u: -0.225, v: -0.02, width: 0.102, shape: 'rect', px: MFD },
      { face: 'mfd-engine', roles: ['engine', 'flaps', 'gear'], u: 0.225, v: -0.02, width: 0.102, shape: 'rect', px: MFD },
    ],
  },
  {
    id: 'centre',
    painter: 'fighter',
    facet: MAIN,
    hz: 20,
    board: false,
    displays: [
      { face: 'stby-adi', roles: ['attitude'], u: 0, v: 0.04, width: 0.085, shape: 'circle', px: DIAL },
      { face: 'hsi', roles: ['heading'], u: 0, v: -0.09, width: 0.085, shape: 'circle', px: DIAL },
      { face: 'stby-asi', roles: ['airspeed'], u: -0.1, v: 0.04, width: 0.068, shape: 'circle', px: DIAL },
      { face: 'stby-alt', roles: ['altitude'], u: 0.1, v: 0.04, width: 0.068, shape: 'circle', px: DIAL },
      { face: 'aoa', roles: [], u: -0.1, v: -0.085, width: 0.058, shape: 'circle', px: DIAL },
      { face: 'vvi', roles: ['verticalSpeed'], u: 0.1, v: -0.085, width: 0.058, shape: 'circle', px: DIAL },
    ],
  },
  {
    id: 'left',
    painter: 'fighter',
    facet: LEFT_AUX,
    hz: 10,
    board: true,
    displays: [
      { face: 'gear', roles: ['gear', 'flaps'], u: -0.035, v: 0, width: 0.07, shape: 'rect', px: DIAL },
      { face: 'accel', roles: [], u: 0.045, v: 0, width: 0.055, shape: 'circle', px: DIAL },
    ],
  },
  {
    id: 'engine',
    painter: 'fighter',
    facet: RIGHT_AUX,
    hz: 20,
    board: true,
    displays: [
      { face: 'rpm', roles: ['engine'], u: -0.038, v: 0, width: 0.062, shape: 'circle', px: DIAL },
      { face: 'noz', roles: ['engine'], u: 0.038, v: 0, width: 0.062, shape: 'circle', px: DIAL },
    ],
  },
];

export const F16C_COCKPIT = fighterCockpit({
  id: 'f16c',
  description:
    'F-16C Block 50/52 cockpit modelled by us from public descriptions: HUD, two MFDs, centre attitude / HSI / airspeed / altitude dials, side-stick and 30-degree ACES II seat under a frameless bubble.',
  instrumentFit: 'HUD, two MFDs and centre flight instruments',
  colors: WESTERN_COLORS,
  band: {
    sill: [
      [-0.4, -0.3, 0.75],
      [-0.42, -0.3, 0.2],
      [-0.4, -0.3, -0.3],
      [-0.33, -0.29, -0.66],
      [-0.18, -0.28, -0.86],
      [0, -0.28, -0.93],
    ],
    head: [
      [-0.38, 0.3, 0.75],
      [-0.4, 0.36, 0.2],
      [-0.38, 0.32, -0.3],
      [-0.3, 0.24, -0.62],
      [-0.15, 0.17, -0.8],
      [0, 0.15, -0.86],
    ],
    segments: ['glass', 'glass', 'glass', 'glass', 'glass'],
    centre: 'glass',
  },
  // One-piece bubble without a bow: nothing crosses the view overhead.
  framelessCanopy: true,
  floorY: -1.05,
  panels,
  hud: true,
  upFrontPanel: true,
  stick: 'right',
  // A force stick: it moves only a few degrees.
  stickTravelDeg: [5, 4],
  throttles: 1,
  flapDetents: 2,
  seatReclineDeg: 30,
  glare: { y: -0.27, aftZ: -0.73, foreZ: -0.9, halfWidth: 0.3 },
  labels: [
    { text: 'ALT FLAPS', facet: makeFacet([-0.37, -0.525, -0.34], 0.1, 0.03, 0, 90), u: 0, v: -0.03, height: 0.008, color: '#e8e8e2' },
    { text: 'LG', facet: LEFT_AUX, u: -0.07, v: 0.05, height: 0.01, color: '#e8e8e2' },
  ],
  restLookPitchDeg: -15,
});
