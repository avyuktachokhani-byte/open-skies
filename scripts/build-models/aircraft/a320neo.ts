/**
 * Airbus A320neo (CFM LEAP-1A) exterior.
 *
 * Geometry sources:
 *  - Airbus, "A320 Aircraft Characteristics - Airport and Maintenance Planning" (three-view,
 *    ground clearances, door / gear / engine positions): overall length 37.57 m, span 35.80 m
 *    with sharklets, fuselage 3.95 m wide x 4.14 m high, tailplane span 12.45 m.
 *  - Wikipedia "Airbus A320 family" / "Airbus A320neo family": 25 deg quarter-chord sweep,
 *    sharklets 2.4 m tall, LEAP-1A fan 1.98 m (78 in).
 *  - Wing reference geometry (MAC 4.19 m with its leading edge 15.26 m aft of the nose, 5.1 deg
 *    dihedral, wing tip chord about 1.5 m at 17.05 m, trailing-edge kink at 6.4 m) is the
 *    commonly quoted A320 planform; chords were sized so the trapezoid area is ~122 m2.
 * Gear contact points, engine intake centres, nacelle radius, wing / tailplane / fin tips, nose
 * and tail points come from src/sim/aircraft/data/a320neo.ts.
 * Not sourced, chosen so that the model is self-consistent: the belly-fairing width and shape
 * and the inboard flap chord (`fairingWidth`, `flapHinge`) are set so that the retracted main
 * gear - leg in the wing ahead of the flap, wheels in the fairing - is fully enclosed.
 * Simplifications: no gear doors, no slats.
 */

import { buildAirliner } from './airliner';
import type { AircraftBuild } from './common';

export function buildA320neo(): AircraftBuild {
  return buildAirliner({
    id: 'a320neo',
    fuselage: {
      width: 3.95,
      height: 4.14,
      fairingDepth: 0.16,
      noseLength: 5.4,
      noseU: [0, 0.03, 0.1, 0.22, 0.4, 0.62, 0.82, 1],
      noseTop: [0, 0.14, 0.33, 0.56, 0.8, 0.93, 0.985, 1],
      noseBottom: [0, 0.2, 0.42, 0.64, 0.83, 0.94, 0.985, 1],
      noseWidth: [0, 0.2, 0.42, 0.65, 0.85, 0.955, 0.99, 1],
      tailStart: 25.6,
      tailEndRadius: 0.22,
      fairing: [10.9, 21.6],
      fairingWidth: 1.16,
    },
    cockpit: {
      panes: [
        [[1.42, 60], [2.05, 86], [2.75, 86], [2.02, 34]],
        [[2.08, 32], [2.82, 80], [3.5, 60], [2.95, 22]],
        [[3.02, 22], [3.56, 58], [4.05, 52], [3.85, 22]],
      ],
      mask: [],
    },
    cabinWindows: {
      from: 5.9,
      to: 30.6,
      pitch: 0.533,
      width: 0.24,
      height: 0.34,
      sill: 0.42,
      gaps: [
        [5.0, 6.6],
        [14.6, 15.3],
        [18.2, 18.9],
        [29.9, 31.5],
      ],
    },
    wing: {
      rootLeStation: 11.85,
      rootAboveKeel: 0.78,
      sweepLeDeg: 27.3,
      chordCl: 7.05,
      kinkY: 6.4,
      kinkChord: 3.82,
      tipY: 17.05,
      tipChord: 1.55,
      tipHeight: 0.665,
      flex: 0.15,
      tc: [0.152, 0.118, 0.108],
      tip: {
        rows: [
          [0.1, 0.02, 0.96, 0.06],
          [0.24, 0.09, 0.88, 0.17],
          [0.42, 0.25, 0.76, 0.34],
          [0.62, 0.5, 0.56, 0.56],
          [0.82, 0.77, 0.3, 0.8],
          [1, 1, 0, 1],
        ],
        span: 0.85,
        height: 2.43,
        endChord: 0.55,
      },
      flapEndY: 13.3,
      flapHinge: [0.837, 0.74],
      aileron: [13.6, 16.5],
      spoiler: [6.7, 13.1],
    },
    tailplane: { rootLeStation: 30.75, rootHeight: 1.55, rootChord: 4.3, tipChord: 1.35 },
    fin: { rootLeStation: 29.6, rootChord: 6.1, tipChord: 1.85 },
    engine: { cowlLength: 3.3, coreLength: 0.95, plugLength: 0.9 },
    gear: {
      // Tyres: nose 30x8.8R15 (0.76 m), main 46x17R20 (1.17 m) - Airbus A320 AC, section 2-4.
      nose: { wheelRadius: 0.38, wheelWidth: 0.22, twinSpacing: 0.5, pivotHeight: -1.05, retractDeg: 100 },
      main: { wheelRadius: 0.585, wheelWidth: 0.43, wheels: 2, twinSpacing: 0.93, bogieSpacing: 0, retractDeg: 83 },
    },
    ranges: { aileron: [-25, 25], elevator: [-30, 17], rudder: [-25, 25], spoiler: [0, 50] },
  });
}
