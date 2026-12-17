/**
 * Su-27 (single seat) exterior.
 *
 * Geometry sources:
 *  - src/sim/aircraft/data/su27.ts: span 14.698 m over the empty wingtip launch rails, length
 *    21.935 m with the tail stinger, height 5.932 m, wing area 62.0 m2, and the hull, gear,
 *    eye, intake and nozzle points (ESTIMATES measured from a CC0 artist's model where no
 *    drawing gives them).
 *  - Public descriptions of the flight controls: leading-edge flaps, flaperons on the trailing
 *    edge, all-moving stabilators on the tail booms with differential travel for roll, twin
 *    rudders on the upright fins, and the large dorsal airbrake behind the canopy. Travel
 *    limits here are ESTIMATES (no public flight-control drawing).
 * Shape traced by eye from the three-view: ogival leading-edge root extensions running forward
 * to the cockpit, the widely spaced engine nacelles with the raked rectangular intakes under
 * the extensions, the central tunnel between the nacelles ending in the tail stinger, the
 * twin upright fins and ventral fins on the tail booms, the deep cockpit section with the tall
 * bubble canopy (depths, widths and canopy heights are ESTIMATES by eye; no dimensioned drawing).
 * Simplifications: no antennas, IRST ball, lights or stores; the wingtip launch rails are part
 * of the airframe and stay empty; the canopy is modelled as one opening piece.
 */

import { DEG, type V3 } from '../lib/vec';
import { FIGHTER_PALETTE } from '../lib/materials';
import { Soup } from '../lib/soup';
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
  probe,
  slabShape,
  stowedDoor,
  stowInside,
  stowNote,
  tipRail,
} from './fighter';
import { mirrorParts } from './parts/fuselage';
import { buildSurface } from './parts/surface';

