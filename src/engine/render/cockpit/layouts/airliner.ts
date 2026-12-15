/**
 * Pieces shared by the airliner flight decks (A320neo, 787-9, A350-900): the glareshield shelf,
 * the pedestal, and the moving levers, sidesticks and control columns. Everything is in the
 * cockpit frame (frames.ts): metres, x right, y up, z aft, origin at the left pilot's eye
 * station and height on the centreline.
 */
import type { MeshKit } from '../build/kit';
import { DEG, hexa, mirrorX, rotateMotion, translateMotion } from './common';
import { facetNormal, type ControlPositions, type Facet, type P3, type PartRole, type PartSpec } from './types';

/**
 * The glareshield top: from the windshield sill points (outboard to centre, left half) back to
 * the lip line at (lipY, lipZ), mirrored to the right.
 */
export function glareshieldShelf(kit: MeshKit, sill: readonly P3[], lipY: number, lipZ: number): void {
  for (let i = 0; i < sill.length - 1; i += 1) {
    const a = sill[i];
    const b = sill[i + 1];
    const la: P3 = [a[0], lipY, lipZ];
    const lb: P3 = [b[0], lipY, lipZ];
    kit.quad(a, b, lb, la);
    kit.quad(mirrorX(b), mirrorX(a), mirrorX(la), mirrorX(lb));
  }
  const last = sill[sill.length - 1];
  kit.quad(last, mirrorX(last), [-last[0], lipY, lipZ], [last[0], lipY, lipZ]);
}

/** A box standing proud of a facet (a control panel such as the FCU or MCP): w x h, `depth` deep. */
export function panelBox(kit: MeshKit, facet: Facet, u: number, v: number, w: number, h: number, depth: number, color: number): void {
  kit.onFacet(facet, u, v, 0, () => kit.color(color).box([-w / 2, -h / 2, 0], [w / 2, h / 2, depth]));
}

/** A dark readout window (unlit: the autoflight panels are not simulated) on a facet, `w` x `h`, standing `standOff` proud. */
export function darkWindow(kit: MeshKit, facet: Facet, u: number, v: number, w: number, h: number, standOff: number): void {
  kit.onFacet(facet, u, v, 0, () => kit.color(0x050607).box([-w / 2, -h / 2, standOff], [w / 2, h / 2, standOff + 0.002]));
}

/** A knob on a facet. */
export function knobOn(kit: MeshKit, facet: Facet, u: number, v: number, radius: number, standOff: number, color: number): void {
  kit.onFacet(facet, u, v, 0, () => kit.color(color).cylinder([0, 0, standOff], [0, 0, standOff + radius * 1.1], radius, radius * 0.85, 12));
}

/** A keypad of `cols` x `rows` keys centred on a facet point (MCDU / CDU keyboards). */
export function keypad(kit: MeshKit, facet: Facet, u: number, v: number, cols: number, rows: number, pitch: number, color: number): void {
  kit.onFacet(facet, u, v, 0, () => {
    kit.color(color);
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        const x = (c - (cols - 1) / 2) * pitch;
        const y = (r - (rows - 1) / 2) * pitch;
        kit.box([x - pitch * 0.36, y - pitch * 0.32, 0], [x + pitch * 0.36, y + pitch * 0.32, 0.005]);
      }
    }
  });
}

export interface PedestalShape {
  halfWidth: number;
  /** Top of the sloping forward face, where it meets the centre panel. */
  frontTop: readonly [y: number, z: number];
  /** Where the slope meets the flat top. */
  knee: readonly [y: number, z: number];
  aftZ: number;
  floorY: number;
}

/** The centre pedestal: a sloping forward face (MCDUs / CDUs) and a flat top (levers). */
export function pedestal(kit: MeshKit, shape: PedestalShape, color: number): void {
  const w = shape.halfWidth;
  const [fy, fz] = shape.frontTop;
  const [ky, kz] = shape.knee;
  kit.color(color);
  hexa(kit, [
    [-w, shape.floorY, fz],
    [w, shape.floorY, fz],
    [w, shape.floorY, kz],
    [-w, shape.floorY, kz],
    [-w, fy, fz],
    [w, fy, fz],
    [w, ky, kz],
    [-w, ky, kz],
  ]);
  kit.box([-w, shape.floorY, kz], [w, ky, shape.aftZ]);
}

/** Lever angle about the cockpit x axis: positive tips the top aft. */
export type LeverAngle = (c: ControlPositions) => number;

export interface LeverStyle {
  length: number;
  /** Knob: 'grip' (thrust lever handle), 'flap' (aerofoil-shaped flap handle), 'tee' (speedbrake T-handle). */
  knob: 'grip' | 'flap' | 'tee';
  shaftColor: number;
  knobColor: number;
  /** Width of a grip handle (two levers side by side carry one handle each). */
  width?: number;
}

