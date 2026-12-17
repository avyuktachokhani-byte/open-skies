/**
 * Su-27 cockpit, modelled by us.
 *
 * References (cockpits.md, after the DCS: Su-27 flight manual, Fig. 24): analogue instruments in
 * metric units, the ILS-31 HUD (airspeed km/h left, heading in tens at the top, altitude in
 * metres right of it, pitch ladder on the right), the head-down display in the upper right
 * corner (radar / IRST / route pictures, not simulated: dark), the attitude indicator over the
 * HSI in the centre, the airspeed / Mach indicator and the barometric altimeter on the left, the
 * combined angle-of-attack indicator and accelerometer, the vertical speed indicator, the
 * leading-edge flap indicator, the dual tachometer and the gear / flap / airbrake lamps.
 * Turbine temperature, fuel, radar altimeter, clock, SPO-15 and the Ekran panel are not
 * simulated and are left out. K-36DM seat inclined 17 deg. Centre stick and two throttles
 * (shown in photos; not stated in an opened text).
 */
import { makeFacet } from './types';
import { canopyBow, fighterCockpit, type FighterColors, type FighterPanel } from './fighterCockpit';

const COLORS: FighterColors = {
  panel: 0x3d8a86,
  tub: 0x4b8f8a,
  console: 0x3a7d79,
  frame: 0x5d6266,
  glare: 0x1b1d1f,
  seat: 0x4a3a2a,
  seatFrame: 0x2a2c2e,
  stick: 0x2b2d30,
  grip: 0x161718,
  lever: 0x2f3236,
  floor: 0x2e3133,
};

const MAIN = makeFacet([0, -0.43, -0.74], 0.72, 0.36, 0, 10);
const LEFT_AUX = makeFacet([-0.31, -0.52, -0.58], 0.16, 0.12, 25, 25);
const RIGHT_AUX = makeFacet([0.31, -0.52, -0.58], 0.16, 0.12, -25, 25);
const DIAL: readonly [number, number] = [200, 200];

const panels: FighterPanel[] = [
  {
    id: 'flight',
    painter: 'flanker',
    facet: MAIN,
    hz: 20,
    board: true,
    displays: [
      { face: 'adi', roles: ['attitude'], u: 0, v: 0.07, width: 0.1, shape: 'circle', px: DIAL },
      { face: 'hsi', roles: ['heading'], u: 0, v: -0.07, width: 0.1, shape: 'circle', px: DIAL },
      { face: 'kus', roles: ['airspeed'], u: -0.125, v: 0.075, width: 0.085, shape: 'circle', px: DIAL },
      { face: 'vd', roles: ['altitude'], u: -0.125, v: -0.07, width: 0.085, shape: 'circle', px: DIAL },
      { face: 'uap', roles: [], u: -0.24, v: 0.075, width: 0.075, shape: 'circle', px: DIAL },
      { face: 'lef', roles: [], u: -0.24, v: -0.07, width: 0.06, shape: 'circle', px: DIAL },
      { face: 'var', roles: ['verticalSpeed'], u: 0.125, v: -0.07, width: 0.08, shape: 'circle', px: DIAL },
      { face: 'hdd', roles: [], u: 0.24, v: 0.075, width: 0.12, shape: 'rect', px: DIAL },
    ],
  },
  {
    id: 'lamps',
    painter: 'flanker',
    facet: LEFT_AUX,
    hz: 10,
    board: true,
    displays: [{ face: 'lamps', roles: ['gear', 'flaps'], u: 0, v: 0, width: 0.08, shape: 'rect', px: DIAL }],
  },
  {
    id: 'engines',
    painter: 'flanker',
    facet: RIGHT_AUX,
    hz: 20,
    board: true,
    displays: [{ face: 'rpm', roles: ['engine'], u: 0, v: 0, width: 0.075, shape: 'circle', px: DIAL }],
  },
];

export const SU27_COCKPIT = fighterCockpit({
  id: 'su27',
  description:
    'Su-27 cockpit modelled by us from the DCS: Su-27 flight manual description: ILS-31 HUD, analogue metric gauges, dark head-down display, centre stick, two throttles and the K-36DM seat under a bubble canopy.',
  instrumentFit: 'ILS-31 HUD and analogue metric gauges',
  colors: COLORS,
  band: {
    sill: [
      [-0.42, -0.31, 0.72],
      [-0.44, -0.31, 0.2],
      [-0.42, -0.3, -0.32],
      [-0.35, -0.29, -0.64],
      [-0.2, -0.28, -0.86],
      [0, -0.28, -0.92],
    ],
    head: [
      [-0.4, 0.28, 0.72],
      [-0.42, 0.34, 0.2],
      [-0.4, 0.3, -0.32],
      [-0.3, 0.2, -0.6],
      [-0.16, 0.14, -0.78],
      [0, 0.12, -0.84],
    ],
    segments: ['glass', 'glass', 'glass', 'glass', 'glass'],
    centre: 'glass',
  },
  floorY: -1.05,
  panels,
  hud: true,
  upFrontPanel: false,
  stick: 'centre',
  stickTravelDeg: [15, 12],
  throttles: 2,
  flapDetents: 1,
  seatReclineDeg: 17,
  glare: { y: -0.24, aftZ: -0.78, foreZ: -0.9, halfWidth: 0.34 },
  labels: [],
  restLookPitchDeg: -15,
  extra: (kit) => canopyBow(kit, -0.33, -0.3, 0.42, 0.31, 0.014, 0x3a3d40),
});