export function buildSu27(): AircraftBuild {
  const b = new AircraftBuild('su27', FIGHTER_PALETTE);
  const f = new FighterFrame(b);
  const upper = 'flankerMid';
  const lower = 'flankerLight';

  // ---------------------------------------------------------------- forward fuselage and central body
  const body = bodyShape(f, [
    { st: 0.55, top: 2.17, bottom: 2.13, hw: 0.01, mid: 2.15 },
    { st: 1.5, top: 2.5, bottom: 1.8, hw: 0.38, nTop: 2, nBottom: 2 },
    { st: 3.0, top: 2.88, bottom: 1.62, hw: 0.6, nTop: 2.2, nBottom: 2.2 },
    { st: 4.5, top: 3.14, bottom: 1.56, hw: 0.72, mid: 2.38, nTop: 2.4, nBottom: 2.4 },
    { st: 6.0, top: 3.37, bottom: 1.6, hw: 0.78, mid: 2.48, nTop: 2.6, nBottom: 2.6 },
    { st: 7.7, top: 3.52, bottom: 1.74, hw: 0.84, mid: 2.55, nTop: 2.6, nBottom: 3 },
    { st: 10.0, top: 3.4, bottom: 1.88, hw: 0.95, mid: 2.55, nTop: 2.6, nBottom: 3.4 },
    { st: 12.0, top: 3.22, bottom: 1.72, hw: 1.0, mid: 2.5, nTop: 2.6, nBottom: 3.6 },
    { st: 14.0, top: 3.0, bottom: 1.72, hw: 0.98, mid: 2.45, nTop: 2.6, nBottom: 3.6 },
    { st: 16.0, top: 2.8, bottom: 1.88, hw: 0.82, mid: 2.4, nTop: 2.4, nBottom: 3.2 },
    { st: 18.0, top: 2.56, bottom: 2.05, hw: 0.58, mid: 2.3, nTop: 2.2, nBottom: 2.8 },
    { st: 20.0, top: 2.34, bottom: 2.0, hw: 0.36, mid: 2.17, nTop: 2, nBottom: 2.2 },
    { st: 21.6, top: 2.18, bottom: 2.04, hw: 0.12, mid: 2.11, nTop: 2, nBottom: 2 },
  ]);
  const paint = (st: number, theta: number): string => (st < 2.0 ? 'radome' : Math.sin(theta) > 0.1 ? upper : lower);
  b.fixed(buildBody(f, body, bodyStations(0.55, 21.6, 70, [3.0, 6.0, 7.7, 10.0, 12.0, 14.0, 16.0, 18.0, 20.0]), 40, paint, { tail: lower }), 35);
  b.fixed({ metal: probe(f.p(0.6, 0, 2.15), f.p(0, 0, 2.15), 0.03) }, 40);
  b.fixed({ metal: probe(f.p(21.55, 0, 2.11), f.p(21.93, 0, 2.1), 0.03) }, 40);

  // ---------------------------------------------------------------- nacelles: raked intakes, ducts and engine bays
  const nacelleRings: DuctRing[] = [
    { st: 8.75, x: 1.45, h: 1.72, hw: 0.5, hh: 0.5, n: 6, rake: 1.1 },
    { st: 10.0, x: 1.45, h: 1.74, hw: 0.53, hh: 0.53, n: 5 },
    { st: 13.0, x: 1.47, h: 1.76, hw: 0.58, hh: 0.56, n: 3.6 },
    { st: 16.5, x: 1.52, h: 1.78, hw: 0.6, hh: 0.54, n: 3 },
    { st: 18.6, x: 1.55, h: 1.76, hw: 0.56, hh: 0.5, n: 2.6 },
    { st: 19.25, x: 1.55, h: 1.75, hw: 0.53, hh: 0.5, n: 2.4 },
  ];
  const nacelleL = buildDuct(f, nacelleRings, { lip: 0.07, depth: 1.6, outer: lower, lipMaterial: lower, inner: 'ductWhite', face: 'engineFace', segments: 32 });
  // Only the outer skin takes the two-tone paint; the lip, duct and engine face keep theirs.
  const nacelleSkin = new Map([[lower, nacelleL.get(lower) ?? new Soup()]]);
  nacelleL.delete(lower);
  const nacelle = new Map([...nacelleL, ...paintByFacing(nacelleSkin, upper, lower, 0.35)]);
  b.fixed(nacelle, 40);
  b.fixed(mirrorParts(nacelle), 40);

  // ---------------------------------------------------------------- canopy (bubble, hinged aft)
  const sillOf = (st: number, sill: number): number => bodyHalfWidthAt(body, f.z(st), f.y(st, sill)) - 0.005;
  const canopyRows: CanopyRow[] = [
    [4.6, 3.13, 3.15],
    [4.95, 3.17, 3.56],
    [5.5, 3.23, 3.96],
    [6.2, 3.31, 4.16],
    [6.9, 3.38, 4.1],
    [7.4, 3.45, 3.84],
    [7.75, 3.5, 3.6],
  ].map(([st, sill, top]) => ({ st, sill, top, hw: Math.max(sillOf(st, sill), 0.05), n: 2.2 }));
  b.setCanopy('canopy', f.p(7.7, 0, 3.52), [-1, 0, 0], 35, new Map([['canopy', canopyGlass(f, canopyRows, 0, 18)]]));
  b.fixed({ seatDark: ejectionSeat(f, 5.6, 3.74, 17) }, 40);
  // Dorsal airbrake behind the canopy, hinged at its front edge.
  const airbrake = flatPlate(f, 8.1, 10.1, 0.5, -0.5, 3.475, 0.035);
  b.surface({ node: 'airbrake', parts: new Map([[upper, airbrake]]), pivot: f.p(8.1, 0, 3.48), axis: [1, 0, 0] }, 0, 54, { speedbrake: 54 });

  // ---------------------------------------------------------------- wing with the ogival root extensions
  const tip = 7.2;
  const le = (y: number): number => 11.0 + (y - 2.0) * Math.tan(42 * DEG);
  const te = 17.45;
  const lerx: [number, number][] = [
    [0.4, 6.4],
    [0.8, 7.0],
    [1.2, 8.3],
    [1.6, 9.8],
  ];
  const wingRows = [
    ...lerx.map(([y, l]) => ({ y, le: l, chord: te + 0.1 - l, h: 2.42, tc: 0.016 })),
    { y: 2.0, le: le(2.0), chord: te - le(2.0), h: 2.38, tc: 0.05 },
    { y: tip, le: le(tip), chord: te - 0.05 - le(tip), h: 1.95, tc: 0.035 },
  ];
  const wing = buildWing(f, wingRows, upper, [
    { node: 'lef_l', edge: 'leading', from: 2.1, to: tip - 0.05, hinge: 0.13 },
    { node: 'flaperon_l', from: 2.2, to: 5.6, hinge: 0.78 },
  ]);
  b.fixed(paintByFacing(wing.fixed, upper, lower), 50);
  b.fixed(paintByFacing(mirrorParts(wing.fixed), upper, lower), 50);
  for (const d of wing.devices) {
    const parts = paintByFacing(d.parts, upper, lower);
    if (d.node.startsWith('lef')) b.surfacePair({ ...d, parts }, -2, 30, { lef: 1 });
    else b.surfacePair({ ...d, parts }, -20, 35, { roll: 20, flap: 1 });
  }
  const rail = tipRail(f, tip + 0.08, 1.95, 14.25, 17.75, 0.14, 0.17);
  b.fixed({ [lower]: rail.clone().append(rail.mirrored()) }, 40);

  // ---------------------------------------------------------------- tail booms with fins, ventral fins and stabilators
  const boom = bodyShape(f, [
    { st: 14.6, top: 2.32, bottom: 2.22, hw: 0.02, x: 2.2, mid: 2.28 },
    { st: 15.8, top: 2.46, bottom: 2.02, hw: 0.2, x: 2.2, nTop: 2.4, nBottom: 2.4 },
    { st: 20.4, top: 2.42, bottom: 2.04, hw: 0.2, x: 2.2, nTop: 2.6, nBottom: 2.6 },
    { st: 21.1, top: 2.3, bottom: 2.18, hw: 0.04, x: 2.2, mid: 2.24 },
  ]);
  const boomParts = buildBody(f, boom, bodyStations(14.6, 21.1, 14), 16, (_st, theta) => (Math.sin(theta) > 0.2 ? upper : lower));
  b.fixed(boomParts, 40);
  b.fixed(mirrorParts(boomParts), 40);

  const fin = buildSurface({
    stations: finStations(f, { x: 2.17, rootSt: 15.6, rootH: 2.44, rootChord: 3.8, tipSt: 18.0, tipH: 5.93, tipChord: 1.35, cantDeg: 0, tc: 0.045 }),
    material: upper,
    devices: [{ node: 'rudder_l', from: 0.4, to: 2.6, hinge: 0.74, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.fixed(mirrorParts(fin.fixed), 50);
  b.surfacePair(fin.devices[0], -25, 25, { yaw: 25 });

  const ventral = buildSurface({
    stations: finStations(f, { x: 2.09, rootSt: 16.75, rootH: 0.98, rootChord: 0.9, tipSt: 16.0, tipH: 2.02, tipChord: 1.9, cantDeg: -12, tc: 0.05 }),
    material: lower,
  });
  b.fixed(ventral.fixed, 50);
  b.fixed(mirrorParts(ventral.fixed), 50);

  const stab = buildWing(
    f,
    [
      { y: 2.42, le: 18.25, chord: 2.75, h: 2.26, tc: 0.04 },
      { y: 4.45, le: 19.6, chord: 1.15, h: 2.25, tc: 0.035 },
    ],
    upper,
  );
  const spindleIn = f.p(19.75, 2.42, 2.26);
  const spindleOut = f.p(19.75, 3.4, 2.255);
  b.surfacePair(
    allMoving('stabilator_l', { ...stab, fixed: paintByFacing(stab.fixed, upper, lower) }, spindleIn, [
      spindleIn[0] - spindleOut[0],
      spindleIn[1] - spindleOut[1],
      spindleIn[2] - spindleOut[2],
    ]),
    -20,
    20,
    { pitch: -20, roll: 6 },
  );

  // ---------------------------------------------------------------- nozzles (two AL-31F)
  for (const engine of [0, 1]) {
    b.fixed(
      buildNozzle(f, {
        engine,
        shroudSt: 19.2,
        hingeSt: 19.55,
        shroudRadius: 0.55,
        hingeRadius: 0.51,
        exitRadius: 0.44,
        petals: 16,
        degPerUnit: 12,
        restOpening: 0.15,
        shroudMaterial: 'nozzleMetal',
        flameLength: 6.5,
      }),
      40,
    );
  }

  // ---------------------------------------------------------------- landing gear
  // Each leg stows where the search finds it inside the fuselage and nacelles, near the drawn
  // bay: nose (single wheel with a mudguard) aft, mains forward into the nacelle and wing root.
  // The main legs hinge at the nacelle side under the wing root: a slab inside the root's
  // thickness stands for it.
  const bodies = [
    body,
    ductShape(f, nacelleRings),
    ductShape(f, nacelleRings.map((r) => ({ ...r, x: -r.x }))),
    slabShape(f, 11.5, 16.5, 2.2, 0.5, 2.27, 2.47),
  ];
  const noseSpec = { pivot: f.p(7.6, 0, 1.68), contact: b.gearContact('nose'), wheelRadius: 0.34, wheelWidth: 0.26, wheels: 1 as const, strutRadius: 0.08 };
  const nose = stowInside(f, bodies, noseSpec, f.p(9.2, 0, 1.82), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('su27', 'nose', nose)}\n`);
  fighterLeg(b, 'nose', { ...noseSpec, pivot: nose.pivot, axis: nose.axis, angleDeg: nose.angleDeg }, fitDoor((st) => stowedDoor(body, st), nose, noseSpec.contact), lower);
  const leg = { contact: b.gearContact('mainL'), wheelRadius: 0.5, wheelWidth: 0.3, wheels: 1 as const, strutRadius: 0.11 };
  const mainSpec = { ...leg, pivot: f.p(14.6, 2.15, 2.05) };
  const main = stowInside(f, bodies, mainSpec, f.p(12.6, 2.05, 2.0), { range: [0.4, 0.3, 1.2], ignoreWithin: 0.12, raise: [0.3, 0.35] });
  process.stdout.write(`${stowNote('su27', 'main', main)}\n`);
  fighterLeg(b, 'mainL', { ...mainSpec, pivot: main.pivot, axis: main.axis, angleDeg: main.angleDeg }, null);
  const mirror = (v: V3): V3 => [-v[0], v[1], v[2]];
  fighterLeg(
    b,
    'mainR',
    { ...leg, contact: b.gearContact('mainR'), pivot: mirror(main.pivot), axis: [main.axis[0], -main.axis[1], -main.axis[2]], angleDeg: main.angleDeg },
    null,
  );
  return b;
}
