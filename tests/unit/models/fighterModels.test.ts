/**
 * The five fighter exteriors (scripts/build-models/aircraft/{f16c,fa18e,f35a,typhoon,su27}.ts).
 *
 * These are the checks of aircraftModels.test.ts (budgets, published dimensions, parked height,
 * tyres on the gear contact points, stowed gear inside the airframe, hull points, winding,
 * neutral paint), written for the fighters' layout of moving parts: the civil file asks for
 * separate flaps and ailerons, one rudder, spoiler pairs and a nacelle under each engine, which
 * these aircraft do not have (flaperons, twin rudders, a dorsal airbrake, buried engines). Here
 * every surface the manifest drives must exist and agree with the file instead, and the
 * afterburner flame must stay out of the airframe's dimensions.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { AIRCRAFT_MODELS } from '@/data/modelManifest';
import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS } from '@/sim/aircraft/data';
import { FIGHTER_IDS, type FighterId, type Vec3 } from '@/sim/types';
import {
  auditOrientation,
  bounds,
  distanceToMesh,
  hitsBelow,
  insideOutVolumes,
  insideSolid,
  loadModel,
  rotateAbout,
  sampleSurface,
  subtree,
  type LoadedModel,
} from './helpers';

const MAX_TRIANGLES = 40_000;
const MAX_BYTES = 1_200_000;
const DEG = Math.PI / 180;

/** Simulation body frame (x fwd, y right, z down) -> glTF model frame (+X left, +Y up, +Z nose). */
function toModel(p: Vec3): [number, number, number] {
  return [-p[1], -p[2], p[0]];
}

/** Neutral greys and metals only: no markings, no national colours. The flame colours are for the flame nodes alone. */
const AIRFRAME_MATERIALS = [
  'greyDark',
  'greyMedium',
  'ghostDark',
  'ghostLight',
  'stealthGrey',
  'stealthEdge',
  'flankerLight',
  'flankerMid',
  'flankerDark',
  'radome',
  'ductWhite',
  'engineFace',
  'nozzleMetal',
  'wellWhite',
  'seatDark',
  'canopy',
  'canopyGold',
  'metal',
  'paintWhite',
  'strut',
  'tyre',
];
const FLAME_MATERIALS = ['abCore', 'abDiamond', 'abPlume', 'abGlow'];

const models = new Map<FighterId, LoadedModel>();

beforeAll(async () => {
  for (const id of FIGHTER_IDS) {
    models.set(id, await loadModel(join(process.cwd(), 'public', 'models', `${id}.glb`)));
  }
});

