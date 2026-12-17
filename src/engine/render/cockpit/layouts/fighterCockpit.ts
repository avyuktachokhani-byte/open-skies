/**
 * Shared structure of the single-seat fighter cockpits (F-16C, F/A-18E, F-35A, Typhoon, Su-27):
 * a tub under a bubble canopy (open roof: the sky shows above the canopy rails), the main
 * instrument panel and glareshield, the HUD frame and combiner on top of it, side consoles, the
 * ejection seat, a centre or side stick, the throttle(s) on the left console with the speedbrake
 * switch riding on the grip, pedals, the landing-gear handle and the flap switch.
 *
 * Everything is in the cockpit frame (frames.ts): metres, x right, y up, z aft, origin at the
 * pilot's design eye.
 */
import type { FighterId } from '@/sim/types';
import type { MeshKit } from '../build/kit';
import { HUD_ASPECT, HUD_OPTICS } from '../instruments/hudOptics';
import { DEG, board, detentAngle, displayBezel, dialBezel, face, hexa, pedalParts, rotateMotion, translateMotion } from './common';
import { makeFacet, type CockpitLayout, type Facet, type FaceSpec, type HalfBand, type HmdSpec, type LabelSpec, type P3, type PartSpec, type SurfaceSpec } from './types';

export interface FighterColors {
  panel: number;
  tub: number;
  console: number;
  frame: number;
  glare: number;
  seat: number;
  seatFrame: number;
  stick: number;
  grip: number;
  lever: number;
  floor: number;
}

/** Grey cockpit paint (FED-STD 36231 "dark gull grey" panels, black glareshield) of the western types. */
export const WESTERN_COLORS: FighterColors = {
  panel: 0x4e5357,
  tub: 0x5d6266,
  console: 0x44494d,
  frame: 0x6a6f73,
  glare: 0x17191b,
  seat: 0x3b4a3b,
  seatFrame: 0x2a2c2e,
  stick: 0x2b2d30,
  grip: 0x161718,
  lever: 0x2f3236,
  floor: 0x303336,
};

export interface DisplaySpec {
  /** Painter face id. */
  face: string;
  roles: FaceSpec['roles'];
  /** Centre on the facet (u, v), metres, and visible width. */
  u: number;
  v: number;
  width: number;
  shape: 'rect' | 'circle';
}

export interface FighterPanel {
  id: string;
  painter: SurfaceSpec['painter'];
  facet: Facet;
  /** Canvas pixels per face side (square faces) or the face's own pixel size. */
  displays: (DisplaySpec & { px: readonly [number, number] })[];
  hz: number;
  /** Build the panel board behind the faces. */
  board: boolean;
}

export interface FighterCockpitSpec {
  id: FighterId;
  description: string;
  instrumentFit: string;
  colors: FighterColors;
  /** Canopy rails (sill) and frame line (head), left half, aft to the centreline. */
  band: HalfBand;
  floorY: number;
  panels: FighterPanel[];
  /** Draw the HUD (its optics come from instruments/hudOptics.ts). */
  hud: boolean;
  /**
   * The HUD unit's aft face is an up-front control panel (F-16C ICP and DED, F/A-18E UFCD):
   * a dark, unsimulated display and keys. False: a plain unit.
   */
  upFrontPanel: boolean;
  stick: 'centre' | 'right';
  /** Stick travel at full command, degrees (pitch, roll). */
  stickTravelDeg: readonly [number, number];
  throttles: 1 | 2;
  /** Flap switch with one position per flap detent (types with more than one). */
  flapDetents: number;
  seatReclineDeg: number;
  /** Glareshield: top height, forward and aft edges, half width. */
  glare: { y: number; aftZ: number; foreZ: number; halfWidth: number };
  labels: LabelSpec[];
  restLookPitchDeg: number;
  hmd?: HmdSpec;
  /** Type-specific structure (canopy bows, extra panels). */
  extra?: (kit: MeshKit) => void;
  /** A frameless one-piece bubble (F-16C, F-35A): no frame line across the top of the view. */
  framelessCanopy?: boolean;
}

