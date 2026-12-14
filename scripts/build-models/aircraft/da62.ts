/**
 * Diamond DA62 exterior.
 *
 * Geometry sources:
 *  - Diamond Aircraft DA 62 Airplane Flight Manual (Doc. 7.01.25-E), chapter 1 three-view and
 *    dimensions: span 14.57 m including winglets, length 9.17 m, height 2.82 m, wing area
 *    17.1 m2, MT three-blade propellers of 1.94 m, flaps T/O 20 deg / LDG 42 deg.
 *  - UK CAA / EASA type certificate data sheet (EASA.A.005) and Wikipedia "Diamond DA62":
 *    T-tail, low wing with winglets, two Austro Engine AE330 in wing nacelles, cabin 1.29 m wide.
 *  - Tyres: main 6.00-6 (0.44 m), nose 5.00-5 (0.36 m).
 * The fuselage outline, wing chords (1.72 m on the centre line, 0.85 m at the winglet root),
 * dihedral (5 deg) and tail chords are traced by eye from the AFM three-view. Gear contact
 * points, propeller hubs, wing / tail tips come from src/sim/aircraft/data/da62.ts.
 * Simplifications: no gear doors, no exhaust stacks or cooling inlets, single-piece canopy
 * glazing drawn as patches, no stall strips / vortex generators.
 */

import { linspace, pchip, uniqueSorted } from '../lib/curve';
import { ellipsoid } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { DEG, type V3 } from '../lib/vec';
import { AircraftBuild } from './common';
import { buildFuselage, fuselagePatch, fuselageWindow, mirrorParts, type FuselageShape } from './parts/fuselage';
import { buildGearLeg } from './parts/gear';
import { buildPropeller } from './parts/propeller';
import { buildSurface, type SurfaceStation } from './parts/surface';

