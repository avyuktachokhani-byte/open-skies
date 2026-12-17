/**
 * F-35A Lightning II exterior.
 *
 * Geometry sources:
 *  - src/sim/aircraft/data/f35a.ts: span 10.7 m, length 15.7 m, height 4.38 m, wing area
 *    42.7 m2, and the hull, gear, eye, intake and nozzle points (ESTIMATES measured from a CC0
 *    artist's model where no drawing gives them).
 *  - Public descriptions of the flight controls: leading-edge flaps, one flaperon per side on
 *    the trailing edge (the F-35A has no separate ailerons: those are on the F-35C's folding
 *    outer wing), all-moving horizontal tails, twin canted rudders on the canted vertical tails;
 *    no speedbrake panel: the rudders flare (toe out, an ESTIMATE of the direction) with the
 *    flaperons to add drag. Travel limits here are ESTIMATES (no public flight-control drawing).
 * Shape traced by eye from the three-view: diamond-planform wing with the forward-swept
 * trailing edge, a deep and wide chined forebody (blunt in side view, not a needle), side intakes
 * with the diverterless (DSI) bumps, a tall one-piece forward-hinged canopy that stands above the
 * spine, canted twin tails and a single F135 nozzle with serrated petals. The forebody depths,
 * widths and canopy heights are ESTIMATES by eye (no dimensioned drawing).
 * Simplifications: no antennas, lights, EOTS window, gun fairing or weapon-bay doors (closed
 * bays are the outer mould line); one shade of grey with lighter edges.
 */

import { DEG, type V3 } from '../lib/vec';
import { FIGHTER_PALETTE } from '../lib/materials';
import { AircraftBuild } from './common';
import {
  allMoving,
  bodyHalfWidthAt,
  bodyShape,
  bodyStations,
  buildBody,
  buildDuct,
  buildNozzle,
  buildWing,
  canopyGlass,
  type CanopyRow,
  type DuctRing,
  ductShape,
  ejectionSeat,
  FighterFrame,
  fighterLeg,
  finStations,
  fitDoor,
  paintByFacing,
  stowedDoor,
  stowInside,
  stowNote,
} from './fighter';
import { mirrorParts } from './parts/fuselage';
import { buildSurface } from './parts/surface';

