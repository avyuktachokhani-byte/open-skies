/**
 * F/A-18E Super Hornet exterior.
 *
 * Geometry sources:
 *  - src/sim/aircraft/data/fa18e.ts: span 13.62 m over the empty wingtip launch rails, length
 *    18.31 m, height 4.88 m, wing area 46.45 m2, and the hull, gear, eye, intake and nozzle
 *    points (ESTIMATES measured from a CC0 artist's model where no drawing gives them).
 *  - NAVAIR 01-F18AAA-1 (public description of the flight controls): leading-edge flaps
 *    -3..34 deg, trailing-edge flaps up to 45 deg (HALF 30 / FULL 45), ailerons +-25 deg with
 *    droop, all-moving stabilators with differential travel for roll, twin canted rudders
 *    +-30 deg, no dorsal speedbrake: the LEX spoilers on top of the leading-edge extensions
 *    open (60 deg is the visual travel used here, an ESTIMATE).
 * Shape traced by eye from the three-view: long leading-edge extensions (LEX) from the
 * windscreen to the wing root, rectangular (caret) intakes under the LEX, the two vertical
 * tails canted 20 deg outboard, two engines side by side, a wide, deep nose section and a canopy
 * that stands well above the forward fuselage (depths, widths and canopy heights are ESTIMATES
 * by eye; no dimensioned drawing).
 * Simplifications: no antennas, lights, refuelling probe door, launch bar detail or stores;
 * the wingtip launch rails are part of the airframe and stay empty (JETS.md).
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
  flatPlate,
  paintByFacing,
  stowedDoor,
  stowInside,
  stowNote,
  tipRail,
} from './fighter';
import { mirrorParts } from './parts/fuselage';
import { buildSurface } from './parts/surface';

export function buildFa18e(): AircraftBuild {
  const b = new AircraftBuild('fa18e', FIGHTER_PALETTE);
  const f = new FighterFrame(b);
  const upper = 'ghostDark';
  const lower = 'ghostLight';

  // ---------------------------------------------------------------- fuselage
  const body = bodyShape(f, [
    { st: 0.015, top: 1.62, bottom: 1.58, hw: 0.01, mid: 1.6 },
    { st: 0.6, top: 1.9, bottom: 1.38, hw: 0.27, nTop: 2, nBottom: 2 },
    { st: 1.6, top: 2.18, bottom: 1.27, hw: 0.47, nTop: 2.2, nBottom: 2.2 },
    { st: 3.0, top: 2.46, bottom: 1.23, hw: 0.6, mid: 1.88, nTop: 2.8, nBottom: 2.6 },
    { st: 4.4, top: 2.62, bottom: 1.23, hw: 0.66, mid: 1.93, nTop: 3.2, nBottom: 2.8 },
    { st: 6.0, top: 2.74, bottom: 1.26, hw: 0.7, mid: 2.0, nTop: 3.2, nBottom: 3 },
    { st: 7.5, top: 2.78, bottom: 1.3, hw: 0.78, mid: 2.05, nTop: 3, nBottom: 3.4 },
    { st: 9.0, top: 2.76, bottom: 1.35, hw: 0.86, mid: 2.1, nTop: 2.8, nBottom: 3.6 },
    { st: 11.0, top: 2.74, bottom: 1.35, hw: 1.0, mid: 2.1, nTop: 2.8, nBottom: 3.8 },
    { st: 13.0, top: 2.66, bottom: 1.4, hw: 1.05, mid: 2.05, nTop: 2.8, nBottom: 3.6 },
    { st: 15.0, top: 2.5, bottom: 1.45, hw: 1.0, mid: 2.0, nTop: 2.6, nBottom: 3.2 },
    { st: 16.5, top: 2.3, bottom: 1.42, hw: 0.95, mid: 1.9, nTop: 2.4, nBottom: 2.8 },
    { st: 16.95, top: 2.24, bottom: 1.4, hw: 0.94, mid: 1.85, nTop: 2.3, nBottom: 2.6 },
  ]);
  const paint = (st: number, theta: number): string => (st < 1.0 ? 'radome' : Math.sin(theta) > 0.15 ? upper : lower);
  b.fixed(buildBody(f, body, bodyStations(0.015, 16.95, 64, [3.0, 6.0, 9.0, 11.0, 13.0, 15.0]), 40, paint, { tail: 'engineFace' }), 35);

  // Caret intakes under the LEX: the outboard edge swept back, the top edge raked forward.
  const ductRings: DuctRing[] = [
    { st: 8.55, x: 1.02, h: 1.68, hw: 0.34, hh: 0.4, n: 5, rake: -0.35, sweep: 0.55 },
    { st: 9.4, x: 1.0, h: 1.68, hw: 0.36, hh: 0.41, n: 4.5 },
    { st: 10.8, x: 0.92, h: 1.7, hw: 0.36, hh: 0.4, n: 4 },
    { st: 12.6, x: 0.75, h: 1.75, hw: 0.32, hh: 0.36, n: 3.5 },
  ];
  const ductL = buildDuct(f, ductRings, { lip: 0.08, depth: 1.4, outer: lower, lipMaterial: lower, inner: 'ductWhite', face: 'engineFace', segments: 28 });
  b.fixed(ductL, 40);
  b.fixed(mirrorParts(ductL), 40);

  // ---------------------------------------------------------------- canopy (one piece, hinged aft, opens up)
  const sillOf = (st: number, sill: number): number => bodyHalfWidthAt(body, f.z(st), f.y(st, sill)) - 0.005;
  const canopyRows: CanopyRow[] = [
    [3.3, 2.52, 2.54],
    [3.6, 2.54, 2.86],
    [4.1, 2.57, 3.16],
    [4.9, 2.62, 3.35],
    [5.7, 2.67, 3.31],
    [6.2, 2.7, 3.15],
    [6.6, 2.74, 2.98],
  ].map(([st, sill, top]) => ({ st, sill, top, hw: Math.max(sillOf(st, sill), 0.05), n: 2.2 }));
  b.setCanopy('canopy', f.p(6.55, 0, 2.74), [-1, 0, 0], 40, new Map([['canopy', canopyGlass(f, canopyRows, 0, 18)]]));
  b.fixed({ seatDark: ejectionSeat(f, 4.9, 2.85, 18) }, 40);
  // Dorsal spine behind the canopy.
  const spine = bodyShape(f, [
    { st: 6.4, top: 2.82, bottom: 2.62, hw: 0.02, mid: 2.74 },
    { st: 7.4, top: 3.06, bottom: 2.6, hw: 0.32, nTop: 2.2, nBottom: 2 },
    { st: 10.5, top: 2.98, bottom: 2.6, hw: 0.34, nTop: 2.4, nBottom: 2 },
    { st: 13.5, top: 2.82, bottom: 2.55, hw: 0.3, nTop: 2.4, nBottom: 2 },
    { st: 15.2, top: 2.6, bottom: 2.45, hw: 0.08, nTop: 2, nBottom: 2 },
  ]);
  b.fixed(buildBody(f, spine, bodyStations(6.4, 15.2, 18), 16, () => upper), 35);

  // ---------------------------------------------------------------- wing with the leading-edge extensions
  const tip = 6.6;
  const teRoot = 13.9;
  const teTip = 12.95;
  const leAt = (y: number): number => 9.3 + ((y - 2.0) * (11.75 - 9.3)) / (tip - 2.0);
  const teAt = (y: number): number => teRoot + ((y - 2.0) * (teTip - teRoot)) / (tip - 2.0);
  const hAt = (y: number): number => 2.2 - (y - 2.0) * Math.tan(3 * DEG);
  const lex: [number, number][] = [
    [0, 2.2],
    [0.5, 2.7],
    [0.8, 4.0],
    [1.15, 5.5],
    [1.5, 7.0],
    [1.85, 8.5],
  ];
  const wingRows = [
    ...lex.map(([y, le]) => ({ y, le, chord: teRoot - le, h: 2.26, tc: 0.018 })),
    { y: 2.0, le: 9.3, chord: teRoot - 9.3, h: 2.22, tc: 0.05 },
    { y: tip, le: leAt(tip), chord: teAt(tip) - leAt(tip), h: hAt(tip), tc: 0.04 },
  ];
  const wing = buildWing(f, wingRows, upper, [
    { node: 'lef_l', edge: 'leading', from: 2.1, to: tip - 0.05, hinge: 0.16 },
    { node: 'flap_l', from: 2.15, to: 4.35, hinge: 0.72 },
    { node: 'aileron_l', from: 4.4, to: tip - 0.25, hinge: 0.74 },
  ]);
  b.fixed(paintByFacing(wing.fixed, upper, lower), 50);
  b.fixed(paintByFacing(mirrorParts(wing.fixed), upper, lower), 50);
  for (const d of wing.devices) {
    const parts = paintByFacing(d.parts, upper, lower);
    if (d.node.startsWith('lef')) b.surfacePair({ ...d, parts }, -3, 34, { lef: 1 });
    else if (d.node.startsWith('flap')) b.surfacePair({ ...d, parts }, -8, 45, { flap: 1, roll: 8 });
    else b.surfacePair({ ...d, parts }, -30, 45, { roll: 25, flap: 0.93 });
  }
  const rail = tipRail(f, tip + 0.13, hAt(tip), 10.9, 13.3, 0.13, 0.16);
  b.fixed({ [lower]: rail.clone().append(rail.mirrored()) }, 40);

  // LEX spoilers (the speedbrake): panels on top of each LEX, hinged at their front edge.
  const lexSpoiler = flatPlate(f, 7.0, 8.15, 0.82, 1.4, 2.29, 0.03);
  b.surfacePair({ node: 'lex_spoiler_l', parts: new Map([[upper, lexSpoiler]]), pivot: f.p(7.0, 1.1, 2.3), axis: [1, 0, 0] }, 0, 60, {
    speedbrake: 60,
  });

  // ---------------------------------------------------------------- stabilators
  const stab = buildWing(
    f,
    [
      { y: 1.05, le: 15.55, chord: 2.75, h: 1.98, tc: 0.04 },
      { y: 3.45, le: 17.2, chord: 1.0, h: 1.82, tc: 0.035 },
    ],
    upper,
  );
  const spindleIn = f.p(16.75, 1.05, 1.97);
  const spindleOut = f.p(16.75, 2.2, 1.9);
  b.surfacePair(
    allMoving('stabilator_l', { ...stab, fixed: paintByFacing(stab.fixed, upper, lower) }, spindleIn, [
      spindleIn[0] - spindleOut[0],
      spindleIn[1] - spindleOut[1],
      spindleIn[2] - spindleOut[2],
    ]),
    -24,
    24,
    { pitch: -24, roll: 6 },
  );

  // ---------------------------------------------------------------- twin vertical tails, canted 20 deg out
  const finSpec = { x: 0.98, rootSt: 12.9, rootH: 2.45, rootChord: 3.6, tipSt: 15.3, tipH: 4.88, tipChord: 1.45, cantDeg: 20, tc: 0.045 };
  const fin = buildSurface({
    stations: finStations(f, finSpec),
    material: upper,
    devices: [{ node: 'rudder_l', from: 0.1, to: 1.65, hinge: 0.7, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.fixed(mirrorParts(fin.fixed), 50);
  b.surfacePair(fin.devices[0], -30, 30, { yaw: 30 });

  // ---------------------------------------------------------------- nozzles (two F414-GE-400)
  for (const engine of [0, 1]) {
    b.fixed(
      buildNozzle(f, {
        engine,
        shroudSt: 16.55,
        hingeSt: 16.95,
        shroudRadius: 0.47,
        hingeRadius: 0.44,
        exitRadius: 0.37,
        petals: 12,
        degPerUnit: 12,
        restOpening: 0.15,
        shroudMaterial: 'nozzleMetal',
        flameLength: 5.0,
      }),
      40,
    );
  }

  // ---------------------------------------------------------------- landing gear
  // Each leg stows where the search finds it inside the fuselage and intake ducts, near the drawn
  // bay: nose (twin wheels) forward under the cockpit, mains aft and up under the intakes.
  const bodies = [body, ductShape(f, ductRings), ductShape(f, ductRings.map((r) => ({ ...r, x: -r.x })))];
  const noseSpec = {
    pivot: f.p(5.75, 0, 1.3),
    contact: b.gearContact('nose'),
    wheelRadius: 0.28,
    wheelWidth: 0.16,
    wheels: 2 as const,
    twinSpacing: 0.36,
    strutRadius: 0.075,
  };
  const nose = stowInside(f, bodies, noseSpec, f.p(4.1, 0, 1.45), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('fa18e', 'nose', nose)}\n`);
  fighterLeg(b, 'nose', { ...noseSpec, pivot: nose.pivot, axis: nose.axis, angleDeg: nose.angleDeg }, fitDoor((st) => stowedDoor(body, st), nose, noseSpec.contact), lower);
  const leg = { contact: b.gearContact('mainL'), wheelRadius: 0.39, wheelWidth: 0.24, wheels: 1 as const, strutRadius: 0.1 };
  const mainSpec = { ...leg, pivot: f.p(10.75, 1.2, 1.72) };
  const main = stowInside(f, bodies, mainSpec, f.p(12.6, 1.05, 1.62), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('fa18e', 'main', main)}\n`);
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