export function buildDa62(): AircraftBuild {
  const b = new AircraftBuild('da62');
  const noseTip = b.hull('nose');
  const tail = b.hull('tail');
  const length = noseTip[2] - tail[2];

  // ---------------------------------------------------------------- fuselage
  const T = [0, 0.06, 0.3, 0.8, 1.5, 2.3, 3.0, 3.9, 4.8, 5.8, 7.0, 8.2, length];
  const top = pchip(T, [noseTip[1], -0.04, 0.09, 0.25, 0.42, 0.78, 0.9, 0.87, 0.68, 0.5, 0.44, 0.42, tail[1] + 0.09]);
  const bottom = pchip(T, [noseTip[1], -0.27, -0.37, -0.46, -0.5, -0.52, -0.52, -0.5, -0.42, -0.27, -0.08, 0.1, tail[1] - 0.09]);
  const width = pchip(T, [0, 0.11, 0.23, 0.39, 0.53, 0.63, 0.65, 0.64, 0.55, 0.36, 0.2, 0.12, 0.05]);
  const st = (z: number): number => b.z(0) - z;
  const shape: FuselageShape = {
    top: (z) => top(st(z)),
    bottom: (z) => bottom(st(z)),
    halfWidth: (z) => width(st(z)),
    widest: () => 0.42,
    nTop: () => 2.3,
    nBottom: () => 2.6,
  };
  const stations = uniqueSorted([
    0, 0.02, 0.06, 0.14, 0.3, 0.5, 0.8, 1.1,
    ...linspace(1.5, 4.8, 14),
    5.3, 5.8, 6.4, 7.0, 7.6, 8.2, 8.6, length,
  ]).map((t) => b.z(t));
  const skin = buildFuselage(
    shape,
    stations,
    28,
    (z, theta) => (Math.sin(theta) < -0.5 && st(z) > 0.6 && st(z) < 7.6 ? 'paintGrey' : 'paintWhite'),
    { tail: 'paintWhite' },
  );
  b.fixed(skin, 38);

  const patch = (q: [[number, number], [number, number], [number, number], [number, number]], nu: number, nv: number): Soup =>
    fuselagePatch(shape, [
      [b.z(q[0][0]), q[0][1] * DEG],
      [b.z(q[1][0]), q[1][1] * DEG],
      [b.z(q[2][0]), q[2][1] * DEG],
      [b.z(q[3][0]), q[3][1] * DEG],
    ], nu, nv, 0.01);
  const glass = new Soup();
  // Wrap-around windshield, front and rear cabin windows, small third-row window.
  glass.append(patch([[1.62, 44], [1.56, 90], [2.42, 90], [2.5, 20]], 9, 8));
  glass.append(fuselageWindow(shape, b.z(2.58), b.z(3.38), 0.36, 0.8, 0.01));
  glass.append(fuselageWindow(shape, b.z(3.48), b.z(4.22), 0.36, 0.76, 0.01));
  glass.append(patch([[4.3, 18], [4.3, 44], [4.62, 38], [4.78, 20]], 4, 3));
  const antiGlare = patch([[0.62, 62], [0.62, 90], [1.5, 90], [1.5, 62]], 8, 4);
  b.fixed({ glass: glass.clone().append(glass.mirrored()), antiGlare: antiGlare.clone().append(antiGlare.mirrored()) }, 30);

  // ---------------------------------------------------------------- wing
  const tip = b.hull('wingtipL');
  const rootY = -0.33;
  const tipY = 7.05;
  const rootLeZ = b.z(2.53);
  const sweep = Math.tan(2 * DEG);
  const wingHeight = (y: number): number => rootY + ((tip[1] - rootY) * y) / tipY;
  const chordAt = (y: number): number => 1.72 + ((0.85 - 1.72) * y) / tipY;
  const wingStations: SurfaceStation[] = [0, 0.7, 1.75, 3.5, 5.3, tipY].map((y) => ({
    s: y,
    le: [y, wingHeight(y), rootLeZ - y * sweep],
    chord: chordAt(y),
    tc: 0.15 - 0.03 * (y / tipY),
    camber: 0.025,
    twistDeg: 2 - 3 * (y / tipY),
    up: y === 0 ? [0, 1, 0] : undefined,
  }));
  // Winglet: blends up from the tip to the maximum span of the data file.
  const wingletRows: [number, number, number, number][] = [
    [0.25, 0.05, 0.92, 0.1],
    [0.5, 0.2, 0.8, 0.28],
    [0.72, 0.48, 0.64, 0.52],
    [0.9, 0.78, 0.46, 0.78],
    [1, 1, 0.3, 1],
  ];
  wingletRows.forEach(([du, dv, cf, sf], i) => {
    wingStations.push({
      s: tipY + (i + 1) * 0.2,
      le: [tipY + (tip[0] - tipY) * du, tip[1] + 0.78 * dv, rootLeZ - tipY * sweep - 0.5 * sf],
      chord: 0.85 * cf,
      tc: 0.1,
      twistDeg: -1,
    });
  });
  const wing = buildSurface({
    stations: wingStations,
    capRoot: false,
    material: 'paintWhite',
    devices: [
      { node: 'flap_l', from: 0.72, to: 1.38, hinge: 0.72 },
      { node: 'flap_l_2', from: 2.12, to: 4.3, hinge: 0.72 },
      { node: 'aileron_l', from: 4.3, to: 6.85, hinge: 0.75 },
    ],
  });
  b.fixed(wing.fixed, 50);
  b.fixed(mirrorParts(wing.fixed), 50);
  for (const d of wing.devices) {
    if (d.node.startsWith('flap')) b.hingePair('flaps', d, 0, 42);
    else b.hingePair('ailerons', d, -25, 15);
  }

  // ---------------------------------------------------------------- engine nacelles + propellers
  const hubL = b.engine(0);
  const nacelleLength = 2.55;
  const NT = [0, 0.05, 0.3, 0.8, 1.5, 2.1, nacelleLength];
  const nTop = pchip(NT, [0.15, 0.2, 0.3, 0.33, 0.27, 0.12, -0.2]);
  const nBottom = pchip(NT, [-0.15, -0.24, -0.4, -0.46, -0.4, -0.36, -0.3]);
  const nWidth = pchip(NT, [0.15, 0.22, 0.31, 0.34, 0.3, 0.2, 0.03]);
  const nst = (z: number): number => hubL[2] - 0.08 - z;
  const nacelleShape: FuselageShape = {
    top: (z) => hubL[1] + nTop(nst(z)),
    bottom: (z) => hubL[1] + nBottom(nst(z)),
    halfWidth: (z) => nWidth(nst(z)),
    nTop: () => 2.4,
    nBottom: () => 2.8,
  };
  const nacelle = buildFuselage(
    nacelleShape,
    [0, 0.05, 0.15, 0.3, 0.55, 0.8, 1.15, 1.5, 1.8, 2.1, 2.35, nacelleLength].map((t) => hubL[2] - 0.08 - t),
    20,
    () => 'paintWhite',
    { nose: 'darkMetal', tail: 'paintWhite' },
  );
  const nacelleL = new Map<string, Soup>();
  for (const [k, s] of nacelle) nacelleL.set(k, s.clone().translate([hubL[0], 0, 0]));
  b.fixed(nacelleL, 40);
  b.fixed(mirrorParts(nacelleL), 40);
  b.data.geometry.engines.forEach((_, i) => {
    const hub = b.engine(i);
    b.addProp(
      i + 1,
      hub,
      buildPropeller({
        hub,
        diameter: b.data.geometry.propDiameterM ?? 1.94,
        blades: 3,
        chord: 0.13,
        spinnerRadius: 0.15,
        spinnerLength: 0.34,
        spinnerMaterial: 'paintWhite',
      }),
    );
  });

  // ---------------------------------------------------------------- T-tail
  const finTip = b.hull('finTip');
  const hTip = b.hull('tailplaneTipL');
  const aft = b.z(b.data.published.lengthM);
  const finTopY = hTip[1] + 0.02;
  const fin = buildSurface({
    stations: [
      { s: 0.36, le: [0, 0.36, b.z(7.1)], chord: 1.6, tc: 0.11, up: [-1, 0, 0] },
      { s: finTopY, le: [0, finTopY, aft + 0.06 + 1.02], chord: 1.02, tc: 0.11, up: [-1, 0, 0] },
    ],
    material: 'paintWhite',
    devices: [{ node: 'rudder', from: 0.52, to: finTopY - 0.16, hinge: 0.62, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.setRudder(fin.devices[0], -27, 27);
  const tailplane = buildSurface({
    stations: [
      { s: 0, le: [0, hTip[1], aft + 0.06 + 0.95], chord: 0.95, tc: 0.1, up: [0, 1, 0] },
      { s: hTip[0], le: [hTip[0], hTip[1], aft + 0.62], chord: 0.62, tc: 0.09 },
    ],
    capRoot: false,
    material: 'paintWhite',
    devices: [{ node: 'elevator_l', from: 0.1, to: hTip[0] - 0.03, hinge: 0.62 }],
  });
  b.fixed(tailplane.fixed, 50);
  b.fixed(mirrorParts(tailplane.fixed), 50);
  b.hingePair('elevators', tailplane.devices[0], -15, 13);
  // Bullet fairing at the fin / tailplane junction (its top is the fin-tip hull point).
  b.fixed({ paintWhite: ellipsoid([0, finTip[1] - 0.09, aft + 0.75], [0.07, 0.09, 0.7], 10, 8) }, 60);

  // ---------------------------------------------------------------- retractable gear
  const noseContact = b.gearContact('nose');
  const nosePivot: V3 = [0, -0.36, noseContact[2]];
  b.addGear(
    'nose',
    nosePivot,
    [-1, 0, 0],
    108,
    buildGearLeg({ pivot: nosePivot, contact: noseContact, wheelRadius: 0.18, wheelWidth: 0.127, wheels: 1, strutRadius: 0.035 }),
  );
  const mainContact = b.gearContact('mainL');
  // The leg swings inboard and the wheel stows flat inside the wing root. The wing is only just
  // thick enough: 87.5 deg and a pivot 1 cm below the chord line centre the wheel in it.
  const mainPivot: V3 = [mainContact[0], wingHeight(mainContact[0]) - 0.01, mainContact[2]];
  const mainLeg = buildGearLeg({
    pivot: mainPivot,
    contact: mainContact,
    wheelRadius: 0.22,
    wheelWidth: 0.15,
    wheels: 1,
    strutRadius: 0.04,
  });
  b.addGear('mainL', mainPivot, [0, 0, -1], 87.5, mainLeg);
  b.addGear('mainR', [-mainPivot[0], mainPivot[1], mainPivot[2]], [0, 0, 1], 87.5, mirrorParts(mainLeg));
  return b;
}