describe.each(FIGHTER_IDS.map((id) => [id] as const))('fighter model %s', (id) => {
  const data = AIRCRAFT_DATA[id];
  const stance = AIRCRAFT_DIMENSIONS[id].stance;
  const manifest = AIRCRAFT_MODELS[id];
  const fighter = manifest.fighter;
  const model = (): LoadedModel => {
    const m = models.get(id);
    if (!m) throw new Error('model not loaded');
    return m;
  };
  const flameNodes = (): Set<string> => new Set((fighter?.nozzles ?? []).map((n) => n.flame.node));
  /** Every triangle except the afterburner flames (hidden unless the afterburner burns). */
  const airframe = (): Float32Array => {
    const flames = flameNodes();
    const out: number[] = [];
    for (const [name, node] of model().nodes) {
      if (flames.has(name)) continue;
      for (const v of node.triangles) out.push(v);
    }
    return new Float32Array(out);
  };

  it('has the fighter parts block, and the civil-only parts empty', () => {
    expect(fighter).toBeDefined();
    expect(manifest.props).toEqual([]);
    expect(manifest.flaps).toEqual([]);
    expect(manifest.ailerons).toEqual([]);
    expect(manifest.elevators).toEqual([]);
    expect(manifest.spoilers).toEqual([]);
    expect(fighter?.nozzles.length).toBe(data.geometry.engines.length);
    expect(manifest.gearRetractable).toBe(true);
  });

  it('parses and stays inside the triangle and byte budgets', () => {
    const m = model();
    expect(m.triangleCount).toBeGreaterThan(1000);
    expect(m.triangleCount).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(m.bytes).toBeLessThanOrEqual(MAX_BYTES);
    expect(manifest.triangles).toBe(m.triangleCount);
    expect(manifest.bytes).toBe(m.bytes);
    expect(manifest.url).toBe(`/models/${id}.glb`);
  });

  it('matches the published span and length within 3 %, symmetric, nose on the data point', () => {
    const { min, max } = bounds(airframe());
    const span = max[0] - min[0];
    const length = max[2] - min[2];
    expect(Math.abs(span - data.published.wingSpanM) / data.published.wingSpanM).toBeLessThan(0.03);
    expect(Math.abs(length - data.published.lengthM) / data.published.lengthM).toBeLessThan(0.03);
    expect(Math.abs(max[0] + min[0])).toBeLessThan(0.02);
    const nose = toModel(data.geometry.hull.find((h) => h.id === 'nose')?.pos ?? [0, 0, 0]);
    expect(Math.abs(max[2] - nose[2])).toBeLessThan(0.05);
  });

  it('keeps the afterburner flame out of the manifest bounds and the chase radius', () => {
    const { min, max } = bounds(airframe());
    for (let k = 0; k < 3; k++) {
      expect(Math.abs(manifest.boundsMin[k] - min[k])).toBeLessThan(0.01);
      expect(Math.abs(manifest.boundsMax[k] - max[k])).toBeLessThan(0.01);
    }
    const radius = Math.max(...[min, max].flatMap((a) => [min, max].flatMap((b) => [min, max].map((c) => Math.hypot(a[0], b[1], c[2])))));
    expect(manifest.boundingRadiusM).toBeLessThanOrEqual(radius + 0.01);
    expect(manifest.boundingRadiusM).toBeGreaterThan(Math.max(data.published.wingSpanM, data.published.lengthM) * 0.45);
  });

  it('stands as tall as published when parked on its gear (within 3 %)', () => {
    const theta = stance.groundPitchDeg * DEG;
    const tris = airframe();
    let top = -Infinity;
    let low = Infinity;
    for (let i = 0; i < tris.length; i += 3) {
      const h = stance.cgHeightM + tris[i + 2] * Math.sin(theta) + tris[i + 1] * Math.cos(theta);
      if (h > top) top = h;
      if (h < low) low = h;
    }
    expect(Math.abs(top - data.published.heightM) / data.published.heightM).toBeLessThan(0.03);
    expect(Math.abs(low + stance.gearStaticDeflectionM)).toBeLessThan(0.05);
  });

  it('has every node the manifest drives, at rest in the identity pose, pivots and axes as in the file', () => {
    const m = model();
    if (!fighter) throw new Error('no fighter block');
    const hinged = [...fighter.surfaces, fighter.canopy, manifest.rudder];
    for (const name of ['gear_nose', 'gear_main_l', 'gear_main_r', 'canopy']) expect(m.nodes.has(name), `node ${name}`).toBe(true);
    for (const h of hinged) {
      const node = m.nodes.get(h.node);
      expect(node, `node ${h.node}`).toBeDefined();
      if (!node) continue;
      for (let k = 0; k < 3; k++) expect(Math.abs(node.origin[k] - h.pivot[k]), `${h.node} pivot`).toBeLessThan(1e-3);
      expect(Math.abs(Math.hypot(h.axis[0], h.axis[1], h.axis[2]) - 1)).toBeLessThan(1e-3);
      expect(node.triangles.length).toBeGreaterThan(0);
      expect(h.maxDeg).toBeGreaterThan(h.minDeg);
    }
    // The civil rudder entry is the first rudder the fighter block drives.
    expect(fighter.surfaces.some((s) => s.node === manifest.rudder.node && (s.gains.yaw ?? 0) !== 0)).toBe(true);
    for (const n of fighter.nozzles) {
      expect(m.nodes.has(n.flame.node), n.flame.node).toBe(true);
      expect(n.petals.length).toBeGreaterThanOrEqual(10);
      for (const p of n.petals) {
        const node = m.nodes.get(p.node);
        expect(node, p.node).toBeDefined();
        if (node) for (let k = 0; k < 3; k++) expect(Math.abs(node.origin[k] - p.pivot[k])).toBeLessThan(1e-3);
      }
    }
    for (const node of m.nodes.values()) {
      expect(node.rotation).toEqual([0, 0, 0, 1]);
      expect(node.scale).toEqual([1, 1, 1]);
    }
    // Every node the renderer binds has its own name.
    const names = [...fighter.surfaces.map((h) => h.node), fighter.canopy.node, ...fighter.nozzles.flatMap((n) => [n.flame.node, ...n.petals.map((p) => p.node)])];
    expect(new Set(names).size).toBe(names.length);
  });

  it('mirrors every left surface on the right and moves pitch, roll and yaw the right way', () => {
    if (!fighter) throw new Error('no fighter block');
    const left = fighter.surfaces.filter((s) => s.node.endsWith('_l'));
    const pitch = fighter.surfaces.filter((s) => (s.gains.pitch ?? 0) !== 0);
    const roll = fighter.surfaces.filter((s) => (s.gains.roll ?? 0) !== 0);
    const yaw = fighter.surfaces.filter((s) => (s.gains.yaw ?? 0) !== 0);
    expect(pitch.length).toBeGreaterThanOrEqual(2);
    expect(roll.length).toBeGreaterThanOrEqual(2);
    expect(yaw.length).toBeGreaterThanOrEqual(1);
    for (const h of left) {
      const other = fighter.surfaces.find((x) => x.node === `${h.node.slice(0, -2)}_r`);
      expect(other, `mirror of ${h.node}`).toBeDefined();
      if (!other) continue;
      expect(other.pivot[0]).toBeCloseTo(-h.pivot[0], 3);
      expect(other.axis[0]).toBeCloseTo(h.axis[0], 4);
      expect(other.axis[1]).toBeCloseTo(-h.axis[1], 4);
      expect(other.axis[2]).toBeCloseTo(-h.axis[2], 4);
      // Roll and yaw act in opposite senses on the two sides; pitch, flap and speedbrake alike.
      expect(other.gains.roll ?? 0).toBeCloseTo(-(h.gains.roll ?? 0), 9);
      expect(other.gains.yaw ?? 0).toBeCloseTo(-(h.gains.yaw ?? 0), 9);
      expect(other.gains.pitch ?? 0).toBeCloseTo(h.gains.pitch ?? 0, 9);
      expect(other.gains.flap ?? 0).toBeCloseTo(h.gains.flap ?? 0, 9);
    }
    // Hinges along the span point inboard on the left (positive = trailing edge down).
    for (const h of left.filter((s) => (s.gains.roll ?? 0) !== 0 || (s.gains.flap ?? 0) !== 0)) {
      expect(h.axis[0], h.node).toBeLessThan(-0.5);
    }
    // Rolling right puts the left trailing edge down (positive gain on the left side).
    for (const h of left.filter((s) => (s.gains.roll ?? 0) !== 0 && (s.gains.pitch ?? 0) === 0)) expect(h.gains.roll ?? 0, h.node).toBeGreaterThan(0);
  });

  it('puts the tyres on the gear contact points of the data file (within 5 cm)', () => {
    const m = model();
    for (const leg of manifest.gear) {
      const contact = toModel(data.geometry.gear.find((g) => g.id === leg.id)?.pos ?? [0, 0, 0]);
      const tris = subtree(m, leg.node);
      const b = bounds(tris);
      expect(Math.abs(b.min[1] - contact[1]), `${leg.node} lowest point`).toBeLessThan(0.05);
      let sx = 0;
      let sz = 0;
      let n = 0;
      for (let i = 0; i < tris.length; i += 3) {
        if (tris[i + 1] < b.min[1] + 0.03) {
          sx += tris[i];
          sz += tris[i + 2];
          n++;
        }
      }
      expect(Math.abs(sx / n - contact[0]), `${leg.node} lateral`).toBeLessThan(0.1);
      expect(Math.abs(sz / n - contact[2]), `${leg.node} station`).toBeLessThan(0.1);
      expect(leg.retractAngleDeg).toBeGreaterThan(45);
    }
    expect(manifest.gear.map((g) => g.id).sort()).toEqual(['mainL', 'mainR', 'nose']);
  });

  it('hides the retracted gear inside the airframe', () => {
    const m = model();
    const moving = new Set(manifest.gear.map((g) => g.node));
    const flames = flameNodes();
    const fixed: number[] = [];
    for (const [name, node] of m.nodes) {
      if (moving.has(name) || flames.has(name)) continue;
      for (const v of node.triangles) fixed.push(v);
    }
    const solid = new Float32Array(fixed);
    for (const leg of manifest.gear) {
      const stowed = rotateAbout(subtree(m, leg.node), leg.pivot, leg.retractAxis, leg.retractAngleDeg);
      for (const p of sampleSurface(stowed, 0.2)) {
        if (insideSolid(solid, p) || distanceToMesh(solid, p) <= 0.04) continue;
        // Outside every closed body by more than 4 cm: only allowed inside an intake duct's air
        // passage (an open tube, so never "inside"), where the duct's floor lies under it.
        expect(hitsBelow(solid, p), `${leg.node} shows at ${p.map((x) => x.toFixed(2)).join(', ')}`).toBe(true);
      }
    }
  });

  it('puts the wing tips on the hull points of the data file (within 0.3 m)', () => {
    const tris = airframe();
    const { min, max } = bounds(tris);
    for (const side of ['wingtipL', 'wingtipR'] as const) {
      const hull = toModel(data.geometry.hull.find((h) => h.id === side)?.pos ?? [0, 0, 0]);
      const extreme = side === 'wingtipL' ? max[0] : min[0];
      expect(Math.abs(extreme - hull[0]), `${side} span`).toBeLessThan(0.3);
      // Station: the middle of the outermost part (a launch rail or tip pod runs along the tip;
      // its pointed nose adds vertices at one end, so the middle, not the vertex mean).
      let zMin = Infinity;
      let zMax = -Infinity;
      let lowY = Infinity;
      let highY = -Infinity;
      for (let i = 0; i < tris.length; i += 3) {
        const out = side === 'wingtipL' ? extreme - tris[i] : tris[i] - extreme;
        if (out < 0.05) {
          zMin = Math.min(zMin, tris[i + 2]);
          zMax = Math.max(zMax, tris[i + 2]);
        }
        if (out < 1.0) {
          lowY = Math.min(lowY, tris[i + 1]);
          highY = Math.max(highY, tris[i + 1]);
        }
      }
      expect(Math.abs((zMin + zMax) / 2 - hull[2]), `${side} station`).toBeLessThan(0.3);
      expect(hull[1], `${side} height`).toBeGreaterThan(lowY - 0.3);
      expect(hull[1], `${side} height`).toBeLessThan(highY + 0.3);
    }
  });

  it('agrees with the other hull points of the data file', () => {
    const tris = airframe();
    const tolerance = (h: string): number | undefined =>
      h === 'nose'
        ? 0.05
        : ['tail', 'belly', 'finTip', 'finTipL', 'finTipR'].includes(h) || h.startsWith('tailplaneTip') || h.startsWith('ventralFin')
          ? 0.3
          : undefined;
    let checked = 0;
    for (const h of data.geometry.hull) {
      const limit = tolerance(h.id);
      if (limit === undefined) continue;
      checked++;
      expect(distanceToMesh(tris, toModel(h.pos)), `hull point ${h.id}`).toBeLessThan(limit);
    }
    expect(checked).toBeGreaterThanOrEqual(4);
  });

  it('puts each engine thrust point at the centre of its nozzle exit', () => {
    if (!fighter) throw new Error('no fighter block');
    data.geometry.engines.forEach((e, i) => {
      const p = toModel(e);
      const nozzle = fighter.nozzles.find((n) => n.engine === i);
      expect(nozzle, `nozzle of engine ${i}`).toBeDefined();
      if (!nozzle) return;
      const ring = nozzle.petals.map((x) => x.pivot);
      const cx = ring.reduce((a, q) => a + q[0], 0) / ring.length;
      const cy = ring.reduce((a, q) => a + q[1], 0) / ring.length;
      const hingeRadius = Math.hypot(ring[0][0] - cx, ring[0][1] - cy);
      // On the nozzle axis, behind the petal hinge ring, inside the ring's radius.
      expect(Math.hypot(p[0] - cx, p[1] - cy), `engine ${i} off axis`).toBeLessThan(0.1 * hingeRadius + 0.02);
      expect(p[2]).toBeLessThan(ring[0][2]);
      expect(ring[0][2] - p[2]).toBeLessThan(1.5);
      const distance = distanceToMesh(airframe(), p);
      expect(distance).toBeGreaterThan(0.15 * hingeRadius);
      expect(distance).toBeLessThan(hingeRadius * 1.2);
    });
  });

  it('has no flipped neighbours and no inside-out bodies', () => {
    const tris = airframe();
    const audit = auditOrientation(tris);
    expect(audit.inconsistentEdges).toBe(0);
    expect(audit.closedComponents).toBeGreaterThan(10);
    // Closed bodies enclose a positive volume; the zero-volume pieces are the wing root caps that
    // meet on the centre line inside the fuselage (two coincident faces).
    for (const v of insideOutVolumes(tris)) expect(Math.abs(v)).toBeLessThan(1e-3);
  });

  it('uses only neutral greys and metals, and the flame colours only in the flame', () => {
    const m = model();
    for (const name of m.materials) expect([...AIRFRAME_MATERIALS, ...FLAME_MATERIALS]).toContain(name);
    expect(m.materials).toContain('tyre');
    expect(m.materials.some((x) => x === 'canopy' || x === 'canopyGold')).toBe(true);
    for (const f of FLAME_MATERIALS) expect(m.materials).toContain(f);
  });
});