/** Ejection seat with the headbox, reclined `recline` degrees, its back face `backZ` behind the eye. */
function ejectionSeat(kit: MeshKit, recline: number, colors: FighterColors): void {
  const r = recline * DEG;
  const backZ = 0.16 + 0.75 * Math.sin(r) * 0.4;
  const panY = -0.8;
  kit.color(colors.seatFrame).box([-0.24, -1.02, 0.0], [0.24, panY - 0.08, backZ + 0.35]);
  kit.color(colors.seat).box([-0.22, panY - 0.08, backZ - 0.46], [0.22, panY, backZ]);
  // Backrest leaning back by the recline angle, up to the headbox.
  const top = 0.16;
  const lean = (top - panY) * Math.tan(r);
  hexa(kit, [
    [-0.22, panY, backZ],
    [0.22, panY, backZ],
    [0.22, panY, backZ + 0.1],
    [-0.22, panY, backZ + 0.1],
    [-0.2, top - 0.2, backZ + lean * 0.75],
    [0.2, top - 0.2, backZ + lean * 0.75],
    [0.2, top - 0.2, backZ + lean * 0.75 + 0.12],
    [-0.2, top - 0.2, backZ + lean * 0.75 + 0.12],
  ]);
  kit.color(colors.seatFrame).box([-0.17, top - 0.22, backZ + lean * 0.8 + 0.02], [0.17, top + 0.06, backZ + lean + 0.2]);
  // Side rails and the ejection handle between the knees.
  kit.color(colors.seatFrame).box([-0.27, panY - 0.1, backZ - 0.1], [-0.23, top - 0.25, backZ + 0.16]);
  kit.color(colors.seatFrame).box([0.23, panY - 0.1, backZ - 0.1], [0.27, top - 0.25, backZ + 0.16]);
  kit.color(0xd8b028).cylinder([-0.05, panY + 0.01, backZ - 0.47], [0.05, panY + 0.01, backZ - 0.47], 0.012, 0.012, 8);
}

/**
 * HUD: the unit under the combiner, the side frames and the combiner glass edge. With
 * `upFrontPanel` the unit's aft face is the up-front control panel (the dark, unsimulated
 * data-entry display and two rows of keys). The unit is kept shallow so the centre instruments
 * below it stay in view from the design eye.
 */
function hudFrame(kit: MeshKit, id: FighterId, glare: FighterCockpitSpec['glare'], colors: FighterColors, upFrontPanel: boolean): void {
  const o = HUD_OPTICS[id];
  if (o === undefined) return;
  const z = -o.distanceM;
  const bottom = o.centreYM - o.heightM / 2;
  const top = o.centreYM + o.heightM / 2;
  const half = o.widthM / 2;
  const glareY = glare.y;
  const unitTop = Math.min(bottom, glareY + 0.06);
  const aft = z + (upFrontPanel ? 0.05 : 0.02);
  // From the glareshield's aft edge back under the combiner.
  kit.color(upFrontPanel ? colors.console : colors.glare).box([-half - 0.02, glareY, Math.min(glare.aftZ, z - 0.06)], [half + 0.02, unitTop, aft]);
  if (upFrontPanel) upFront(kit, half, glareY, unitTop, aft, colors);
  kit.color(colors.frame);
  kit.box([-half - 0.018, bottom - 0.01, z - 0.012], [-half - 0.006, top, z + 0.004]);
  kit.box([half + 0.006, bottom - 0.01, z - 0.012], [half + 0.018, top, z + 0.004]);
  kit.box([-half - 0.018, top, z - 0.012], [half + 0.018, top + 0.008, z + 0.004]);
}

/** The up-front control panel on the HUD unit's aft face: display window and keys either side. */
function upFront(kit: MeshKit, half: number, glareY: number, unitTop: number, aft: number, colors: FighterColors): void {
  kit.color(colors.glare).box([-half * 0.55, glareY + 0.006, aft], [half * 0.55, unitTop - 0.008, aft + 0.003]);
  kit.color(colors.lever);
  for (let i = 0; i < 4; i += 1) {
    const x = -half - 0.008 + (i % 2) * 0.006;
    const y = glareY + 0.012 + Math.floor(i / 2) * 0.022;
    kit.box([x, y, aft], [x + 0.004, y + 0.012, aft + 0.006]);
    kit.box([-x - 0.004, y, aft], [-x, y + 0.012, aft + 0.006]);
  }
}

function hudSurface(id: FighterId): SurfaceSpec | null {
  const o = HUD_OPTICS[id];
  if (o === undefined) return null;
  const facet = makeFacet([0, o.centreYM, -o.distanceM], o.widthM, o.heightM, 0, 0);
  const w = 600;
  const h = Math.round(w / HUD_ASPECT);
  return {
    id: 'hud',
    painter: 'fighter',
    canvasWidth: w,
    canvasHeight: h,
    hz: 30,
    transparent: true,
    faces: [face('hud', ['attitude', 'airspeed', 'altitude', 'heading', 'verticalSpeed'], [0, 0, w, h], facet, 0, 0, o.widthM)],
  };
}

