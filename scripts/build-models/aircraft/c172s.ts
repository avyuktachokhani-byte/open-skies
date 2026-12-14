/**
 * Cessna 172S Skyhawk SP exterior.
 *
 * Geometry sources:
 *  - Cessna 172S Pilot's Operating Handbook, section 1 three-view and section 6 (weight and
 *    balance stations): span 11.00 m (36 ft 1 in), length 8.28 m (27 ft 2 in), height 2.72 m
 *    (8 ft 11 in), tailplane span 3.45 m (11 ft 4 in), propeller 1.93 m (76 in) two-blade,
 *    wheel base 1.65 m, firewall at fuselage station 0, wing leading edge near FS 25 in.
 *  - Wikipedia "Cessna 172" and the type certificate data sheet 3A12: NACA 2412 aerofoil,
 *    root chord 1.63 m (64 in) constant to wing station 100 in, tip chord 1.13 m (44.5 in),
 *    dihedral 1 deg 44 min, incidence +1.5 deg root / -1.5 deg tip, flaps 0-30 deg, ailerons
 *    20 deg up / 15 deg down, elevator 28 deg up / 23 deg down, rudder 16 deg 10 min.
 *  - Tyres 6.00-6 main (0.44 m), 5.00-5 nose (0.36 m).
 * Fuselage outline heights and widths are traced by eye from the POH three-view. Gear contact
 * points, propeller hub, wing / tail tips come from src/sim/aircraft/data/c172s.ts.
 * Simplifications: no wheel fairings, no dorsal fin fillet, no exhaust / antennas, wing strut
 * is a single streamlined section.
 */

