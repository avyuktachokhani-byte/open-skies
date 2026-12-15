/**
 * Shared pieces for the cockpit layouts: palette, airframe-drawing coordinates, and builders for
 * seats, yokes, sticks, pedals, levers and display bezels. Everything is in the cockpit frame
 * (frames.ts): metres, x right, y up, z aft, origin on the centreline at the eye station/height.
 */
import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS, bodyPoint } from '@/sim/aircraft/data';
import type { AircraftId, Vec3 } from '@/sim/types';
import type { MeshKit } from '../build/kit';
import { bodyPointToCockpit } from '../frames';
import { makeFacet, type Facet, type FaceSpec, type InstrumentRole, type Motion, type P3, type PartSpec } from './types';

export const DEG = Math.PI / 180;

/**
 * A point given the way airframe drawings give it (station aft of the nose tip, lateral offset
 * positive right, height above the ground when parked) in the cockpit frame of `id`.
 */
export function drawingPoint(id: AircraftId, stationM: number, yM: number, heightM: number): P3 {
  const body = bodyPoint(AIRCRAFT_DIMENSIONS[id].stance, stationM, yM, heightM);
  return bodyPointToCockpit(AIRCRAFT_DATA[id].geometry.eye, body, [0, 0, 0]);
}

/** A body-frame point (e.g. a hull point from the aircraft data) in the cockpit frame of `id`. */
export function bodyToCockpit(id: AircraftId, body: Readonly<Vec3>): P3 {
  return bodyPointToCockpit(AIRCRAFT_DATA[id].geometry.eye, body, [0, 0, 0]);
}

/** The pilot's eye x (left seat) for a type. */
export function eyeX(id: AircraftId): number {
  return AIRCRAFT_DATA[id].geometry.eye[1];
}

export function mirrorX(p: P3): P3 {
  return [-p[0], p[1], p[2]];
}

/** A hexahedron from its 8 corners: bottom face a b c d, top face e f g h (same order). */
export function hexa(kit: MeshKit, corners: readonly P3[]): void {
  const [a, b, c, d, e, f, g, h] = corners;
  kit.quad(a, b, c, d);
  kit.quad(e, h, g, f);
  kit.quad(a, e, f, b);
  kit.quad(b, f, g, c);
  kit.quad(c, g, h, d);
  kit.quad(d, h, e, a);
}

/** A tapered slab (wing, stabiliser, glareshield...) between a root and a tip section. */
export function slab(
  kit: MeshKit,
  rootLE: P3,
  rootTE: P3,
  tipLE: P3,
  tipTE: P3,
  rootThickness: number,
  tipThickness: number,
): void {
  const up = (p: P3, t: number): P3 => [p[0], p[1] + t, p[2]];
  hexa(kit, [rootLE, rootTE, tipTE, tipLE, up(rootLE, rootThickness), up(rootTE, rootThickness * 0.6), up(tipTE, tipThickness * 0.6), up(tipLE, tipThickness)]);
}

export function rotateMotion(axis: P3, amount: Motion['amount']): Motion {
  return { type: 'rotate', axis, amount };
}

export function translateMotion(axis: P3, amount: Motion['amount']): Motion {
  return { type: 'translate', axis, amount };
}

/** Lever angle for a detent index, spread evenly over `travelDeg`. */
export function detentAngle(index: number, detents: number, travelDeg: number): number {
  return detents <= 1 ? 0 : (Math.min(Math.max(index, 0), detents - 1) / (detents - 1)) * travelDeg * DEG;
}

// ---------------------------------------------------------------------------------------------
// Instrument faces
// ---------------------------------------------------------------------------------------------

/**
 * A face on a facet whose pixel rectangle is (x, y, w, h) on the surface canvas.
 * @param size physical size on the panel, metres (width; height follows the pixel aspect).
 */
export function face(
  id: string,
  roles: readonly InstrumentRole[],
  rect: readonly [number, number, number, number],
  facet: Facet,
  u: number,
  v: number,
  width: number,
  shape: 'rect' | 'circle' = 'rect',
): FaceSpec {
  const height = (width * rect[3]) / rect[2];
  return { id, roles, rect, facet, u, v, width, height, shape };
}

// ---------------------------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------------------------

export interface SeatStyle {
  cushion: number;
  frame: number;
  width: number;
  /** Top of the seat cushion. */
  cushionY: number;
  /** Fore-aft position of the seat back's front face. */
  backZ: number;
  /** Top of the backrest (or headrest). */
  topY: number;
}