function panelSurface(p: FighterPanel): SurfaceSpec {
  // Faces side by side on one canvas.
  let x = 0;
  let height = 0;
  const faces: FaceSpec[] = [];
  for (const d of p.displays) {
    faces.push(face(d.face, d.roles, [x, 0, d.px[0], d.px[1]], p.facet, d.u, d.v, d.width, d.shape));
    x += d.px[0];
    height = Math.max(height, d.px[1]);
  }
  return { id: p.id, painter: p.painter, canvasWidth: x, canvasHeight: height, hz: p.hz, faces };
}

function stickPart(spec: FighterCockpitSpec): PartSpec {
  const [pitch, roll] = spec.stickTravelDeg;
  const motions = [rotateMotion([1, 0, 0], (c) => c.pitch * pitch * DEG), rotateMotion([0, 0, -1], (c) => c.roll * roll * DEG)];
  const { stick, grip } = spec.colors;
  if (spec.stick === 'right') {
    // Side stick on the right console, the forearm resting on the console behind it.
    return {
      id: 'stick',
      role: 'pitchRoll',
      pivot: [0.36, -0.5, -0.12],
      motions,
      build: (kit) => {
        kit.color(stick).cylinder([0, -0.01, 0], [0, 0.04, 0], 0.035, 0.022, 12);
        kit.color(grip).cylinder([0, 0.03, 0], [0, 0.15, -0.015], 0.019, 0.023, 12);
        kit.color(grip).boxAt([0, 0.16, -0.012], [0.038, 0.028, 0.05]);
        kit.color(0xb02a22).boxAt([0.0, 0.178, -0.03], [0.012, 0.008, 0.012]);
      },
    };
  }
  return {
    id: 'stick',
    role: 'pitchRoll',
    pivot: [0, -1.0, -0.3],
    motions,
    build: (kit) => {
      kit.color(stick).cylinder([0, 0, 0], [0, 0.06, 0], 0.06, 0.03, 12);
      kit.color(stick).cylinder([0, 0.05, 0], [0, 0.36, 0.02], 0.016, 0.014, 10);
      kit.color(grip).cylinder([0, 0.34, 0.02], [0, 0.47, 0.0], 0.022, 0.026, 12);
      kit.color(grip).boxAt([0, 0.48, 0.0], [0.045, 0.03, 0.055]);
      kit.color(0xb02a22).boxAt([0, 0.5, -0.02], [0.012, 0.01, 0.012]);
    },
  };
}

const THROTTLE_PIVOT: P3 = [-0.36, -0.52, -0.06];

function throttleRotation(): PartSpec['motions'][number] {
  // Idle aft, full forward (max afterburner): 60 degrees of travel.
  return rotateMotion([1, 0, 0], (c) => (30 - c.throttle * 60) * DEG);
}

function throttleParts(spec: FighterCockpitSpec): PartSpec[] {
  const parts: PartSpec[] = [];
  const levers = spec.throttles === 2 ? [-0.03, 0.03] : [0];
  levers.forEach((dx, i) => {
    parts.push({
      id: spec.throttles === 2 ? `throttle${i === 0 ? 'L' : 'R'}` : 'throttle',
      role: 'throttle',
      pivot: [THROTTLE_PIVOT[0] + dx, THROTTLE_PIVOT[1], THROTTLE_PIVOT[2]],
      motions: [throttleRotation()],
      build: (kit) => {
        kit.color(spec.colors.lever).box([-0.008, 0, -0.008], [0.008, 0.12, 0.008]);
        kit.color(spec.colors.grip).box([-0.026, 0.11, -0.035], [0.026 - (spec.throttles === 2 ? 0.024 : 0), 0.17, 0.03]);
      },
    });
  });
  // Speedbrake switch on the grip: it rides the throttle, then slides aft as the brake opens.
  parts.push({
    id: 'speedbrakeSwitch',
    role: 'speedbrake',
    pivot: THROTTLE_PIVOT,
    motions: [throttleRotation(), translateMotion([0, 0, 1], (c) => c.speedbrake * 0.014)],
    build: (kit) => kit.color(0x8a8f94).box([0.022, 0.15, -0.012], [0.034, 0.162, 0.002]),
  });
  return parts;
}

function gearHandle(colors: FighterColors): PartSpec {
  return {
    id: 'gearHandle',
    role: 'gearLever',
    pivot: [-0.3, -0.5, -0.62],
    // Handle aft of its hinge; down lowers it.
    motions: [rotateMotion([1, 0, 0], (c) => (c.gearDown ? 0.35 : -0.2))],
    build: (kit) => {
      kit.color(colors.lever).cylinder([0, 0, 0], [0, 0, 0.09], 0.006, 0.006, 8);
      kit.color(0xe8e8e2).cylinder([-0.022, 0, 0.1], [0.022, 0, 0.1], 0.02, 0.02, 14);
      kit.color(0xc8231b).boxAt([0, 0.012, 0.1], [0.01, 0.01, 0.02]);
    },
  };
}

