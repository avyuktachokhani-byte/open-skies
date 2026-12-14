/** Landing-gear legs: struts, bogies and wheels. Wheel axles run along X (lateral). */

import { cylinder, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, lerp, type V3 } from '../../lib/vec';
import { mergeParts } from './fuselage';

/** One wheel: dark tyre with a lighter hub on both faces. */
export function buildWheel(centre: V3, radius: number, width: number, segments = 18): Map<string, Soup> {
  const h = width / 2;
  const origin: V3 = [centre[0] - h, centre[1], centre[2]];
  const tyre = revolve(
    [
      [0, 0.58 * radius],
      [0.04 * width, 0.8 * radius],
      [0.2 * width, 0.96 * radius],
      [0.4 * width, radius],
      [0.6 * width, radius],
      [0.8 * width, 0.96 * radius],
      [0.96 * width, 0.8 * radius],
      [width, 0.58 * radius],
    ],
    origin,
    [1, 0, 0],
    segments,
  );
  const hub = revolve(
    [
      [0.06 * width, 0],
      [0.1 * width, 0.4 * radius],
      [0, 0.58 * radius],
    ],
    origin,
    [1, 0, 0],
    segments,
  ).append(
    revolve(
      [
        [width, 0.58 * radius],
        [0.9 * width, 0.4 * radius],
        [0.94 * width, 0],
      ],
      origin,
      [1, 0, 0],
      segments,
    ),
  );
  return new Map([
    ['tyre', tyre],
    ['strut', hub],
  ]);
}

export interface GearLegSpec {
  /** Retraction hinge (node origin), at the top of the leg. */
  pivot: V3;
  /** Tyre contact point at full strut extension (centre of the wheel group). */
  contact: V3;
  wheelRadius: number;
  wheelWidth: number;
  /** 1 = single wheel, 2 = twin, 4 = four-wheel bogie. */
  wheels: 1 | 2 | 4;
  /** Lateral distance between twin wheel centres. */
  twinSpacing?: number;
  /** Fore-aft distance between bogie axles. */
  bogieSpacing?: number;
  strutRadius: number;
  /** Optional brace from the lower strut up to this point (must move with the leg). */
  braceTo?: V3;
}

/** Oleo leg with axle(s), bogie beam and wheels, in absolute coordinates. */
export function buildGearLeg(spec: GearLegSpec): Map<string, Soup> {
  const out = new Map<string, Soup>();
  const axle: V3 = [spec.contact[0], spec.contact[1] + spec.wheelRadius, spec.contact[2]];
  // A single wheel sits in a fork: the strut stops above the tyre and two arms reach the axle.
  const strutEnd: V3 = spec.wheels === 1 ? add(axle, [0, spec.wheelRadius * 1.22, 0]) : axle;
  const knee = lerp(spec.pivot, strutEnd, 0.58);
  mergeParts(out, { paintWhite: cylinder(spec.pivot, knee, spec.strutRadius, { segments: 12 }) });
  mergeParts(out, { strut: cylinder(knee, strutEnd, spec.strutRadius * 0.62, { segments: 10 }) });
  if (spec.wheels === 1) {
    const side = spec.wheelWidth / 2 + spec.strutRadius * 0.9;
    const arm = spec.strutRadius * 0.5;
    const fork = new Soup();
    fork.append(cylinder(add(strutEnd, [side, 0, 0]), add(strutEnd, [-side, 0, 0]), arm, { segments: 8 }));
    fork.append(cylinder(add(strutEnd, [side, 0, 0]), add(axle, [side, 0, 0]), arm, { segments: 8 }));
    fork.append(cylinder(add(strutEnd, [-side, 0, 0]), add(axle, [-side, 0, 0]), arm, { segments: 8 }));
    fork.append(cylinder(add(axle, [side, 0, 0]), add(axle, [-side, 0, 0]), arm * 0.8, { segments: 8 }));
    mergeParts(out, { strut: fork });
  }
  if (spec.braceTo) {
    mergeParts(out, { paintWhite: cylinder(lerp(spec.pivot, strutEnd, 0.5), spec.braceTo, spec.strutRadius * 0.45, { segments: 8 }) });
  }
  const spacing = spec.twinSpacing ?? 0;
  const axleStations: number[] = spec.wheels === 4 ? [(spec.bogieSpacing ?? 0) / 2, -(spec.bogieSpacing ?? 0) / 2] : [0];
  if (spec.wheels === 4) {
    const half = (spec.bogieSpacing ?? 0) / 2 + spec.strutRadius * 0.5;
    mergeParts(out, {
      strut: tube(add(axle, [0, 0, half]), add(axle, [0, 0, -half]), spec.strutRadius * 0.7, spec.strutRadius * 0.7, {
        segments: 8,
      }),
    });
  }
  for (const dz of axleStations) {
    const c = add(axle, [0, 0, dz]);
    if (spec.wheels === 1) {
      mergeParts(out, buildWheel(c, spec.wheelRadius, spec.wheelWidth));
    } else {
      mergeParts(out, {
        strut: cylinder(add(c, [spacing / 2, 0, 0]), add(c, [-spacing / 2, 0, 0]), spec.strutRadius * 0.45, { segments: 8 }),
      });
      mergeParts(out, buildWheel(add(c, [spacing / 2, 0, 0]), spec.wheelRadius, spec.wheelWidth));
      mergeParts(out, buildWheel(add(c, [-spacing / 2, 0, 0]), spec.wheelRadius, spec.wheelWidth));
    }
  }
  return out;
}