/** A seat: pan, backrest leaning back and a headrest, centred on x. */
export function seat(kit: MeshKit, x: number, style: SeatStyle): void {
  const w = style.width;
  kit.color(style.frame).boxAt([x, style.cushionY - 0.12, style.backZ - 0.2], [w * 0.8, 0.12, 0.36]);
  kit.color(style.cushion).box([x - w / 2, style.cushionY - 0.09, style.backZ - 0.46], [x + w / 2, style.cushionY, style.backZ]);
  const back = style.topY - style.cushionY;
  hexa(kit, [
    [x - w / 2, style.cushionY, style.backZ],
    [x + w / 2, style.cushionY, style.backZ],
    [x + w / 2, style.cushionY, style.backZ + 0.12],
    [x - w / 2, style.cushionY, style.backZ + 0.12],
    [x - w * 0.42, style.topY - 0.12, style.backZ + back * 0.18],
    [x + w * 0.42, style.topY - 0.12, style.backZ + back * 0.18],
    [x + w * 0.42, style.topY - 0.12, style.backZ + back * 0.18 + 0.11],
    [x - w * 0.42, style.topY - 0.12, style.backZ + back * 0.18 + 0.11],
  ]);
  kit.boxAt([x, style.topY - 0.05, style.backZ + back * 0.2 + 0.06], [w * 0.5, 0.14, 0.1]);
}

/** Rudder pedal: a plate on an arm, hinged at the arm's top. Geometry relative to the pivot. */
export function pedalGeometry(kit: MeshKit, color: number, armColor: number, length = 0.2): void {
  kit.color(armColor).cylinder([0, 0, 0], [0, -length, 0.04], 0.012, 0.012, 8);
  kit.color(color);
  hexa(kit, [
    [-0.045, -length - 0.06, 0.02],
    [0.045, -length - 0.06, 0.02],
    [0.045, -length - 0.06, 0.05],
    [-0.045, -length - 0.06, 0.05],
    [-0.04, -length + 0.07, 0.07],
    [0.04, -length + 0.07, 0.07],
    [0.04, -length + 0.07, 0.1],
    [-0.04, -length + 0.07, 0.1],
  ]);
}

/** Pedals for one seat: left and right pedal parts that move fore and aft with the rudder. */
export function pedalParts(prefix: string, seatX: number, pivotY: number, pivotZ: number, colors: { pedal: number; arm: number }): PartSpec[] {
  const travel = 0.06;
  return [
    {
      id: `${prefix}PedalL`,
      role: 'pedals',
      pivot: [seatX - 0.11, pivotY, pivotZ],
      motions: [translateMotion([0, 0, 1], (c) => c.yaw * travel)],
      build: (kit) => pedalGeometry(kit, colors.pedal, colors.arm),
    },
    {
      id: `${prefix}PedalR`,
      role: 'pedals',
      pivot: [seatX + 0.11, pivotY, pivotZ],
      motions: [translateMotion([0, 0, 1], (c) => -c.yaw * travel)],
      build: (kit) => pedalGeometry(kit, colors.pedal, colors.arm),
    },
  ];
}

/** A lever knob (sphere-ish) at a point. */
export function knob(kit: MeshKit, centre: P3, radius: number, color: number): void {
  kit.color(color).cylinder([centre[0], centre[1] - radius, centre[2]], [centre[0], centre[1] + radius, centre[2]], radius, radius * 0.7, 12);
}

/**
 * Rectangular display bezel around a face on a facet: frame `border` wide, `depth` deep, plus a
 * dark backing plate. Width/height are the visible screen size.
 */
export function displayBezel(kit: MeshKit, facet: Facet, u: number, v: number, width: number, height: number, border: number, color: number): void {
  kit.onFacet(facet, u, v, 0, () => {
    kit.color(0x050607).box([-width / 2, -height / 2, -0.01], [width / 2, height / 2, 0.0005]);
    kit.color(color).rectBezel(width, height, border, 0.012);
  });
}

/** Round instrument bezel for a dial face on a facet. */
export function dialBezel(kit: MeshKit, facet: Facet, u: number, v: number, diameter: number, color: number): void {
  kit.onFacet(facet, u, v, 0, () => {
    kit.color(0x060606).disc(diameter / 2 + 0.001, 28, 0.0005);
    kit.color(color).roundBezel(diameter / 2, diameter * 0.09, 0.012, 28);
  });
}

/** A panel facet whose u/v are measured from its centre. */
export { makeFacet };

/**
 * Lofts a surface through cross-sections that each have the same number of points (e.g. the
 * top of an engine cowling from the windshield to the spinner). Open at both ends.
 */
export function loft(kit: MeshKit, sections: readonly (readonly P3[])[]): void {
  for (let s = 0; s < sections.length - 1; s += 1) {
    const a = sections[s];
    const b = sections[s + 1];
    for (let i = 0; i < a.length - 1; i += 1) {
      kit.quad(a[i], a[i + 1], b[i + 1], b[i]);
    }
  }
}

/** Half-elliptical cross-section (crown at `topY`, sides down to `bottomY`) at station z. */
export function crownSection(z: number, halfWidth: number, topY: number, bottomY: number, points = 9): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < points; i += 1) {
    const a = Math.PI * (i / (points - 1));
    const x = -Math.cos(a) * halfWidth;
    const y = bottomY + Math.sin(a) * (topY - bottomY);
    out.push([x, y, z]);
  }
  return out;
}

/** Builds the panel board of a facet: a slab `depth` deep behind its face. */
export function board(kit: MeshKit, facet: Facet, color: number, depth = 0.03): void {
  kit.onFacet(facet, 0, 0, 0, () => {
    kit.color(color).box([-facet.width / 2, -facet.height / 2, -depth], [facet.width / 2, facet.height / 2, 0]);
  });
}
