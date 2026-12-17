/**
 * F-35A Lightning II cockpit, modelled by us.
 *
 * References (cockpits.md): one 20 x 8 in panoramic cockpit display (PCD) divided into portals;
 * no HUD: the helmet-mounted display draws the flight symbology wherever the pilot looks (here a
 * symbol layer fixed in the view; aircraft-referenced symbols when looking ahead); side-stick on
 * the right and throttle on the left (secondary sources only); one-piece canopy. The PCD shows a
 * flight portal and an engine / configuration portal; its tactical-situation and sensor portals
 * stay dark (not simulated). The small standby display below the PCD (commonly described, not
 * verified) shows attitude. No flap control: the flaps are scheduled automatically.
 */
import { makeFacet } from './types';
import { WESTERN_COLORS, fighterCockpit, type FighterPanel } from './fighterCockpit';
import { HMD_H, HMD_W } from '../instruments/fighter';

const MAIN = makeFacet([0, -0.43, -0.7], 0.6, 0.3, 0, 14);
const PCD_W = 0.508;

const panels: FighterPanel[] = [
  {
    id: 'pcd',
    painter: 'fighter',
    facet: MAIN,
    hz: 20,
    board: true,
    displays: [
      {
        face: 'pcd',
        roles: ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading', 'engine', 'flaps', 'gear'],
        u: 0,
        v: 0.025,
        width: PCD_W,
        shape: 'rect',
        px: [1000, 400],
      },
      { face: 'stby-adi', roles: ['attitude'], u: 0, v: -0.115, width: 0.06, shape: 'circle', px: [200, 200] },
    ],
  },
];

export const F35A_COCKPIT = fighterCockpit({
  id: 'f35a',
  description:
    'F-35A cockpit modelled by us from public descriptions: one 20 x 8 inch panoramic touchscreen display, helmet-mounted symbology instead of a HUD, side-stick, throttle and one-piece canopy.',
  instrumentFit: 'Panoramic cockpit display and helmet symbology (no HUD)',
  colors: { ...WESTERN_COLORS, panel: 0x2e3236, glare: 0x15171a },
  band: {
    sill: [
      [-0.42, -0.3, 0.7],
      [-0.44, -0.3, 0.15],
      [-0.42, -0.3, -0.35],
      [-0.34, -0.29, -0.66],
      [-0.18, -0.28, -0.86],
      [0, -0.28, -0.94],
    ],
    head: [
      [-0.4, 0.28, 0.7],
      [-0.42, 0.34, 0.15],
      [-0.4, 0.3, -0.35],
      [-0.3, 0.22, -0.62],
      [-0.15, 0.16, -0.8],
      [0, 0.14, -0.87],
    ],
    segments: ['glass', 'glass', 'glass', 'glass', 'glass'],
    centre: 'glass',
  },
  // One-piece bubble without a bow: nothing crosses the view overhead.
  framelessCanopy: true,
  floorY: -1.05,
  panels,
  hud: false,
  upFrontPanel: false,
  stick: 'right',
  stickTravelDeg: [6, 5],
  throttles: 1,
  flapDetents: 1,
  seatReclineDeg: 15,
  glare: { y: -0.26, aftZ: -0.74, foreZ: -0.9, halfWidth: 0.31 },
  labels: [],
  restLookPitchDeg: -15,
  hmd: { painter: 'fighter', face: 'hmd', canvasWidth: HMD_W, canvasHeight: HMD_H, hz: 30, widthDeg: 40, heightDeg: 30 },
});
