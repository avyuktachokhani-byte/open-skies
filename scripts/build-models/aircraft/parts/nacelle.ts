/** Turbofan nacelle (surface of revolution) and its pylon. */

import { revolve } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { mergeParts } from './fuselage';
import { buildSurface } from './surface';

export interface TurbofanSpec {
  /** Centre of the intake lip plane. */
  intake: V3;
  /** Maximum outer radius of the fan cowl. */
  maxRadius: number;
  /** Length of the fan cowl, lip to fan-nozzle exit. */
  cowlLength: number;
  /** Length of the exposed core cowl aft of the fan nozzle. */
  coreLength: number;
  /** Length of the exhaust plug aft of the core nozzle. */
  plugLength: number;
  segments?: number;
}

/**
 * High-bypass turbofan nacelle: bare-metal inlet lip, intake duct down to a dark fan disc with
 * a spinner, fan cowl, fan nozzle, core cowl and exhaust plug. Chevrons, strakes, thrust
 * reverser lines and individual fan blades are not modelled.
 */
export function buildTurbofan(spec: TurbofanSpec): Map<string, Soup> {
  const R = spec.maxRadius;
  const L = spec.cowlLength;
  const seg = spec.segments ?? 28;
  const axis: V3 = [0, 0, -1];
  const rev = (profile: [number, number][]): Soup => revolve(profile, spec.intake, axis, seg, Math.PI * 2, 0, [0, 1, 0]);
  const out = new Map<string, Soup>();
  const fanStation = 0.22 * L;
  // Inlet lip: duct side (travelling forward) round the highlight to the outer skin.
  mergeParts(out, {
    metal: rev([
      [0.07 * L, 0.775 * R],
      [0.03 * L, 0.785 * R],
      [0.008 * L, 0.81 * R],
      [0, 0.845 * R],
      [0.008 * L, 0.885 * R],
      [0.03 * L, 0.925 * R],
      [0.07 * L, 0.955 * R],
    ]),
  });
  mergeParts(out, {
    paintWhite: rev([
      [0.07 * L, 0.955 * R],
      [0.16 * L, 0.985 * R],
      [0.3 * L, R],
      [0.45 * L, R],
      [0.62 * L, 0.975 * R],
      [0.8 * L, 0.915 * R],
      [0.92 * L, 0.85 * R],
      [L, 0.795 * R],
    ]),
  });
  mergeParts(out, {
    paintGrey: rev([
      [fanStation, 0.8 * R],
      [0.14 * L, 0.785 * R],
      [0.07 * L, 0.775 * R],
    ]),
  });
  // Fan disc and spinner (facing forward), fan nozzle and core nozzle (facing aft).
  mergeParts(out, {
    darkMetal: rev([
      [fanStation, 0.25 * R],
      [fanStation, 0.8 * R],
    ])
      .append(
        rev([
          [L, 0.795 * R],
          [L, 0.5 * R],
        ]),
      )
      .append(
        rev([
          [L + spec.coreLength, 0.3 * R],
          [L + spec.coreLength, 0.2 * R],
        ]),
      )
      .append(
        rev([
          [L + spec.coreLength, 0.2 * R],
          [L + spec.coreLength + spec.plugLength * 0.5, 0.13 * R],
          [L + spec.coreLength + spec.plugLength, 0],
        ]),
      ),
  });
  mergeParts(out, {
    paintGrey: rev([
      [fanStation - 0.3 * R, 0],
      [fanStation - 0.2 * R, 0.1 * R],
      [fanStation - 0.08 * R, 0.19 * R],
      [fanStation, 0.25 * R],
    ]),
  });
  mergeParts(out, {
    metal: rev([
      [L, 0.5 * R],
      [L + spec.coreLength * 0.5, 0.42 * R],
      [L + spec.coreLength, 0.3 * R],
    ]),
  });
  return out;
}

export interface PylonSpec {
  /** Lower station (inside the nacelle crown): leading-edge point and chord. */
  lowerLe: V3;
  lowerChord: number;
  /** Upper station (inside the wing): leading-edge point and chord. */
  upperLe: V3;
  upperChord: number;
  /** Thickness / chord. */
  tc: number;
  material: string;
}

/** Engine pylon: a thin symmetric section lofted from the nacelle crown up into the wing. */
export function buildPylon(spec: PylonSpec): Map<string, Soup> {
  return buildSurface({
    stations: [
      { s: 0, le: spec.lowerLe, chord: spec.lowerChord, tc: spec.tc, up: [-1, 0, 0] },
      { s: 1, le: spec.upperLe, chord: spec.upperChord, tc: spec.tc, up: [-1, 0, 0] },
    ],
    material: spec.material,
  }).fixed;
}