function flapSwitch(spec: FighterCockpitSpec): PartSpec {
  return {
    id: 'flapSwitch',
    role: 'flapLever',
    pivot: [-0.37, -0.53, -0.34],
    motions: [rotateMotion([1, 0, 0], (c) => detentAngle(c.flapIndex, spec.flapDetents, 50) - 25 * DEG)],
    build: (kit) => {
      kit.color(0x9ba0a5).cylinder([0, 0, 0], [0, 0.04, 0], 0.004, 0.004, 8);
      kit.color(0x9ba0a5).cylinder([0, 0.04, 0], [0, 0.048, 0], 0.007, 0.007, 10);
    },
  };
}

export function fighterCockpit(spec: FighterCockpitSpec): CockpitLayout {
  const { colors, glare } = spec;
  const hud = spec.hud ? hudSurface(spec.id) : null;
  const surfaces = [...spec.panels.map(panelSurface), ...(hud === null ? [] : [hud])];
  const parts: PartSpec[] = [stickPart(spec), ...throttleParts(spec), ...pedalParts('', 0, -0.72, -0.98, { pedal: 0x3a3d40, arm: 0x26282a }), gearHandle(colors)];
  if (spec.flapDetents > 1) {
    parts.push(flapSwitch(spec));
  }
  return {
    aircraft: spec.id,
    description: spec.description,
    instrumentFit: spec.instrumentFit,
    cab: {
      band: spec.band,
      frameDepth: 0.03,
      floorY: spec.floorY,
      floorInset: 0.9,
      roofY: 0.4,
      roofInset: 0.6,
      openRoof: true,
      headFrame: spec.framelessCanopy !== true,
      colors: { wall: colors.tub, frame: colors.frame, roof: colors.tub, floor: colors.floor, aft: colors.tub },
    },
    build: (kit) => {
      // Panel boards and bezels.
      for (const p of spec.panels) {
        if (p.board) board(kit, p.facet, colors.panel, 0.03);
        for (const d of p.displays) {
          if (d.shape === 'circle') dialBezel(kit, p.facet, d.u, d.v, d.width, 0x1d1f21);
          else displayBezel(kit, p.facet, d.u, d.v, d.width, (d.width * d.px[1]) / d.px[0], 0.016, 0x1d1f21);
        }
      }
      // Glareshield: the top, with its aft edge over the top of the main panel, and a short lip
      // that shades the displays without hiding them from the design eye.
      kit.color(colors.glare).box([-glare.halfWidth, glare.y - 0.03, glare.foreZ], [glare.halfWidth, glare.y, glare.aftZ]);
      kit.color(colors.glare).box([-glare.halfWidth, glare.y - 0.045, glare.aftZ - 0.02], [glare.halfWidth, glare.y - 0.02, glare.aftZ]);
      if (spec.hud) hudFrame(kit, spec.id, glare, colors, spec.upFrontPanel);
      // Side consoles.
      kit.color(colors.console).box([-0.44, -0.62, -0.5], [-0.28, -0.55, 0.4]);
      kit.color(colors.console).box([0.28, -0.62, -0.5], [0.44, -0.55, 0.4]);
      kit.color(colors.tub).box([-0.44, -1.0, -0.5], [-0.3, -0.62, 0.4]);
      kit.color(colors.tub).box([0.3, -1.0, -0.5], [0.44, -0.62, 0.4]);
      // Throttle quadrant on the left console.
      kit.color(colors.console).box([-0.4, -0.55, -0.16], [-0.31, -0.52, 0.06]);
      // Leg wells under the panel, the floor and the pedal shelf.
      kit.color(colors.tub).box([-0.3, -0.95, -1.05], [0.3, -0.6, -0.78]);
      kit.color(colors.floor).box([-0.3, -1.08, -1.05], [0.3, -1.04, 0.3]);
      ejectionSeat(kit, spec.seatReclineDeg, colors);
      spec.extra?.(kit);
    },
    surfaces,
    parts,
    labels: spec.labels,
    restLookPitch: spec.restLookPitchDeg * DEG,
    hmd: spec.hmd,
  };
}

/** A canopy bow: a tube along an arch from the left rail over the top to the right rail. */
export function canopyBow(kit: MeshKit, z: number, railY: number, halfWidth: number, topY: number, radius: number, color: number): void {
  const points: P3[] = [];
  for (let i = 0; i <= 12; i += 1) {
    const a = Math.PI * (i / 12);
    points.push([-Math.cos(a) * halfWidth, railY + Math.sin(a) * (topY - railY), z]);
  }
  kit.color(color);
  for (let i = 0; i < points.length - 1; i += 1) kit.cylinder(points[i], points[i + 1], radius, radius, 6);
}
