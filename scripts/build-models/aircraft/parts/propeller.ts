/** Propeller: spinner + twisted blades, built about a hub with the thrust axis along +Z. */

import { revolve } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, DEG, scale, sub, type V3 } from '../../lib/vec';
import { mergeParts } from './fuselage';
import { buildSurface, type SurfaceStation } from './surface';

export interface PropellerSpec {
  /** Hub centre (node origin), on the plane of rotation. */
  hub: V3;
  diameter: number;
  blades: number;
  /** Widest blade chord, m. */
  chord: number;
  spinnerRadius: number;
  /** Spinner length ahead of the plane of rotation. */
  spinnerLength: number;
  spinnerMaterial: string;
}

/**
 * Blades are pitched for a clockwise rotation seen from behind (positive right-handed
 * rotation about +Z), as on the Lycoming IO-360 and the Austro AE330.
 */
export function buildPropeller(spec: PropellerSpec): Map<string, Soup> {
  const R = spec.diameter / 2;
  const out = new Map<string, Soup>();
  // [r/R, chord factor, pitch deg from the plane of rotation, thickness ratio]
  const table: [number, number, number, number][] = [
    [0.12, 0.55, 62, 0.4],
    [0.25, 0.8, 48, 0.2],
    [0.45, 1.0, 34, 0.12],
    [0.7, 0.92, 23, 0.09],
    [0.9, 0.68, 17, 0.08],
    [0.975, 0.42, 15.5, 0.08],
    [1, 0.16, 15, 0.08],
  ];
  const up: V3 = [-1, 0, 0];
  const stations: SurfaceStation[] = table.map(([f, cf, pitch, tc]) => {
    const chord = cf * spec.chord;
    const tw = (90 - pitch) * DEG;
    const cAxis = sub(scale([0, 0, -1], Math.cos(tw)), scale(up, Math.sin(tw)));
    return { s: f * R, le: sub([0, f * R, 0], scale(cAxis, 0.38 * chord)), chord, tc, twistDeg: 90 - pitch, up, camber: 0.02 };
  });
  const blade = buildSurface({ stations, material: 'propBlade', chordGrid: [0, 0.03, 0.12, 0.3, 0.55, 0.8, 1] }).fixed;
  for (let b = 0; b < spec.blades; b++) {
    // Rest pose: one blade points straight down, where the data file puts the prop-arc hull point.
    const angle = Math.PI + (b / spec.blades) * Math.PI * 2;
    for (const [k, s] of blade) {
      mergeParts(out, { [k]: s.clone().rotate([0, 0, 1], angle).translate(spec.hub) });
    }
  }
  const r = spec.spinnerRadius;
  const len = spec.spinnerLength;
  const spinner = revolve(
    [
      [-len, 0],
      [-0.93 * len, 0.3 * r],
      [-0.75 * len, 0.58 * r],
      [-0.45 * len, 0.84 * r],
      [-0.15 * len, 0.97 * r],
      [0.12 * len, r],
      [0.3 * len, r],
      [0.3 * len, 0],
    ],
    add(spec.hub, [0, 0, 0]),
    [0, 0, -1],
    16,
  );
  mergeParts(out, { [spec.spinnerMaterial]: spinner });
  return out;
}