import { linspace, pchip, uniqueSorted } from '../lib/curve';
import { tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { DEG, type V3 } from '../lib/vec';
import { AircraftBuild } from './common';
import { buildFuselage, fuselagePatch, fuselageWindow, mergeParts, mirrorParts, type FuselageShape } from './parts/fuselage';
import { buildGearLeg, buildWheel } from './parts/gear';
import { buildPropeller } from './parts/propeller';
import { buildSurface, mirrorDevice } from './parts/surface';

export function buildC172s(): AircraftBuild {
  const b = new AircraftBuild('c172s');

  // ---------------------------------------------------------------- fuselage
  const T = [0.3, 0.34, 0.5, 0.9, 1.295, 1.42, 1.93, 2.6, 3.56, 4.1, 5.2, 6.4, 7.4];
  const top = pchip(T, [0.2, 0.3, 0.38, 0.42, 0.45, 0.48, 1.04, 1.06, 0.98, 0.6, 0.4, 0.27, 0.1]);
  const bottom = pchip(T, [-0.08, -0.22, -0.36, -0.44, -0.47, -0.48, -0.5, -0.5, -0.46, -0.38, -0.24, -0.13, -0.08]);
  const width = pchip(T, [0.16, 0.3, 0.44, 0.5, 0.52, 0.525, 0.535, 0.535, 0.49, 0.42, 0.26, 0.13, 0.04]);
  const boxy = pchip([0.3, 1.3, 3.6, 5.2, 7.4], [2.4, 3.2, 3.2, 2.5, 2.2]);
  const st = (z: number): number => b.z(0) - z;
  const shape: FuselageShape = {
    top: (z) => top(st(z)),
    bottom: (z) => bottom(st(z)),
    halfWidth: (z) => width(st(z)),
    widest: () => 0.42,
    nTop: (z) => boxy(st(z)),
    nBottom: (z) => boxy(st(z)) + 0.3,
  };
  const stations = uniqueSorted([
    0.3, 0.32, 0.34, 0.4, 0.5, 0.65, 0.9, 1.1, 1.295, 1.36, 1.42,
    ...linspace(1.42, 1.93, 5),
    2.25, 2.6, 3.1, 3.56,
    ...linspace(3.56, 4.1, 4),
    4.6, 5.2, 5.8, 6.4, 6.9, 7.4,
  ]).map((t) => b.z(t));
  const skin = buildFuselage(
    shape,
    stations,
    28,
    (z, theta) => (Math.sin(theta) < -0.5 && st(z) > 0.5 ? 'paintGrey' : 'paintWhite'),
    { nose: 'darkMetal', tail: 'paintWhite' },
  );
  b.fixed(skin, 38);

  const glass = new Soup();
  const patch = (q: [[number, number], [number, number], [number, number], [number, number]], nu: number, nv: number): Soup =>
    fuselagePatch(shape, [
      [b.z(q[0][0]), q[0][1] * DEG],
      [b.z(q[1][0]), q[1][1] * DEG],
      [b.z(q[2][0]), q[2][1] * DEG],
      [b.z(q[3][0]), q[3][1] * DEG],
    ], nu, nv, 0.01);
  // Windshield (wraps to the door post), door window, rear side window, rear window.
  glass.append(patch([[1.47, 38], [1.44, 90], [1.9, 90], [1.94, 30]], 6, 8));
  glass.append(fuselageWindow(shape, b.z(2.02), b.z(2.92), 0.47, 0.92, 0.01));
  glass.append(fuselageWindow(shape, b.z(3.0), b.z(3.62), 0.47, 0.9, 0.01));
  glass.append(patch([[3.68, 30], [3.64, 90], [4.02, 90], [4.06, 42]], 3, 4));
  const antiGlare = patch([[0.62, 60], [0.62, 90], [1.38, 90], [1.38, 60]], 8, 4);
  b.fixed({ glass: glass.clone().append(glass.mirrored()), antiGlare: antiGlare.clone().append(antiGlare.mirrored()) }, 30);

  // ---------------------------------------------------------------- wing
  const tip = b.hull('wingtipL');
  const rootLeZ = b.z(1.93);
  const rootY = 0.95;
  const height = (y: number): number => rootY + ((tip[1] - rootY) * y) / tip[0];
  const wing = buildSurface({
    stations: [
      { s: 0, le: [0, height(0), rootLeZ], chord: 1.63, tc: 0.12, camber: 0.02, twistDeg: 1.5, up: [0, 1, 0] },
      { s: 2.6, le: [2.6, height(2.6), rootLeZ], chord: 1.63, tc: 0.12, camber: 0.02, twistDeg: 0.9 },
      { s: 5.36, le: [5.36, height(5.36), tip[2] + 0.585], chord: 1.17, tc: 0.12, camber: 0.02, twistDeg: -1.4 },
      { s: 5.46, le: [5.46, height(5.46), tip[2] + 0.54], chord: 1.08, tc: 0.1, camber: 0.02, twistDeg: -1.5 },
      { s: tip[0], le: [tip[0], tip[1], tip[2] + 0.4], chord: 0.8, tc: 0.05, camber: 0.01, twistDeg: -1.5 },
    ],
    capRoot: false,
    material: 'paintWhite',
    devices: [
      { node: 'flap_l', from: 0.6, to: 2.6, hinge: 0.7 },
      { node: 'aileron_l', from: 2.6, to: 5.3, hinge: 0.76 },
    ],
  });
  b.fixed(wing.fixed, 50);
  b.fixed(mirrorParts(wing.fixed), 50);
  for (const d of wing.devices) {
    if (d.node.startsWith('flap')) b.hingePair('flaps', d, 0, 30);
    else b.hingePair('ailerons', d, -20, 15);
  }
  // Lift strut from the lower fuselage to the wing at about 43 % semi-span.
  const strutTop = wing.point(2.35, 0.3, -1);
  const strut = buildSurface({
    stations: [
      { s: 0, le: [0.47, -0.4, b.z(2.2) + 0.07], chord: 0.14, tc: 0.38 },
      { s: 1, le: [strutTop[0], strutTop[1] + 0.03, strutTop[2] + 0.07], chord: 0.14, tc: 0.38 },
    ],
    material: 'paintWhite',
  }).fixed;
  b.fixed(strut, 60);
  b.fixed(mirrorParts(strut), 60);

  // ---------------------------------------------------------------- tail
  const hTip = b.hull('tailplaneTipL');
  const tailplane = buildSurface({
    stations: [
      { s: 0, le: [0, hTip[1], -4.12], chord: 1.42, tc: 0.09, up: [0, 1, 0] },
      { s: hTip[0], le: [hTip[0], hTip[1], hTip[2] + 0.4], chord: 0.8, tc: 0.08 },
    ],
    capRoot: false,
    material: 'paintWhite',
    // 56.5 % puts the hinge line square to the centre line, so one node carries both halves.
    devices: [{ node: 'elevator', from: 0.1, to: hTip[0] - 0.02, hinge: 0.565 }],
  });
  b.fixed(tailplane.fixed, 50);
  b.fixed(mirrorParts(tailplane.fixed), 50);
  const elevatorL = tailplane.devices[0];
  const elevatorR = mirrorDevice(elevatorL, 'elevator');
  for (const [k, s] of elevatorR.parts) mergeParts(elevatorL.parts, { [k]: s });
  b.hinge('elevators', { ...elevatorL, pivot: [0, elevatorL.pivot[1], elevatorL.pivot[2]], axis: [-1, 0, 0] }, -28, 23);

  const finTip = b.hull('finTip');
  const overallAft = b.z(b.data.published.lengthM);
  const fin = buildSurface({
    stations: [
      { s: 0.2, le: [0, 0.2, -4.02], chord: 1.37, tc: 0.09, up: [-1, 0, 0] },
      { s: finTip[1], le: [0, finTip[1], overallAft + 0.62], chord: 0.62, tc: 0.08, up: [-1, 0, 0] },
    ],
    material: 'paintWhite',
    devices: [{ node: 'rudder', from: 0.34, to: finTip[1] - 0.03, hinge: 0.6, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.setRudder(fin.devices[0], -16, 16);

  // ---------------------------------------------------------------- propeller
  b.addProp(
    1,
    b.engine(0),
    buildPropeller({
      hub: b.engine(0),
      diameter: b.data.geometry.propDiameterM ?? 1.93,
      blades: 2,
      chord: 0.155,
      spinnerRadius: 0.15,
      spinnerLength: b.hull('nose')[2] - b.engine(0)[2],
      spinnerMaterial: 'paintWhite',
    }),
  );

  // ---------------------------------------------------------------- fixed tricycle gear
  const noseContact = b.gearContact('nose');
  const nosePivot: V3 = [0, -0.4, b.z(1.3)];
  b.addGear(
    'nose',
    nosePivot,
    [1, 0, 0],
    0,
    buildGearLeg({ pivot: nosePivot, contact: noseContact, wheelRadius: 0.18, wheelWidth: 0.127, wheels: 1, strutRadius: 0.035 }),
  );
  const mainContact = b.gearContact('mainL');
  const mainPivot: V3 = [0.46, -0.44, mainContact[2] + 0.12];
  const mainLeg = new Map<string, Soup>();
  const wheelRadius = 0.22;
  const axleInner: V3 = [mainContact[0] - 0.11, mainContact[1] + wheelRadius, mainContact[2]];
  // Tubular spring-steel leg, flattened fore-aft like the real tapered tube fairing.
  mergeParts(mainLeg, {
    paintWhite: tube(mainPivot, axleInner, 0.06, 0.04, { segments: 10, flatten: 0.5, up: [0, 0.5, 1] }),
  });
  mergeParts(mainLeg, { strut: tube(axleInner, [mainContact[0], axleInner[1], axleInner[2]], 0.03, 0.03, { segments: 8 }) });
  mergeParts(mainLeg, buildWheel([mainContact[0], axleInner[1], mainContact[2]], wheelRadius, 0.16));
  b.addGear('mainL', mainPivot, [0, 0, 1], 0, mainLeg);
  b.addGear('mainR', [-mainPivot[0], mainPivot[1], mainPivot[2]], [0, 0, 1], 0, mirrorParts(mainLeg));
  return b;
}
