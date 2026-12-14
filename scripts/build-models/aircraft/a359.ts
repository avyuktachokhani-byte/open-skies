/**
 * Airbus A350-900 (Trent XWB-84) exterior.
 *
 * Geometry sources:
 *  - Airbus, "A350 Aircraft Characteristics - Airport and Maintenance Planning": overall length
 *    66.80 m (fuselage 65.26 m), span 64.75 m, fuselage 5.96 m wide x 6.09 m high, tailplane
 *    span 18.79 m, door / gear / engine positions, ground clearances.
 *  - Wikipedia "Airbus A350": 31.9 deg sweep, curved blended winglets, Trent XWB fan 3.00 m
 *    (118 in); tyres main 1400x530R23, nose 1050x395R16.
 *  - Planform chords (13.2 m on the centre line, 7.4 m at the kink, 2.45 m at the winglet
 *    root) are scaled from the Airbus plan view.
 * The dark "mask" around the flight-deck windows is the type's standard paint feature, not an
 * operator marking. Simplifications: six-pane windshield drawn as three panes per side, no
 * gear doors, no slats.
 * Not sourced, chosen so that the model is self-consistent: the belly-fairing width and shape
 * and the inboard flap chord (`fairingWidth`, `flapHinge`) are set so that the retracted main
 * gear - leg in the wing ahead of the flap, wheels in the fairing - is fully enclosed.
 */

import { buildAirliner } from './airliner';
import type { AircraftBuild } from './common';

export function buildA359(): AircraftBuild {
  return buildAirliner({
    id: 'a359',
    fuselage: {
      width: 5.96,
      height: 6.09,
      fairingDepth: 0.3,
      noseLength: 8.2,
      noseU: [0, 0.03, 0.1, 0.22, 0.4, 0.62, 0.82, 1],
      noseTop: [0, 0.12, 0.28, 0.49, 0.73, 0.9, 0.975, 1],
      noseBottom: [0, 0.18, 0.39, 0.61, 0.81, 0.935, 0.985, 1],
      noseWidth: [0, 0.18, 0.39, 0.62, 0.83, 0.95, 0.99, 1],
      tailStart: 47.0,
      tailEndRadius: 0.3,
      fairing: [19.6, 41.6],
      fairingWidth: 1.25,
    },
    cockpit: {
      panes: [
        [[1.9, 58], [2.75, 86], [3.75, 86], [2.75, 36]],
        [[2.85, 34], [3.85, 80], [4.75, 62], [4.0, 24]],
        [[4.1, 24], [4.83, 60], [5.5, 54], [5.25, 24]],
      ],
      mask: [
        [[1.68, 54], [2.55, 90], [3.95, 90], [2.6, 29]],
        [[2.6, 29], [3.95, 90], [5.85, 60], [5.5, 19]],
      ],
    },
    cabinWindows: {
      from: 8.0,
      to: 57.0,
      pitch: 0.635,
      width: 0.25,
      height: 0.38,
      sill: 0.55,
      gaps: [
        [6.8, 8.9],
        [21.3, 23.0],
        [39.4, 41.0],
        [56.0, 58.0],
      ],
    },
    wing: {
      rootLeStation: 21.3,
      rootAboveKeel: 1.0,
      sweepLeDeg: 35,
      chordCl: 13.2,
      kinkY: 9.6,
      kinkChord: 7.4,
      tipY: 29.9,
      tipChord: 2.45,
      tipHeight: 0.75,
      flex: 0.3,
      tc: [0.14, 0.11, 0.095],
      tip: {
        rows: [
          [0.18, 0.03, 0.92, 0.13],
          [0.36, 0.11, 0.82, 0.28],
          [0.54, 0.25, 0.7, 0.45],
          [0.72, 0.46, 0.55, 0.63],
          [0.87, 0.71, 0.36, 0.81],
          [0.96, 0.9, 0.16, 0.93],
          [1, 1, 0, 1],
        ],
        span: 2.475,
        height: 1.406,
        endChord: 0.55,
      },
      flapEndY: 21.6,
      flapHinge: [0.9, 0.78],
      aileron: [22.2, 28.6],
      spoiler: [10.0, 21.2],
    },
    tailplane: { rootLeStation: 57.4, rootHeight: 1.95, rootChord: 7.3, tipChord: 2.3, tipTeStation: 66.8 },
    fin: { rootLeStation: 54.4, rootChord: 8.6, tipChord: 2.6 },
    engine: { cowlLength: 4.7, coreLength: 1.5, plugLength: 1.3 },
    gear: {
      nose: { wheelRadius: 0.525, wheelWidth: 0.395, twinSpacing: 0.8, pivotHeight: -1.85, retractDeg: 115 },
      main: { wheelRadius: 0.7, wheelWidth: 0.53, wheels: 4, twinSpacing: 1.735, bogieSpacing: 2.04, retractDeg: 89 },
    },
    ranges: { aileron: [-25, 25], elevator: [-30, 15], rudder: [-30, 30], spoiler: [0, 50] },
  });
}
