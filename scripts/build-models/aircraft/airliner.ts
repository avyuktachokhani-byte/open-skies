/**
 * Parametric twin-engine jet airliner (low swept wing, underwing turbofans, conventional
 * tail, retractable tricycle gear). The A320neo, 787-9 and A350-900 differ only in the
 * parameter sets in a320neo.ts / b789.ts / a359.ts.
 *
 * Stations are metres aft of the nose tip, heights are model-frame Y (metres above the
 * nominal CG), lateral distances are metres from the plane of symmetry.
 */

import { clusterStart, linspace, pchip, uniqueSorted } from '../lib/curve';
import { ellipsoid } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { DEG, mix, type V3 } from '../lib/vec';
import { AircraftBuild } from './common';
import { buildFuselage, fuselagePatch, fuselageWindow, mergeParts, mirrorParts, type FuselageShape } from './parts/fuselage';
import { buildGearLeg } from './parts/gear';
import { buildPylon, buildTurbofan } from './parts/nacelle';
import { buildSurface, type SurfaceStation } from './parts/surface';

/** A patch on the nose in (station, angle-in-degrees) coordinates: fwd-lower, fwd-upper, aft-upper, aft-lower. */
export type NosePatch = [[number, number], [number, number], [number, number], [number, number]];

/** Wing-tip device as rows of [lateral fraction, height fraction, chord factor, sweep-back fraction]. */
export interface TipDevice {
  rows: [number, number, number, number][];
  /** Lateral extent, m. */
  span: number;
  /** Height gained, m. */
  height: number;
  /** Chord at the very tip, m (rows scale the wing-tip chord down to it). */
  endChord: number;
}

export interface AirlinerParams {
  id: 'a320neo' | 'b789' | 'a359';
  fuselage: {
    width: number;
    height: number;
    /** How far the belly fairing hangs below the fuselage keel, m. */
    fairingDepth: number;
    noseLength: number;
    /** Nose profile: fractions of `noseLength` and the crown / keel / width fractions there. */
    noseU: number[];
    noseTop: number[];
    noseBottom: number[];
    noseWidth: number[];
    /** Station where the rear fuselage starts to taper. */
    tailStart: number;
    tailEndRadius: number;
    /** Belly-fairing stations [front, back]. */
    fairing: [number, number];
    /**
     * Greatest half-width of the belly fairing as a multiple of the fuselage half-width. The
     * fairing houses the retracted main wheels, so it bulges out past the fuselage sides.
     */
    fairingWidth: number;
  };
  cockpit: { panes: NosePatch[]; mask: NosePatch[] };
  cabinWindows: {
    from: number;
    to: number;
    pitch: number;
    width: number;
    height: number;
    /** Window sill height above the fuselage centre line. */
    sill: number;
    /** Station ranges without windows (doors, wing-box blanks). */
    gaps: [number, number][];
  };
  wing: {
    /** Leading edge on the centre line. */
    rootLeStation: number;
    /** Height of the root chord line above the keel. */
    rootAboveKeel: number;
    sweepLeDeg: number;
    chordCl: number;
    kinkY: number;
    kinkChord: number;
    tipY: number;
    tipChord: number;
    /** Height of the wing-proper tip (model Y). */
    tipHeight: number;
    /** 0 = straight dihedral, 1 = fully parabolic (flexed) spanwise bend. */
    flex: number;
    tc: [number, number, number];
    tip: TipDevice;
    flapEndY: number;
    /**
     * Flap hinge line as a chord fraction: at the inboard end of the inboard flap, and from the
     * kink outboard. The inboard value keeps the hinge aft of the main-gear leg, which stows
     * in the wing just ahead of the flap.
     */
    flapHinge: [number, number];
    aileron: [number, number];
    spoiler: [number, number];
  };
  tailplane: { rootLeStation: number; rootHeight: number; rootChord: number; tipChord: number; tipTeStation?: number };
  fin: { rootLeStation: number; rootChord: number; tipChord: number };
  engine: { cowlLength: number; coreLength: number; plugLength: number };
  gear: {
    nose: { wheelRadius: number; wheelWidth: number; twinSpacing: number; pivotHeight: number; retractDeg: number };
    /**
     * The main-leg pivot sits in the middle of the wing section above the contact point. The
     * leg swings inboard by `retractDeg`, chosen so that the stowed leg stays inside the wing
     * and the wheels inside the belly fairing (tests/unit/models checks both).
     */
    main: { wheelRadius: number; wheelWidth: number; wheels: 2 | 4; twinSpacing: number; bogieSpacing: number; retractDeg: number };
  };
  ranges: { aileron: [number, number]; elevator: [number, number]; rudder: [number, number]; spoiler: [number, number] };
}

