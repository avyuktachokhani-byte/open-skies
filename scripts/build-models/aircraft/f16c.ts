/**
 * F-16C Fighting Falcon (Block 50/52) exterior.
 *
 * Geometry sources:
 *  - src/sim/aircraft/data/f16c.ts: span 9.45 m over the empty wingtip launch rails, length
 *    15.09 m, height 5.01 m, wing area 27.87 m2, reference span 9.144 m, root / tip chord
 *    4.965 / 1.131 m with an unswept trailing edge and 40 deg leading-edge sweep (NASA TP-1538
 *    Table I and Fig. 2), tailplane span 5.57 m, track 2.37 m, wheelbase 4.0 m, and the hull,
 *    gear, eye and nozzle points (ESTIMATES measured from a CC0 artist's model where no
 *    drawing gives them).
 *  - NASA TP-1538 (Nguyen et al. 1979): flaperons +-21.5 deg (flap 20 deg), horizontal tail
 *    +-25 deg with differential tail for roll, rudder +-30 deg, leading-edge flaps -2..25 deg,
 *    split speedbrakes either side of the nozzle, 60 deg.
 * Shape traced by eye from the TP-1538 three-view: blended wing-body with the strakes running
 * from the canopy to the wing root, the chin intake under the forward fuselage, the frameless
 * bubble canopy, single fin and two ventral fins. Tyres: main 27.75 x 8.75-14.5 (0.70 m),
 * nose 18 x 5.7-8 (0.46 m).
 * Simplifications: no antennas, lights or probes other than the pitot; no stores of any kind;
 * the wingtip launch rails are part of the airframe and stay empty (JETS.md).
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
  paintByFacing,
  probe,
  stowedDoor,
  stowedPlate,
  stowInside,
  stowNote,
  tipRail,
} from './fighter';
import { mirrorParts } from './parts/fuselage';
import { buildSurface } from './parts/surface';
import { loft } from '../lib/primitives';

export function buildF16c(): AircraftBuild {
  const b = new AircraftBuild('f16c', FIGHTER_PALETTE);
  const f = new FighterFrame(b);
  const upper = 'greyDark';
  const lower = 'greyMedium';

  // ---------------------------------------------------------------- fuselage
  const body = bodyShape(f, [
    { st: 0.45, top: 1.845, bottom: 1.835, hw: 0.004, mid: 1.84 },
    { st: 0.75, top: 1.98, bottom: 1.74, hw: 0.14, nTop: 2, nBottom: 2 },
    { st: 1.5, top: 2.2, bottom: 1.66, hw: 0.3, nTop: 2, nBottom: 2.2 },
    { st: 2.8, top: 2.45, bottom: 1.6, hw: 0.42, mid: 2.05, nTop: 3, nBottom: 2.6 },
    { st: 4.2, top: 2.55, bottom: 1.6, hw: 0.47, mid: 2.1, nTop: 3.6, nBottom: 2.8 },
    { st: 5.5, top: 2.63, bottom: 1.55, hw: 0.52, mid: 2.1, nTop: 3.4, nBottom: 2.8 },
    { st: 6.5, top: 2.82, bottom: 1.4, hw: 0.6, mid: 2.02, nTop: 2.8, nBottom: 3 },
    { st: 7.5, top: 2.8, bottom: 1.15, hw: 0.72, mid: 1.98, nTop: 2.6, nBottom: 3.6 },
    { st: 8.6, top: 2.74, bottom: 1.05, hw: 0.86, mid: 1.97, nTop: 2.5, nBottom: 4 },
    { st: 10.0, top: 2.7, bottom: 1.08, hw: 0.9, mid: 1.97, nTop: 2.5, nBottom: 3.8 },
    { st: 11.2, top: 2.68, bottom: 1.2, hw: 0.8, mid: 1.97, nTop: 2.5, nBottom: 3 },
    { st: 12.4, top: 2.58, bottom: 1.3, hw: 0.68, mid: 1.92, nTop: 2.4, nBottom: 2.6 },
    { st: 13.4, top: 2.4, bottom: 1.33, hw: 0.62, mid: 1.84, nTop: 2.2, nBottom: 2.4 },
    { st: 13.95, top: 2.32, bottom: 1.2, hw: 0.58, mid: 1.76, nTop: 2.1, nBottom: 2.1 },
  ]);
  const paint = (st: number, theta: number): string => (st < 1.2 ? 'ghostLight' : Math.sin(theta) > 0.2 ? upper : lower);
  b.fixed(buildBody(f, body, bodyStations(0.45, 13.95, 60, [2.8, 4.2, 6.5, 7.5, 8.6, 10, 11.2]), 40, paint, { tail: 'engineFace' }), 35);
  b.fixed({ metal: probe(f.p(0.5, 0, 1.84), f.p(0, 0, 1.84), 0.035) }, 40);

  // Chin intake: D-shaped lip (flat top), the duct running back under the fuselage to the wheel wells.
  const ductRings: DuctRing[] = [
    { st: 4.45, x: 0, h: 1.35, hw: 0.52, hh: 0.35, n: 2.5, rake: 0.35, flatTop: 0.6 },
    { st: 5.2, x: 0, h: 1.34, hw: 0.55, hh: 0.36, n: 2.6, flatTop: 0.6 },
    { st: 6.6, x: 0, h: 1.36, hw: 0.6, hh: 0.37, n: 2.8, flatTop: 0.5 },
    { st: 8.6, x: 0, h: 1.42, hw: 0.64, hh: 0.42, n: 3, flatTop: 0.3 },
    { st: 10.4, x: 0, h: 1.55, hw: 0.6, hh: 0.4, n: 3 },
  ];
  const duct = buildDuct(f, ductRings, { lip: 0.1, depth: 1.6, outer: lower, lipMaterial: lower, inner: 'ductWhite', face: 'engineFace' });
  b.fixed(duct, 40);

  // ---------------------------------------------------------------- canopy (one-piece bubble, opens up hinged aft)
  const sillOf = (st: number, sill: number): number => {
    const z = f.z(st);
    return bodyHalfWidthAt(body, z, f.y(st, sill)) - 0.005;
  };
  const canopyRows: CanopyRow[] = [
    [2.72, 2.44, 2.46],
    [3.0, 2.46, 2.72],
    [3.5, 2.49, 2.99],
    [4.2, 2.53, 3.17],
    [5.0, 2.58, 3.13],
    [5.7, 2.63, 2.99],
    [6.2, 2.7, 2.87],
    [6.5, 2.77, 2.8],
  ].map(([st, sill, top]) => ({ st, sill, top, hw: Math.max(sillOf(st, sill), 0.05), n: 2.1 }));
  const canopyParts = new Map<string, Soup>([['canopyGold', canopyGlass(f, canopyRows, 0, 18)]]);
  b.setCanopy('canopy', f.p(6.45, 0, 2.72), [-1, 0, 0], 32, canopyParts);
  b.fixed({ seatDark: ejectionSeat(f, 4.1, 2.87, 30) }, 40);

  // ---------------------------------------------------------------- wing with strakes
  const span = 4.572;
  const tan40 = Math.tan(40 * DEG);
  const te = 10.85;
  const leAt = (y: number): number => 5.885 + y * tan40;
  const h = 1.97;
  const wingRows = [
    { y: 0, le: 3.7, chord: te - 3.7, h: h + 0.02, tc: 0.035 },
    { y: 0.42, le: 4.15, chord: te - 4.15, h: h + 0.01, tc: 0.035 },
    { y: 0.62, le: 5.0, chord: te - 5.0, h, tc: 0.038 },
    { y: 0.85, le: 6.05, chord: te - 6.05, h, tc: 0.04 },
    { y: 1.0, le: leAt(1.0), chord: te - leAt(1.0), h, tc: 0.04 },
    { y: span, le: leAt(span), chord: te - leAt(span), h: h - 0.02, tc: 0.04 },
  ];
  const wing = buildWing(f, wingRows, upper, [
    { node: 'lef_l', edge: 'leading', from: 1.05, to: span - 0.02, hinge: 0.16 },
    { node: 'flaperon_l', from: 1.1, to: 3.15, hinge: 0.73, hingeFrom: 0.8 },
  ]);
  b.fixed(paintByFacing(wing.fixed, upper, lower), 50);
  b.fixed(paintByFacing(mirrorParts(wing.fixed), upper, lower), 50);
  for (const d of wing.devices) {
    const parts = paintByFacing(d.parts, upper, lower);
    if (d.node.startsWith('lef')) b.surfacePair({ ...d, parts }, -2, 25, { lef: 1 });
    else b.surfacePair({ ...d, parts }, -21.5, 21.5, { roll: 21.5, flap: 1 });
  }
  // Empty wingtip launch rails (part of the airframe).
  const rail = tipRail(f, 4.66, 1.93, 8.85, 11.1, 0.13, 0.16);
  b.fixed({ greyMedium: rail.clone().append(rail.mirrored()) }, 40);

  // ---------------------------------------------------------------- tail booms, speedbrakes
  const boom = bodyShape(f, [
    { st: 10.6, top: 1.99, bottom: 1.95, hw: 0.02, x: 0.86, mid: 1.97 },
    { st: 11.6, top: 2.08, bottom: 1.66, hw: 0.17, x: 0.86, nTop: 2.4, nBottom: 2.4 },
    { st: 13.62, top: 2.08, bottom: 1.6, hw: 0.17, x: 0.86, nTop: 3, nBottom: 3 },
  ]);
  const boomParts = buildBody(f, boom, bodyStations(10.6, 13.62, 10), 16, (_st, theta) => (Math.sin(theta) > 0.2 ? upper : lower), {
    tail: lower,
  });
  b.fixed(boomParts, 40);
  b.fixed(mirrorParts(boomParts), 40);
  // Split speedbrake: an upper and a lower petal at the end of each boom, hinged at the front.
  const petal = (top: boolean): Soup => {
    const x0 = 0.86;
    const ring = (st: number, hi: number, lo: number, half: number): V3[] => [
      f.p(st, x0 + half, lo),
      f.p(st, x0 - half, lo),
      f.p(st, x0 - half, hi),
      f.p(st, x0 + half, hi),
    ];
    return top
      ? loft([ring(13.62, 2.07, 1.84, 0.16), ring(14.5, 1.9, 1.84, 0.12)], { capStart: true, capEnd: true })
      : loft([ring(13.62, 1.83, 1.61, 0.16), ring(14.5, 1.83, 1.76, 0.12)], { capStart: true, capEnd: true });
  };
  b.surfacePair({ node: 'speedbrake_l_up', parts: new Map([[upper, petal(true)]]), pivot: f.p(13.62, 0.86, 2.07), axis: [1, 0, 0] }, 0, 60, {
    speedbrake: 60,
  });
  b.surfacePair(
    { node: 'speedbrake_l_down', parts: new Map([[lower, petal(false)]]), pivot: f.p(13.62, 0.86, 1.61), axis: [-1, 0, 0] },
    0,
    60,
    { speedbrake: 60 },
  );

  // ---------------------------------------------------------------- stabilators (anhedral, all-moving)
  const stab = buildWing(
    f,
    [
      { y: 0.95, le: 12.1, chord: 2.4, h: 1.95, tc: 0.04 },
      { y: 2.785, le: 13.55, chord: 0.9, h: 1.65, tc: 0.035 },
    ],
    upper,
  );
  const spindleIn = f.p(13.25, 0.95, 1.93);
  const spindleOut = f.p(13.25, 2.0, 1.76);
  b.surfacePair(
    allMoving('stabilator_l', { ...stab, fixed: paintByFacing(stab.fixed, upper, lower) }, spindleIn, [
      spindleIn[0] - spindleOut[0],
      spindleIn[1] - spindleOut[1],
      spindleIn[2] - spindleOut[2],
    ]),
    -25,
    25,
    { pitch: -25, roll: 5.4 },
  );

  // ---------------------------------------------------------------- fin and rudder, ventral fins
  const fin = buildSurface({
    stations: finStations(f, { x: 0, rootSt: 11.3, rootH: 2.6, rootChord: 3.72, tipSt: 13.83, tipH: 5.01, tipChord: 1.22, cantDeg: 0, tc: 0.05 }),
    material: upper,
    devices: [{ node: 'rudder', from: 0.25, to: 1.75, hinge: 0.7, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.surface(fin.devices[0], -30, 30, { yaw: 30 });
  const ventral = buildSurface({
    stations: finStations(f, { x: 0.68, rootSt: 10.75, rootH: 0.64, rootChord: 0.75, tipSt: 10.3, tipH: 1.2, tipChord: 1.25, cantDeg: -15, tc: 0.06 }),
    material: lower,
  });
  b.fixed(ventral.fixed, 50);
  b.fixed(mirrorParts(ventral.fixed), 50);

  // ---------------------------------------------------------------- nozzle (F110-GE-129)
  b.fixed(
    buildNozzle(f, {
      engine: 0,
      shroudSt: 13.3,
      hingeSt: 14.02,
      shroudRadius: 0.6,
      hingeRadius: 0.56,
      exitRadius: 0.46,
      petals: 15,
      degPerUnit: 12,
      restOpening: 0.15,
      shroudMaterial: 'nozzleMetal',
      flameLength: 5.5,
    }),
    40,
  );

  // ---------------------------------------------------------------- landing gear
  // Each leg stows where the search finds it fully inside the fuselage and intake duct, near
  // the drawn well (nose: aft under the duct; mains: forward into the fuselage sides).
  const bodies = [body, ductShape(f, ductRings)];
  const noseContact = b.gearContact('nose');
  const noseSpec = { pivot: f.p(5.15, 0, 1.22), contact: noseContact, wheelRadius: 0.23, wheelWidth: 0.15, wheels: 1 as const, strutRadius: 0.06 };
  const nose = stowInside(f, bodies, noseSpec, f.p(6.2, 0, 1.32), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('f16c', 'nose', nose)}\n`);
  fighterLeg(b, 'nose', { ...noseSpec, pivot: nose.pivot, axis: nose.axis, angleDeg: nose.angleDeg }, fitDoor((st) => stowedPlate(f, st, 0.995), nose, noseSpec.contact));
  const leg = { contact: b.gearContact('mainL'), wheelRadius: 0.35, wheelWidth: 0.22, wheels: 1 as const, strutRadius: 0.085 };
  const mainSpec = { ...leg, pivot: f.p(9.3, 0.84, 1.72) };
  const main = stowInside(f, bodies, mainSpec, f.p(8.1, 0.74, 1.47), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('f16c', 'main', main)}\n`);
  const doorL = fitDoor((st) => stowedDoor(body, st), main, leg.contact);
  fighterLeg(b, 'mainL', { ...mainSpec, pivot: main.pivot, axis: main.axis, angleDeg: main.angleDeg }, doorL);
  const mirror = (v: V3): V3 => [-v[0], v[1], v[2]];
  fighterLeg(
    b,
    'mainR',
    { ...leg, contact: b.gearContact('mainR'), pivot: mirror(main.pivot), axis: [main.axis[0], -main.axis[1], -main.axis[2]], angleDeg: main.angleDeg },
    doorL.mirrored(),
  );
  return b;
}