export function buildF35a(): AircraftBuild {
  const b = new AircraftBuild('f35a', FIGHTER_PALETTE);
  const f = new FighterFrame(b);
  const upper = 'stealthGrey';
  const lower = 'stealthEdge';

  // ---------------------------------------------------------------- fuselage (chined forebody, wide flat body)
  const body = bodyShape(f, [
    { st: 0.015, top: 1.82, bottom: 1.78, hw: 0.01, mid: 1.8 },
    { st: 0.8, top: 2.1, bottom: 1.5, hw: 0.44, mid: 1.78, nTop: 2, nBottom: 1.5 },
    { st: 1.4, top: 2.3, bottom: 1.4, hw: 0.6, mid: 1.8, nTop: 2.1, nBottom: 1.5 },
    { st: 2.0, top: 2.46, bottom: 1.32, hw: 0.74, mid: 1.84, nTop: 2.2, nBottom: 1.6 },
    { st: 3.2, top: 2.62, bottom: 1.2, hw: 0.98, mid: 1.93, nTop: 2.5, nBottom: 1.9 },
    { st: 4.5, top: 2.74, bottom: 1.12, hw: 1.24, mid: 2.0, nTop: 2.6, nBottom: 2.4 },
    { st: 6.0, top: 2.86, bottom: 1.06, hw: 1.44, mid: 2.05, nTop: 2.4, nBottom: 3 },
    { st: 8.0, top: 2.9, bottom: 1.06, hw: 1.52, mid: 2.05, nTop: 2.2, nBottom: 3.6 },
    { st: 10.0, top: 2.84, bottom: 1.1, hw: 1.5, mid: 2.07, nTop: 2.2, nBottom: 3.6 },
    { st: 11.5, top: 2.74, bottom: 1.24, hw: 1.3, mid: 2.07, nTop: 2.4, nBottom: 3.2 },
    { st: 12.6, top: 2.56, bottom: 1.38, hw: 0.98, mid: 2.0, nTop: 2.4, nBottom: 2.8 },
    { st: 13.3, top: 2.44, bottom: 1.44, hw: 0.7, mid: 1.95, nTop: 2.2, nBottom: 2.4 },
  ]);
  const paint = (_st: number, theta: number): string => (Math.abs(Math.cos(theta)) > 0.96 ? lower : Math.sin(theta) > 0 ? upper : lower);
  b.fixed(buildBody(f, body, bodyStations(0.015, 13.3, 60, [1.4, 2.0, 3.2, 4.5, 6.0, 8.0, 10.0, 11.5]), 44, paint, { tail: 'engineFace' }), 30);

  // Side intakes behind the DSI bumps: trapezoidal mouths with the top edge forward.
  const ductRings: DuctRing[] = [
    { st: 4.3, x: 1.36, h: 1.92, hw: 0.3, hh: 0.42, n: 4, rake: -0.6, sweep: 0.35 },
    { st: 5.2, x: 1.3, h: 1.92, hw: 0.32, hh: 0.44, n: 3.6 },
    { st: 6.8, x: 1.1, h: 1.95, hw: 0.32, hh: 0.42, n: 3.2 },
    { st: 8.6, x: 0.9, h: 2.0, hw: 0.3, hh: 0.4, n: 3 },
  ];
  const ductL = buildDuct(f, ductRings, { lip: 0.08, depth: 1.3, outer: upper, lipMaterial: lower, inner: 'ductWhite', face: 'engineFace', segments: 28 });
  b.fixed(ductL, 40);
  b.fixed(mirrorParts(ductL), 40);
  // DSI bump: the smooth hump on the fuselage side ahead of each intake.
  const bump = bodyShape(f, [
    { st: 3.5, top: 1.98, bottom: 1.88, hw: 0.02, x: 1.1, mid: 1.93 },
    { st: 4.1, top: 2.16, bottom: 1.66, hw: 0.17, x: 1.2, mid: 1.92, nTop: 2, nBottom: 2 },
    { st: 4.6, top: 2.16, bottom: 1.68, hw: 0.12, x: 1.24, mid: 1.92, nTop: 2, nBottom: 2 },
    { st: 5.0, top: 2.04, bottom: 1.8, hw: 0.02, x: 1.24, mid: 1.92 },
  ]);
  const bumpParts = buildBody(f, bump, bodyStations(3.5, 5.0, 10), 16, () => upper);
  b.fixed(bumpParts, 50);
  b.fixed(mirrorParts(bumpParts), 50);

  // ---------------------------------------------------------------- canopy (one piece, hinged at the front)
  const sillOf = (st: number, sill: number): number => bodyHalfWidthAt(body, f.z(st), f.y(st, sill)) - 0.005;
  const canopyRows: CanopyRow[] = [
    [1.95, 2.44, 2.46],
    [2.3, 2.49, 2.86],
    [2.9, 2.55, 3.15],
    [3.6, 2.62, 3.25],
    [4.3, 2.68, 3.2],
    [4.9, 2.74, 3.07],
    [5.3, 2.78, 2.96],
  ].map(([st, sill, top]) => ({ st, sill, top, hw: Math.max(sillOf(st, sill), 0.05), n: 2.3 }));
  b.setCanopy('canopy', f.p(1.97, 0, 2.45), [1, 0, 0], 30, new Map([['canopyGold', canopyGlass(f, canopyRows, 0, 18)]]));
  b.fixed({ seatDark: ejectionSeat(f, 3.2, 2.81, 15) }, 40);
  // The hump behind the canopy (fuel and the engine above the weapon bays).
  const spine = bodyShape(f, [
    { st: 5.1, top: 2.94, bottom: 2.62, hw: 0.04, mid: 2.8 },
    { st: 6.3, top: 3.12, bottom: 2.6, hw: 0.64, nTop: 2.4, nBottom: 2 },
    { st: 9.5, top: 3.05, bottom: 2.6, hw: 0.8, nTop: 2.6, nBottom: 2 },
    { st: 12.0, top: 2.8, bottom: 2.5, hw: 0.6, nTop: 2.4, nBottom: 2 },
    { st: 13.2, top: 2.5, bottom: 2.38, hw: 0.2, nTop: 2, nBottom: 2 },
  ]);
  b.fixed(buildBody(f, spine, bodyStations(5.1, 13.2, 20), 18, () => upper), 35);

  // ---------------------------------------------------------------- wing (diamond planform)
  const tip = 5.35;
  const le = (y: number): number => 7.6 + (y - 1.8) * Math.tan(34 * DEG);
  const te = (y: number): number => 12.5 + ((y - 1.8) * (11.4 - 12.5)) / (tip - 1.8);
  const wingRows = [
    { y: 0.9, le: 6.2, chord: 12.95 - 6.2, h: 2.1, tc: 0.03 },
    { y: 1.8, le: le(1.8), chord: te(1.8) - le(1.8), h: 2.06, tc: 0.05 },
    { y: tip, le: le(tip), chord: te(tip) - le(tip), h: 2.0, tc: 0.04 },
  ];
  const wing = buildWing(f, wingRows, upper, [
    { node: 'lef_l', edge: 'leading', from: 1.85, to: tip - 0.05, hinge: 0.15 },
    { node: 'flaperon_l', from: 1.9, to: tip - 0.15, hinge: 0.77 },
  ]);
  b.fixed(paintByFacing(wing.fixed, upper, lower), 50);
  b.fixed(paintByFacing(mirrorParts(wing.fixed), upper, lower), 50);
  for (const d of wing.devices) {
    const parts = paintByFacing(d.parts, upper, lower);
    if (d.node.startsWith('lef')) b.surfacePair({ ...d, parts }, -3, 30, { lef: 1 });
    else b.surfacePair({ ...d, parts }, -30, 30, { roll: 25, flap: 1 });
  }

  // ---------------------------------------------------------------- horizontal tails
  const stab = buildWing(
    f,
    [
      { y: 1.25, le: 12.45, chord: 3.15, h: 2.02, tc: 0.04 },
      { y: 3.43, le: 14.25, chord: 1.45, h: 2.0, tc: 0.035 },
    ],
    upper,
  );
  const spindleIn = f.p(13.9, 1.25, 2.02);
  const spindleOut = f.p(13.9, 2.4, 2.01);
  b.surfacePair(
    allMoving('stabilator_l', { ...stab, fixed: paintByFacing(stab.fixed, upper, lower) }, spindleIn, [
      spindleIn[0] - spindleOut[0],
      spindleIn[1] - spindleOut[1],
      spindleIn[2] - spindleOut[2],
    ]),
    -25,
    25,
    { pitch: -25, roll: 6 },
  );

  // ---------------------------------------------------------------- canted vertical tails with rudders
  const fin = buildSurface({
    stations: finStations(f, { x: 1.24, rootSt: 11.55, rootH: 2.38, rootChord: 3.05, tipSt: 13.55, tipH: 4.38, tipChord: 1.2, cantDeg: 25, tc: 0.045 }),
    material: upper,
    devices: [{ node: 'rudder_l', from: 0.1, to: 1.95, hinge: 0.72, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.fixed(mirrorParts(fin.fixed), 50);
  // No speedbrake panel: both rudders flare outward together for drag.
  b.surfacePair(fin.devices[0], -30, 30, { yaw: 30, speedbrake: -25 });

  // ---------------------------------------------------------------- nozzle (F135, serrated petals)
  b.fixed(
    buildNozzle(f, {
      engine: 0,
      shroudSt: 12.95,
      hingeSt: 13.4,
      shroudRadius: 0.66,
      hingeRadius: 0.6,
      exitRadius: 0.52,
      petals: 14,
      serration: 0.1,
      degPerUnit: 11,
      restOpening: 0.15,
      shroudMaterial: 'nozzleMetal',
      flameLength: 6.0,
    }),
    40,
  );

  // ---------------------------------------------------------------- landing gear
  // Each leg stows where the search finds it inside the fuselage and intake ducts, near the drawn
  // bay: nose forward, mains forward and inboard into the fuselage.
  const bodies = [body, ductShape(f, ductRings), ductShape(f, ductRings.map((r) => ({ ...r, x: -r.x })))];
  const noseSpec = { pivot: f.p(3.8, 0, 1.33), contact: b.gearContact('nose'), wheelRadius: 0.25, wheelWidth: 0.16, wheels: 1 as const, strutRadius: 0.07 };
  const nose = stowInside(f, bodies, noseSpec, f.p(2.6, 0, 1.5), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('f35a', 'nose', nose)}\n`);
  fighterLeg(b, 'nose', { ...noseSpec, pivot: nose.pivot, axis: nose.axis, angleDeg: nose.angleDeg }, fitDoor((st) => stowedDoor(body, st), nose, noseSpec.contact), lower);
  const leg = { contact: b.gearContact('mainL'), wheelRadius: 0.37, wheelWidth: 0.22, wheels: 1 as const, strutRadius: 0.095 };
  const mainSpec = { ...leg, pivot: f.p(9.0, 1.45, 1.6) };
  const main = stowInside(f, bodies, mainSpec, f.p(8.2, 0.95, 1.35), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('f35a', 'main', main)}\n`);
  const doorL = fitDoor((st) => stowedDoor(body, st), main, leg.contact);
  fighterLeg(b, 'mainL', { ...mainSpec, pivot: main.pivot, axis: main.axis, angleDeg: main.angleDeg }, doorL, lower);
  const mirror = (v: V3): V3 => [-v[0], v[1], v[2]];
  fighterLeg(
    b,
    'mainR',
    { ...leg, contact: b.gearContact('mainR'), pivot: mirror(main.pivot), axis: [main.axis[0], -main.axis[1], -main.axis[2]], angleDeg: main.angleDeg },
    doorL.mirrored(),
    lower,
  );
  return b;
}
