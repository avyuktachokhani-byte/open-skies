/**
 * Boeing 787-9 (GEnx-1B) exterior.
 *
 * Geometry sources:
 *  - Boeing, "787 Airplane Characteristics for Airport Planning" (D6-58333): overall length
 *    62.81 m, span 60.12 m, height 17.02 m, fuselage 5.77 m wide x 5.94 m high, tailplane
 *    span 19.8 m, door / gear / engine locations, ground clearances.
 *  - Wikipedia "Boeing 787 Dreamliner": 32.2 deg quarter-chord sweep, raked wingtips, GEnx fan
 *    2.82 m (111 in); tyres main 54x21.0R23, nose 40x16.0R16.
 *  - Planform chords (12.0 m on the centre line, 6.6 m at the trailing-edge kink, 2.5 m where
 *    the raked tip starts) are scaled from the ACAP plan view; they give ~345 m2 of trapezoid
 *    against the 360.5 m2 reference area.
 * The wing is drawn with a parabolic upward bend ("flex") that ends at the tip height of the
 * data file. Simplifications: no chevrons on the nacelles, four-pane windshield drawn as two
 * panes per side, no gear doors, no slats, no flaperon between the inboard and outboard flaps.
 * Not sourced, chosen so that the model is self-consistent: the belly-fairing width and shape
 * and the inboard flap chord (`fairingWidth`, `flapHinge`) are set so that the retracted main
 * gear - leg in the wing ahead of the flap, wheels in the fairing - is fully enclosed.
 */

import { buildAirliner } from './airliner';
import type { AircraftBuild } from './common';

export function buildB789(): AircraftBuild {
  return buildAirliner({
    id: 'b789',
    fuselage: {
      width: 5.77,
      height: 5.94,
      fairingDepth: 0.25,
      noseLength: 8.6,
      noseU: [0, 0.03, 0.1, 0.22, 0.4, 0.62, 0.82, 1],
      noseTop: [0, 0.1, 0.25, 0.46, 0.71, 0.89, 0.975, 1],
      noseBottom: [0, 0.17, 0.37, 0.59, 0.8, 0.93, 0.985, 1],
      noseWidth: [0, 0.17, 0.37, 0.6, 0.82, 0.945, 0.99, 1],
      tailStart: 44.0,
      tailEndRadius: 0.3,
      fairing: [18.3, 38.6],
      fairingWidth: 1.1,
    },
    cockpit: {
      panes: [
        [[2.0, 60], [2.95, 87], [4.25, 87], [3.05, 34]],
        [[3.15, 32], [4.35, 83], [5.75, 58], [5.15, 20]],
      ],
      mask: [],
    },
    cabinWindows: {
      from: 8.3,
      to: 53.5,
      pitch: 0.635,
      width: 0.28,
      height: 0.47,
      sill: 0.5,
      gaps: [
        [7.0, 9.4],
        [20.6, 22.4],
        [36.4, 38.0],
        [52.4, 54.5],
      ],
    },
    wing: {
      rootLeStation: 20.1,
      rootAboveKeel: 1.0,
      sweepLeDeg: 35.5,
      chordCl: 12.0,
      kinkY: 9.9,
      kinkChord: 6.6,
      tipY: 26.5,
      tipChord: 2.5,
      tipHeight: 2.35,
      flex: 0.5,
      tc: [0.14, 0.11, 0.095],
      tip: {
        rows: [
          [0.25, 0.25, 0.8, 0.2],
          [0.5, 0.5, 0.58, 0.44],
          [0.75, 0.75, 0.34, 0.7],
          [0.92, 0.92, 0.14, 0.9],
          [1, 1, 0, 1],
        ],
        span: 3.56,
        height: 0.731,
        endChord: 0.35,
      },
      flapEndY: 19.8,
      flapHinge: [0.885, 0.74],
      aileron: [20.6, 25.6],
      spoiler: [10.3, 19.5],
    },
    tailplane: { rootLeStation: 53.4, rootHeight: 2.25, rootChord: 7.2, tipChord: 1.9, tipTeStation: 62.81 },
    fin: { rootLeStation: 51.3, rootChord: 8.5, tipChord: 2.5 },
    engine: { cowlLength: 4.6, coreLength: 1.3, plugLength: 1.2 },
    gear: {
      nose: { wheelRadius: 0.51, wheelWidth: 0.4, twinSpacing: 0.78, pivotHeight: -1.55, retractDeg: 108 },
      main: { wheelRadius: 0.685, wheelWidth: 0.53, wheels: 4, twinSpacing: 1.52, bogieSpacing: 1.5, retractDeg: 85.5 },
    },
    ranges: { aileron: [-25, 25], elevator: [-30, 20], rudder: [-27, 27], spoiler: [0, 50] },
  });
}