describe('fighter model f35a trailing edge', () => {
  // The F-35A's wing carries leading-edge flaps and one flaperon per side on the trailing edge;
  // separate outboard ailerons are on the F-35C's folding outer wing only.
  it('has one flaperon per side, from the inboard end of the trailing edge to near the tip, and no aileron', () => {
    const m = models.get('f35a');
    if (!m) throw new Error('model not loaded');
    expect([...m.nodes.keys()].filter((name) => name.includes('aileron'))).toEqual([]);
    const fighter = AIRCRAFT_MODELS.f35a.fighter;
    const trailing = (fighter?.surfaces ?? []).map((s) => s.node).filter((node) => /flaperon|aileron|flap_/.test(node));
    expect(trailing.sort()).toEqual(['flaperon_l', 'flaperon_r']);
    const halfSpan = AIRCRAFT_DATA.f35a.published.wingSpanM / 2;
    for (const [node, side] of [
      ['flaperon_l', 1],
      ['flaperon_r', -1],
    ] as const) {
      const box = bounds(subtree(m, node));
      // Model frame: +X is left, so the left flaperon lies at positive X.
      const inner = Math.min(side * box.min[0], side * box.max[0]);
      const outer = Math.max(side * box.min[0], side * box.max[0]);
      expect(inner).toBeLessThan(2.0);
      expect(outer).toBeGreaterThan(halfSpan - 0.3);
    }
  });
});