/** A quadrant lever hinged at `pivot`, swinging fore and aft about the cockpit x axis. */
export function quadrantLever(id: string, role: PartRole, pivot: P3, angle: LeverAngle, style: LeverStyle): PartSpec {
  return {
    id,
    role,
    pivot,
    motions: [rotateMotion([1, 0, 0], angle)],
    build: (kit) => {
      const top = style.length;
      kit.color(style.shaftColor).box([-0.006, 0, -0.008], [0.006, top, 0.008]);
      kit.color(style.knobColor);
      if (style.knob === 'grip') {
        const w = style.width ?? 0.05;
        kit.box([-w / 2, top - 0.005, -0.018], [w / 2, top + 0.03, 0.022]);
      } else if (style.knob === 'flap') {
        // Aerofoil-section handle: profile in (y, z), chord fore and aft.
        kit.at([0, top, 0], () => kit.prism('x', [[0, -0.034], [0.016, -0.012], [0.008, 0.034], [-0.008, 0.002]], -0.03, 0.03));
      } else {
        kit.box([-0.035, top - 0.004, -0.01], [0.035, top + 0.014, 0.01]);
      }
    },
  };
}

/**
 * Landing gear lever on a panel facet: a wheel-shaped knob on a short arm that sits at the top of
 * its slot when the gear is selected up and at the bottom when it is selected down.
 */
export function gearLever(facet: Facet, u: number, v: number, slotHalf: number, colors: { arm: number; knob: number }): PartSpec {
  const n = facetNormal(facet);
  const centre: P3 = [
    facet.centre[0] + facet.right[0] * u + facet.up[0] * v,
    facet.centre[1] + facet.right[1] * u + facet.up[1] * v,
    facet.centre[2] + facet.right[2] * u + facet.up[2] * v,
  ];
  return {
    id: 'gearLever',
    role: 'gearLever',
    pivot: centre,
    motions: [translateMotion(facet.up, (c) => (c.gearDown ? -slotHalf : slotHalf))],
    build: (kit) => {
      const at = (d: number): P3 => [n[0] * d, n[1] * d, n[2] * d];
      kit.color(colors.arm).cylinder(at(0), at(0.07), 0.007, 0.007, 8);
      kit.color(colors.knob).cylinder(at(0.07), at(0.09), 0.026, 0.026, 18);
    },
  };
}

/** Airbus sidestick on its side console: back = top aft, right = top right. */
export function sidestick(id: string, pivot: P3, colors: { boot: number; grip: number; button: number }): PartSpec {
  return {
    id,
    role: 'pitchRoll',
    pivot,
    motions: [rotateMotion([1, 0, 0], (c) => c.pitch * 16 * DEG), rotateMotion([0, 0, 1], (c) => -c.roll * 20 * DEG)],
    build: (kit) => {
      kit.color(colors.boot).cylinder([0, -0.01, 0], [0, 0.05, 0], 0.045, 0.02, 12);
      kit.color(colors.grip).cylinder([0, 0.04, 0], [0, 0.17, -0.012], 0.018, 0.022, 12);
      kit.color(colors.grip).boxAt([0, 0.18, -0.01], [0.04, 0.03, 0.05]);
      kit.color(colors.button).cylinder([0, 0.193, -0.02], [0, 0.2, -0.02], 0.007, 0.007, 8);
    },
  };
}

export interface ColumnShape {
  /** Floor pivot of the column. */
  pivot: P3;
  /** Column length from the pivot to the wheel hub. */
  length: number;
  /** Column lean aft of vertical, degrees. */
  leanDeg: number;
  colors: { column: number; wheel: number; grip: number };
}

/**
 * Boeing control column and wheel: the column swings fore and aft about its floor pivot with
 * pitch (pull = aft), the wheel turns on the column top with roll (right = clockwise as seen by
 * the pilot). Two parts: the column, and the wheel riding on it.
 */
export function columnAndWheel(prefix: string, shape: ColumnShape): PartSpec[] {
  const lean = shape.leanDeg * DEG;
  const pitch = rotateMotion([1, 0, 0], (c) => lean + c.pitch * 9 * DEG);
  return [
    {
      id: `${prefix}Column`,
      role: 'pitchRoll',
      pivot: shape.pivot,
      motions: [pitch],
      build: (kit) => {
        kit.color(shape.colors.column).box([-0.035, 0, -0.03], [0.035, shape.length - 0.03, 0.03]);
        kit.color(shape.colors.column).box([-0.05, 0, -0.06], [0.05, 0.08, 0.06]);
      },
    },
    {
      id: `${prefix}Wheel`,
      role: 'pitchRoll',
      pivot: shape.pivot,
      motions: [pitch, translateMotion([0, 1, 0], () => shape.length), rotateMotion([0, 0, 1], (c) => -c.roll * 60 * DEG)],
      build: (kit) => {
        const { wheel, grip } = shape.colors;
        // Hub, the cross bar and the two horns (the 787's open-topped "ram's horn" wheel).
        kit.color(wheel).boxAt([0, -0.01, 0.04], [0.07, 0.07, 0.06]);
        kit.color(wheel).box([-0.17, -0.025, 0.05], [0.17, 0.01, 0.075]);
        for (const side of [-1, 1]) {
          kit.color(grip).box(side < 0 ? [-0.2, -0.05, 0.045] : [0.165, -0.05, 0.045], side < 0 ? [-0.165, 0.12, 0.08] : [0.2, 0.12, 0.08]);
          kit.color(wheel).box(side < 0 ? [-0.2, 0.1, 0.045] : [0.13, 0.1, 0.045], side < 0 ? [-0.13, 0.125, 0.08] : [0.2, 0.125, 0.08]);
        }
      },
    },
  ];
}
