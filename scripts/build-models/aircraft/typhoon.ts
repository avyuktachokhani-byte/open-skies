/**
 * Eurofighter Typhoon (single seat) exterior.
 *
 * Geometry sources:
 *  - src/sim/aircraft/data/typhoon.ts: span 10.95 m over the wingtip DASS pods, length 15.96 m,
 *    height 5.28 m, wing area 51.2 m2, and the hull, gear, eye, intake, canard and nozzle points
 *    (ESTIMATES measured from a CC0 artist's model where no drawing gives them).
 *  - Public descriptions of the flight controls: all-moving foreplanes (canards), two-segment
 *    leading-edge slats, inboard and outboard flaperons on the delta wing doing both pitch and
 *    roll, a single rudder and a dorsal airbrake behind the canopy. Travel limits here are
 *    ESTIMATES (no public flight-control drawing).
 * Shape traced by eye from the three-view: 53 deg leading-edge delta with an unswept trailing
 * edge, close-coupled canards below the cockpit sills (the root beside and below the windscreen,
 * the pivot under the front of the canopy), the rectangular chin intake split in two with the
 * lower lip ahead, the tall single fin and two EJ200 nozzles side by side.
 * Simplifications: no antennas, lights, refuelling probe or stores; the DASS pods are the
 * airframe's wingtip pods and stay empty.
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
  probe,
  slabShape,
  stowedDoor,
  stowedPlate,
  stowInside,
  stowNote,
} from './fighter';
import { mirrorParts } from './parts/fuselage';
import { buildSurface } from './parts/surface';

export function buildTyphoon(): AircraftBuild {
  const b = new AircraftBuild('typhoon', FIGHTER_PALETTE);
  const f = new FighterFrame(b);
  const upper = 'greyMedium';
  const lower = 'ghostLight';

  // ---------------------------------------------------------------- fuselage
  const body = bodyShape(f, [
    { st: 0.45, top: 1.87, bottom: 1.83, hw: 0.01, mid: 1.85 },
    { st: 1.1, top: 2.08, bottom: 1.64, hw: 0.25, nTop: 2, nBottom: 2 },
    { st: 2.2, top: 2.38, bottom: 1.46, hw: 0.42, nTop: 2.2, nBottom: 2.2 },
    { st: 3.3, top: 2.56, bottom: 1.4, hw: 0.5, mid: 2.0, nTop: 2.6, nBottom: 2.6 },
    { st: 4.4, top: 2.64, bottom: 1.42, hw: 0.57, mid: 2.05, nTop: 3, nBottom: 3.2 },
    { st: 6.0, top: 2.68, bottom: 1.42, hw: 0.64, mid: 2.05, nTop: 3, nBottom: 3.4 },
    { st: 7.5, top: 2.74, bottom: 1.38, hw: 0.76, mid: 2.0, nTop: 2.8, nBottom: 3.6 },
    { st: 9.5, top: 2.7, bottom: 1.32, hw: 0.86, mid: 1.95, nTop: 2.6, nBottom: 3.8 },
    { st: 11.5, top: 2.62, bottom: 1.28, hw: 0.88, mid: 1.92, nTop: 2.6, nBottom: 3.6 },
    { st: 13.0, top: 2.5, bottom: 1.26, hw: 0.86, mid: 1.88, nTop: 2.6, nBottom: 3.2 },
    { st: 14.3, top: 2.3, bottom: 1.25, hw: 0.82, mid: 1.8, nTop: 2.4, nBottom: 2.8 },
  ]);
  const paint = (st: number, theta: number): string => (st < 1.3 ? 'radome' : Math.sin(theta) > 0.15 ? upper : lower);
  b.fixed(buildBody(f, body, bodyStations(0.45, 14.3, 60, [2.2, 3.3, 4.4, 6.0, 7.5, 9.5, 11.5, 13.0]), 40, paint, { tail: 'engineFace' }), 35);
  b.fixed({ metal: probe(f.p(0.5, 0, 1.85), f.p(0, 0, 1.85), 0.03) }, 40);

  // Chin intake: two rectangular mouths side by side under the cockpit, the lower lip ahead.
  const ductRings: DuctRing[] = [
    { st: 4.4, x: 0.4, h: 1.16, hw: 0.36, hh: 0.3, n: 5, rake: 0.6 },
    { st: 5.5, x: 0.39, h: 1.18, hw: 0.37, hh: 0.31, n: 4.6 },
    { st: 7.5, x: 0.37, h: 1.22, hw: 0.38, hh: 0.33, n: 4 },
    { st: 9.6, x: 0.35, h: 1.3, hw: 0.38, hh: 0.34, n: 3.4 },
  ];
  const ductL = buildDuct(f, ductRings, { lip: 0.08, depth: 1.3, outer: lower, lipMaterial: lower, inner: 'ductWhite', face: 'engineFace', segments: 28 });
  b.fixed(ductL, 40);
  b.fixed(mirrorParts(ductL), 40);

  // ---------------------------------------------------------------- canopy (bubble, hinged aft)
  const sillOf = (st: number, sill: number): number => bodyHalfWidthAt(body, f.z(st), f.y(st, sill)) - 0.005;
  const canopyRows: CanopyRow[] = [
    [3.2, 2.54, 2.56],
    [3.5, 2.56, 2.86],
    [4.0, 2.58, 3.16],
    [4.7, 2.6, 3.3],
    [5.5, 2.62, 3.27],
    [6.3, 2.65, 3.08],
    [7.2, 2.7, 2.8],
  ].map(([st, sill, top]) => ({ st, sill, top, hw: Math.max(sillOf(st, sill), 0.05), n: 2.2 }));
  b.setCanopy('canopy', f.p(7.15, 0, 2.72), [-1, 0, 0], 40, new Map([['canopy', canopyGlass(f, canopyRows, 0, 18)]]));
  b.fixed({ seatDark: ejectionSeat(f, 4.2, 2.97, 18) }, 40);
  // Spine behind the canopy.
  const spine = bodyShape(f, [
    { st: 6.9, top: 2.76, bottom: 2.6, hw: 0.04, mid: 2.7 },
    { st: 7.9, top: 2.98, bottom: 2.6, hw: 0.36, nTop: 2.4, nBottom: 2 },
    { st: 11.0, top: 2.92, bottom: 2.55, hw: 0.38, nTop: 2.4, nBottom: 2 },
    { st: 13.6, top: 2.66, bottom: 2.4, hw: 0.2, nTop: 2.2, nBottom: 2 },
  ]);
  b.fixed(buildBody(f, spine, bodyStations(6.9, 13.6, 16), 16, () => upper), 35);
  // Dorsal airbrake on the spine, hinged at its front edge.
  const airbrake = flatPlate(f, 8.0, 9.4, 0.3, -0.3, 2.995, 0.03);
  b.surface({ node: 'airbrake', parts: new Map([[upper, airbrake]]), pivot: f.p(8.0, 0, 3.0), axis: [1, 0, 0] }, 0, 50, { speedbrake: 50 });

  // ---------------------------------------------------------------- delta wing
  const tip = 5.25;
  const le = (y: number): number => 6.9 + (y - 0.9) * Math.tan(53 * DEG);
  const te = 14.08;
  const wingRows = [
    { y: 0.9, le: le(0.9), chord: te + 0.02 - le(0.9), h: 1.76, tc: 0.045 },
    { y: tip, le: le(tip), chord: te - le(tip), h: 1.66, tc: 0.035 },
  ];
  const wing = buildWing(f, wingRows, upper, [
    { node: 'slat_in_l', edge: 'leading', from: 1.3, to: 3.0, hinge: 0.1 },
    { node: 'slat_out_l', edge: 'leading', from: 3.05, to: tip - 0.25, hinge: 0.12 },
    { node: 'flaperon_in_l', from: 1.0, to: 2.95, hinge: 0.86 },
    { node: 'flaperon_out_l', from: 3.0, to: tip - 0.15, hinge: 0.8 },
  ]);
  b.fixed(paintByFacing(wing.fixed, upper, lower), 50);
  b.fixed(paintByFacing(mirrorParts(wing.fixed), upper, lower), 50);
  for (const d of wing.devices) {
    const parts = paintByFacing(d.parts, upper, lower);
    if (d.node.startsWith('slat')) b.surfacePair({ ...d, parts }, 0, 25, { lef: 1 });
    else if (d.node.startsWith('flaperon_in')) b.surfacePair({ ...d, parts }, -30, 30, { pitch: -18, roll: 10 });
    else b.surfacePair({ ...d, parts }, -30, 30, { pitch: -12, roll: 22 });
  }
  // DASS pods on the wingtips.
  const pod = bodyShape(f, [
    { st: 10.1, top: 1.67, bottom: 1.63, hw: 0.01, x: tip + 0.1, mid: 1.65 },
    { st: 11.0, top: 1.77, bottom: 1.53, hw: 0.11, x: tip + 0.1, nTop: 2, nBottom: 2 },
    { st: 13.5, top: 1.77, bottom: 1.53, hw: 0.11, x: tip + 0.1, nTop: 2, nBottom: 2 },
    { st: 14.2, top: 1.67, bottom: 1.63, hw: 0.02, x: tip + 0.1, mid: 1.65 },
  ]);
  const podParts = buildBody(f, pod, bodyStations(10.1, 14.2, 14), 14, () => lower);
  b.fixed(podParts, 40);
  b.fixed(mirrorParts(podParts), 40);

  // ---------------------------------------------------------------- canards (all-moving foreplanes)
  const canard = buildWing(
    f,
    [
      { y: 0.5, le: 3.85, chord: 1.8, h: 2.06, tc: 0.04 },
      { y: 1.92, le: 5.05, chord: 0.62, h: 2.04, tc: 0.035 },
    ],
    upper,
  );
  const canardIn = f.p(4.85, 0.5, 2.06);
  const canardOut = f.p(4.85, 1.5, 2.05);
  b.surfacePair(
    allMoving('canard_l', { ...canard, fixed: paintByFacing(canard.fixed, upper, lower) }, canardIn, [
      canardIn[0] - canardOut[0],
      canardIn[1] - canardOut[1],
      canardIn[2] - canardOut[2],
    ]),
    -25,
    25,
    { pitch: 20 },
  );

  // ---------------------------------------------------------------- fin and rudder
  const fin = buildSurface({
    stations: finStations(f, { x: 0, rootSt: 11.9, rootH: 2.62, rootChord: 3.7, tipSt: 14.85, tipH: 5.28, tipChord: 1.05, cantDeg: 0, tc: 0.05 }),
    material: upper,
    devices: [{ node: 'rudder', from: 0.2, to: 2.2, hinge: 0.74, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.surface(fin.devices[0], -30, 30, { yaw: 30 });

  // ---------------------------------------------------------------- nozzles (two EJ200)
  for (const engine of [0, 1]) {
    b.fixed(
      buildNozzle(f, {
        engine,
        shroudSt: 14.25,
        hingeSt: 14.6,
        shroudRadius: 0.44,
        hingeRadius: 0.41,
        exitRadius: 0.35,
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
  // Each leg stows where the search finds it inside the fuselage and intake, near the drawn bay:
  // nose aft under the intake, mains inboard into the fuselage.
  // The main legs hinge in the wing root: a slab inside the root's thickness stands for it.
  const bodies = [body, ductShape(f, ductRings), ductShape(f, ductRings.map((r) => ({ ...r, x: -r.x }))), slabShape(f, 8.4, 10.6, 1.3, 0.55, 1.69, 1.83)];
  const noseSpec = { pivot: f.p(5.25, 0, 1.0), contact: b.gearContact('nose'), wheelRadius: 0.24, wheelWidth: 0.15, wheels: 1 as const, strutRadius: 0.065 };
  const nose = stowInside(f, bodies, noseSpec, f.p(6.35, 0, 1.08), { raise: [0, 0.1, 0.2, 0.3] });
  process.stdout.write(`${stowNote('typhoon', 'nose', nose)}\n`);
  fighterLeg(b, 'nose', { ...noseSpec, pivot: nose.pivot, axis: nose.axis, angleDeg: nose.angleDeg }, fitDoor((st) => stowedPlate(f, st, 0.995), nose, noseSpec.contact), lower);
  const leg = { contact: b.gearContact('mainL'), wheelRadius: 0.34, wheelWidth: 0.2, wheels: 1 as const, strutRadius: 0.085 };
  const mainSpec = { ...leg, pivot: f.p(9.35, 1.62, 1.55) };
  const main = stowInside(f, bodies, mainSpec, f.p(9.5, 0.62, 1.38), { ignoreWithin: 0.12, raise: [0.18] });
  process.stdout.write(`${stowNote('typhoon', 'main', main)}\n`);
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