const WINDOW_OFFSET = 0.018;

export function buildAirliner(p: AirlinerParams): AircraftBuild {
  const b = new AircraftBuild(p.id);
  const f = p.fuselage;
  const nose = b.hull('nose');
  const tail = b.hull('tail');
  const fuselageLength = nose[2] - tail[2];
  const bellyY = b.hull('belly')[1];
  const keelY = bellyY + f.fairingDepth;
  const crownY = keelY + f.height;
  const centreY = (keelY + crownY) / 2;
  const halfW = f.width / 2;

  // ---------------------------------------------------------------- fuselage
  const noseTop = pchip(f.noseU, f.noseTop);
  const noseBottom = pchip(f.noseU, f.noseBottom);
  const noseWidth = pchip(f.noseU, f.noseWidth);
  const tailLength = fuselageLength - f.tailStart;
  const tailTop = pchip([0, 0.3, 0.6, 0.85, 1], [0, 0.03, 0.2, 0.6, 1]);
  const tailBottom = pchip([0, 0.15, 0.4, 0.7, 1], [0, 0.05, 0.32, 0.7, 1]);
  const tailWidth = pchip([0, 0.25, 0.5, 0.75, 1], [0, 0.07, 0.3, 0.66, 1]);
  const st = (z: number): number => b.z(0) - z;
  const shape: FuselageShape = {
    top: (z) => {
      const t = st(z);
      if (t < f.noseLength) return nose[1] + (crownY - nose[1]) * noseTop(t / f.noseLength);
      if (t > f.tailStart) return crownY - (crownY - (tail[1] + f.tailEndRadius)) * tailTop((t - f.tailStart) / tailLength);
      return crownY;
    },
    bottom: (z) => {
      const t = st(z);
      if (t < f.noseLength) return nose[1] - (nose[1] - keelY) * noseBottom(t / f.noseLength);
      if (t > f.tailStart) return keelY + (tail[1] - f.tailEndRadius - keelY) * tailBottom((t - f.tailStart) / tailLength);
      return keelY;
    },
    halfWidth: (z) => {
      const t = st(z);
      if (t < f.noseLength) return halfW * noseWidth(t / f.noseLength);
      if (t > f.tailStart) return halfW - (halfW - f.tailEndRadius) * tailWidth((t - f.tailStart) / tailLength);
      return halfW;
    },
  };
  const stations = uniqueSorted([
    ...clusterStart(0, f.noseLength, 22, 1.7),
    ...linspace(f.noseLength, f.tailStart, Math.ceil((f.tailStart - f.noseLength) / 3)),
    ...linspace(f.tailStart, fuselageLength, 16),
  ]).map((t) => b.z(t));
  const segments = 40;
  const greyFrom = f.noseLength * 0.85;
  const greyTo = f.tailStart + tailLength * 0.35;
  const skin = buildFuselage(
    shape,
    stations,
    segments,
    (z, theta) => {
      const t = st(z);
      // Grey belly: the lowest quarter of the section (45 deg either side of the keel).
      return t > greyFrom && t < greyTo && Math.sin(theta) < -Math.SQRT1_2 ? 'paintGrey' : 'paintWhite';
    },
    { tail: 'darkMetal' },
  );
  b.fixed(skin, 35);

  // Belly (wing-to-body) fairing: a flat-bottomed blister under the centre section.
  const fairingLength = f.fairing[1] - f.fairing[0];
  const bulge = pchip([0, 0.12, 0.3, 0.7, 0.88, 1], [0, 0.55, 1, 1, 0.6, 0]);
  const fairingShape: FuselageShape = {
    top: () => centreY - 0.2,
    bottom: (z) => keelY + 0.12 - (f.fairingDepth + 0.12) * bulge((st(z) - f.fairing[0]) / fairingLength),
    halfWidth: (z) => halfW * (0.55 + (f.fairingWidth - 0.55) * bulge((st(z) - f.fairing[0]) / fairingLength)),
    nTop: () => 2.6,
    nBottom: () => 4.5,
    widest: () => 0.62,
  };
  const fairing = buildFuselage(
    fairingShape,
    linspace(f.fairing[0], f.fairing[1], 14).map((t) => b.z(t)),
    28,
    () => 'paintGrey',
    { nose: 'paintGrey', tail: 'paintGrey' },
  );
  b.fixed(fairing, 50);

  // ---------------------------------------------------------------- windows and paint patches
  const toPatch = (q: NosePatch): [[number, number], [number, number], [number, number], [number, number]] => [
    [b.z(q[0][0]), q[0][1] * DEG],
    [b.z(q[1][0]), q[1][1] * DEG],
    [b.z(q[2][0]), q[2][1] * DEG],
    [b.z(q[3][0]), q[3][1] * DEG],
  ];
  const glassLeft = new Soup();
  for (const pane of p.cockpit.panes) glassLeft.append(fuselagePatch(shape, toPatch(pane), 4, 4, WINDOW_OFFSET));
  const w = p.cabinWindows;
  for (let t = w.from; t <= w.to; t += w.pitch) {
    if (w.gaps.some(([g0, g1]) => t + w.width > g0 && t < g1)) continue;
    glassLeft.append(
      fuselageWindow(shape, b.z(t), b.z(t + w.width), centreY + w.sill, centreY + w.sill + w.height, WINDOW_OFFSET),
    );
  }
  b.fixed({ glass: glassLeft.clone().append(glassLeft.mirrored()) }, 30);
  if (p.cockpit.mask.length > 0) {
    const maskLeft = new Soup();
    for (const q of p.cockpit.mask) maskLeft.append(fuselagePatch(shape, toPatch(q), 6, 6, WINDOW_OFFSET * 0.5));
    b.fixed({ antiGlare: maskLeft.clone().append(maskLeft.mirrored()) }, 30);
  }

  // ---------------------------------------------------------------- wing
  const wg = p.wing;
  const rootY = keelY + wg.rootAboveKeel;
  const tanSweep = Math.tan(wg.sweepLeDeg * DEG);
  const wingHeight = (y: number): number => {
    const u = y / wg.tipY;
    return rootY + (wg.tipHeight - rootY) * ((1 - wg.flex) * u + wg.flex * u * u);
  };
  const wingLeZ = (y: number): number => b.z(wg.rootLeStation) - y * tanSweep;
  const wingChord = (y: number): number =>
    y <= wg.kinkY
      ? wg.chordCl + (wg.kinkChord - wg.chordCl) * (y / wg.kinkY)
      : wg.kinkChord + (wg.tipChord - wg.kinkChord) * ((y - wg.kinkY) / (wg.tipY - wg.kinkY));
  const wingTc = (y: number): number =>
    y <= wg.kinkY
      ? wg.tc[0] + (wg.tc[1] - wg.tc[0]) * (y / wg.kinkY)
      : wg.tc[1] + (wg.tc[2] - wg.tc[1]) * ((y - wg.kinkY) / (wg.tipY - wg.kinkY));
  const wingYs = uniqueSorted([0, halfW * 0.9, wg.kinkY, ...linspace(wg.kinkY, wg.tipY, 7)]);
  const wingStations: SurfaceStation[] = wingYs.map((y) => ({
    s: y,
    le: [y, wingHeight(y), wingLeZ(y)],
    chord: wingChord(y),
    tc: wingTc(y),
    twistDeg: 3 - 5 * (y / wg.tipY),
    camber: 0.02,
    // The root section lies in the plane of symmetry so both halves join without a seam.
    up: y === 0 ? [0, 1, 0] : undefined,
  }));
  const tipTarget = b.hull('wingtipL');
  const tipLe = wingLeZ(wg.tipY);
  const sweepBack = tipLe - (tipTarget[2] + 0.5 * wg.tip.endChord);
  wg.tip.rows.forEach(([du, dv, cf, sf], i) => {
    wingStations.push({
      s: wg.tipY + ((i + 1) / wg.tip.rows.length) * (wg.tip.span + wg.tip.height),
      le: [wg.tipY + wg.tip.span * du, wg.tipHeight + wg.tip.height * dv, tipLe - sweepBack * sf],
      chord: wg.tip.endChord + (wg.tipChord - wg.tip.endChord) * cf,
      tc: wg.tc[2],
      twistDeg: -2,
      camber: 0.01,
    });
  });
  const flapStart = halfW + 0.25;
  const wing = buildSurface({
    stations: wingStations,
    capRoot: false,
    material: 'paintGrey',
    leMaterial: 'metal',
    leFraction: 0.045,
    devices: [
      { node: 'flap_l', from: flapStart, to: wg.kinkY, hinge: wg.flapHinge[1], hingeFrom: wg.flapHinge[0], drop: 0.07 },
      { node: 'flap_l_2', from: wg.kinkY, to: wg.flapEndY, hinge: wg.flapHinge[1], drop: 0.07 },
      { node: 'aileron_l', from: wg.aileron[0], to: wg.aileron[1], hinge: 0.76 },
    ],
    spoilers: [{ node: 'spoiler_l', from: wg.spoiler[0], to: wg.spoiler[1], c0: 0.6, c1: 0.735, lift: 0.02 }],
  });
  b.fixed(wing.fixed, 50);
  b.fixed(mirrorParts(wing.fixed), 50);
  const flapMax = p.id === 'b789' ? 30 : b.data.flaps[b.data.flaps.length - 1].deg;
  for (const d of wing.devices) {
    if (d.node.startsWith('flap')) b.hingePair('flaps', d, 0, flapMax);
    else if (d.node.startsWith('aileron')) b.hingePair('ailerons', d, p.ranges.aileron[0], p.ranges.aileron[1]);
    else b.hingePair('spoilers', d, p.ranges.spoiler[0], p.ranges.spoiler[1]);
  }

  // ---------------------------------------------------------------- engines
  const intake = b.engine(0);
  const nacelleBottom = b.hull('nacelleBottomL');
  const radius = intake[1] - nacelleBottom[1];
  const engineY = intake[0];
  const nacelle = buildTurbofan({ intake, maxRadius: radius, ...p.engine });
  // Pylon: from half-way up the nacelle (inside the cowl) to the middle of the wing section.
  const pylonLe = wing.point(engineY, 0.03, -1);
  const pylonLowY = intake[1] + 0.5 * radius;
  const pylonHighY = Math.max(pylonLe[1] + 0.3 * wing.chord(engineY) * wingTc(engineY), pylonLowY + 0.25);
  mergeParts(
    nacelle,
    buildPylon({
      lowerLe: [engineY, pylonLowY, intake[2] - 0.12 * p.engine.cowlLength],
      lowerChord: p.engine.cowlLength * 1.1,
      upperLe: [engineY, pylonHighY, pylonLe[2]],
      upperChord: wing.chord(engineY) * 0.6,
      tc: 0.075,
      material: 'paintWhite',
    }),
  );
  b.fixed(nacelle, 40);
  b.fixed(mirrorParts(nacelle), 40);

  // Flap-track fairings ("canoes") under the outboard wing; they ride with the flap.
  const canoes = new Soup();
  const canoeYs = [wg.kinkY + (wg.flapEndY - wg.kinkY) * 0.2, wg.kinkY + (wg.flapEndY - wg.kinkY) * 0.62];
  for (const y of canoeYs) {
    const c = wing.chord(y);
    const under = wing.point(y, 0.78, -1);
    canoes.append(ellipsoid([under[0], under[1] - 0.05 * c, under[2]], [0.035 * c + 0.05, 0.06 * c, 0.3 * c], 10, 8));
  }
  const outboardFlap = b.model.get('flap_l_2');
  b.model.add(outboardFlap, { paintGrey: canoes }, 50);
  b.model.add('flap_r_2', { paintGrey: canoes.mirrored() }, 50);

  // ---------------------------------------------------------------- tail
  const hTip = b.hull('tailplaneTipL');
  const tp = p.tailplane;
  const hTipLeZ = tp.tipTeStation !== undefined ? b.z(tp.tipTeStation) + tp.tipChord : hTip[2] + tp.tipChord / 2;
  const tailplane = buildSurface({
    stations: [
      { s: 0, le: [0, tp.rootHeight, b.z(tp.rootLeStation)], chord: tp.rootChord, tc: 0.1, up: [0, 1, 0] },
      { s: hTip[0], le: [hTip[0], hTip[1], hTipLeZ], chord: tp.tipChord, tc: 0.09 },
    ],
    capRoot: false,
    material: 'paintGrey',
    leMaterial: 'metal',
    leFraction: 0.045,
    devices: [{ node: 'elevator_l', from: shape.halfWidth(b.z(tp.rootLeStation + tp.rootChord * 0.7)) + 0.35, to: hTip[0] - 0.12, hinge: 0.7 }],
  });
  b.fixed(tailplane.fixed, 50);
  b.fixed(mirrorParts(tailplane.fixed), 50);
  for (const d of tailplane.devices) b.hingePair('elevators', d, p.ranges.elevator[0], p.ranges.elevator[1]);

  const finTip = b.hull('finTip');
  const finRootY = shape.top(b.z(p.fin.rootLeStation + p.fin.rootChord * 0.5)) - 0.6;
  const fin = buildSurface({
    stations: [
      { s: finRootY, le: [0, finRootY, b.z(p.fin.rootLeStation)], chord: p.fin.rootChord, tc: 0.1, up: [-1, 0, 0] },
      { s: finTip[1], le: [0, finTip[1], finTip[2] + p.fin.tipChord / 2], chord: p.fin.tipChord, tc: 0.09, up: [-1, 0, 0] },
    ],
    material: 'paintWhite',
    leMaterial: 'metal',
    leFraction: 0.04,
    devices: [{ node: 'rudder', from: finRootY + 0.9, to: finTip[1] - 0.15, hinge: 0.7, sense: 1 }],
  });
  b.fixed(fin.fixed, 50);
  b.setRudder(fin.devices[0], p.ranges.rudder[0], p.ranges.rudder[1]);

  // ---------------------------------------------------------------- landing gear
  const g = p.gear;
  const noseContact = b.gearContact('nose');
  const nosePivot: V3 = [0, g.nose.pivotHeight, noseContact[2]];
  b.addGear(
    'nose',
    nosePivot,
    [-1, 0, 0],
    g.nose.retractDeg,
    buildGearLeg({
      pivot: nosePivot,
      contact: noseContact,
      wheelRadius: g.nose.wheelRadius,
      wheelWidth: g.nose.wheelWidth,
      wheels: 2,
      twinSpacing: g.nose.twinSpacing,
      strutRadius: g.nose.wheelRadius * 0.24,
    }),
  );
  const mainContact = b.gearContact('mainL');
  // The pivot is inside the wing section above the contact point, a little below mid-thickness
  // (the stowed leg runs inboard, where the upper surface drops away with the dihedral).
  const gearChord = (wingLeZ(mainContact[0]) - mainContact[2]) / wingChord(mainContact[0]);
  const pivotHeight = mix(wing.point(mainContact[0], gearChord, -1)[1], wing.point(mainContact[0], gearChord, 1)[1], 0.36);
  const mainPivot: V3 = [mainContact[0], pivotHeight, mainContact[2]];
  const mainLeg = buildGearLeg({
    pivot: mainPivot,
    contact: mainContact,
    wheelRadius: g.main.wheelRadius,
    wheelWidth: g.main.wheelWidth,
    wheels: g.main.wheels,
    twinSpacing: g.main.twinSpacing,
    bogieSpacing: g.main.bogieSpacing,
    strutRadius: g.main.wheelRadius * 0.21,
  });
  b.addGear('mainL', mainPivot, [0, 0, -1], g.main.retractDeg, mainLeg);
  b.addGear('mainR', [-mainPivot[0], mainPivot[1], mainPivot[2]], [0, 0, 1], g.main.retractDeg, mirrorParts(mainLeg));
  return b;
}
