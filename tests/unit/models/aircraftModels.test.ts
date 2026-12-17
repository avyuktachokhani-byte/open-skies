import { beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { AIRCRAFT_MODELS } from '@/data/modelManifest';
import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS } from '@/sim/aircraft/data';
import { CIVIL_AIRCRAFT_IDS, type AircraftId, type Vec3 } from '@/sim/types';
import {
  auditOrientation,
  bounds,
  distanceToMesh,
  insideSolid,
  loadModel,
  outwardFraction,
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

const models = new Map<AircraftId, LoadedModel>();

beforeAll(async () => {
  // The civil types. The fighters have their own file (fighterModels.test.ts): this block asks for
  // separate flaps and ailerons, a single rudder, spoiler pairs, a nacelle under each engine and
  // the civil livery names, which their airframes do not have.
  for (const id of CIVIL_AIRCRAFT_IDS) {
    models.set(id, await loadModel(join(process.cwd(), 'public', 'models', `${id}.glb`)));
  }
});

// Civil types only; see fighterModels.test.ts for the fighters.
describe.each(CIVIL_AIRCRAFT_IDS.map((id) => [id] as const))('aircraft model %s', (id) => {
  const data = AIRCRAFT_DATA[id];
  const stance = AIRCRAFT_DIMENSIONS[id].stance;
  const manifest = AIRCRAFT_MODELS[id];
  const model = (): LoadedModel => {
    const m = models.get(id);
    if (!m) throw new Error('model not loaded');
    return m;
  };

  it('parses and stays inside the triangle and byte budgets', () => {
    const m = model();
    expect(m.triangleCount).toBeGreaterThan(1000);
    expect(m.triangleCount).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(m.bytes).toBeLessThanOrEqual(MAX_BYTES);
    expect(manifest.triangles).toBe(m.triangleCount);
    expect(manifest.bytes).toBe(m.bytes);
    expect(manifest.url).toBe(`/models/${id}.glb`);
  });

  it('matches the published span and length within 3 %', () => {
    const { min, max } = bounds(model().triangles);
    const span = max[0] - min[0];
    const length = max[2] - min[2];
    expect(Math.abs(span - data.published.wingSpanM) / data.published.wingSpanM).toBeLessThan(0.03);
    expect(Math.abs(length - data.published.lengthM) / data.published.lengthM).toBeLessThan(0.03);
    // Symmetric about the plane of symmetry.
    expect(Math.abs(max[0] + min[0])).toBeLessThan(0.02);
    // The nose is at the data file's nose point.
    const nose = toModel(data.geometry.hull.find((h) => h.id === 'nose')?.pos ?? [0, 0, 0]);
    expect(Math.abs(max[2] - nose[2])).toBeLessThan(0.05);
  });

  it('stands as tall as published when parked on its gear (within 3 %)', () => {
    // Published height is measured from the ground with the aircraft parked: body pitch
    // `groundPitchDeg`, CG `cgHeightM` above the ground. Height of a model point above the
    // ground is then cgHeight + z_model * sin(pitch) + y_model * cos(pitch).
    const theta = stance.groundPitchDeg * DEG;
    const tris = model().triangles;
    let top = -Infinity;
    let low = Infinity;
    for (let i = 0; i < tris.length; i += 3) {
      const h = stance.cgHeightM + tris[i + 2] * Math.sin(theta) + tris[i + 1] * Math.cos(theta);
      if (h > top) top = h;
      if (h < low) low = h;
    }
    expect(Math.abs(top - data.published.heightM) / data.published.heightM).toBeLessThan(0.03);
    // The gear is modelled at full strut extension, so the tyres reach the static deflection below the parked ground plane.
    expect(Math.abs(low + stance.gearStaticDeflectionM)).toBeLessThan(0.05);
  });

  it('has every animatable node, at rest in the identity pose', () => {
    const m = model();
    const required = ['gear_nose', 'gear_main_l', 'gear_main_r', 'flap_l', 'flap_r', 'aileron_l', 'aileron_r', 'rudder'];
    for (let i = 1; i <= (data.published.engine.kind === 'piston' ? data.published.engine.count : 0); i++) required.push(`prop_${i}`);
    if (data.hasSpoilers) required.push('spoiler_l', 'spoiler_r');
    for (const name of required) expect(m.nodes.has(name), `node ${name}`).toBe(true);
    expect(m.nodes.has('elevator') || (m.nodes.has('elevator_l') && m.nodes.has('elevator_r'))).toBe(true);
    for (const node of m.nodes.values()) {
      expect(node.rotation).toEqual([0, 0, 0, 1]);
      expect(node.scale).toEqual([1, 1, 1]);
    }
    expect(manifest.props.length).toBe(data.published.engine.kind === 'piston' ? data.published.engine.count : 0);
    expect(manifest.spoilers.length > 0).toBe(data.hasSpoilers);
    expect(manifest.gearRetractable).toBe(data.geometry.gearRetractable);
  });

  it('manifest pivots and axes agree with the file', () => {
    const m = model();
    const hinged = [...manifest.flaps, ...manifest.ailerons, ...manifest.elevators, manifest.rudder, ...manifest.spoilers];
    const entries: { node: string; pivot: readonly number[]; axis: readonly number[] }[] = [
      ...hinged,
      ...manifest.gear.map((g) => ({ node: g.node, pivot: g.pivot, axis: g.retractAxis })),
      ...manifest.props.map((p) => ({ node: p.node, pivot: p.hub, axis: p.axis })),
    ];
    expect(new Set(entries.map((e) => e.node)).size).toBe(entries.length);
    for (const e of entries) {
      const node = m.nodes.get(e.node);
      expect(node, `node ${e.node}`).toBeDefined();
      if (!node) continue;
      for (let k = 0; k < 3; k++) expect(Math.abs(node.origin[k] - e.pivot[k])).toBeLessThan(1e-3);
      expect(Math.abs(Math.hypot(e.axis[0], e.axis[1], e.axis[2]) - 1)).toBeLessThan(1e-3);
      expect(node.triangles.length).toBeGreaterThan(0);
    }
    for (const h of hinged) expect(h.maxDeg).toBeGreaterThan(h.minDeg);
    // Left / right pairs mirror each other: a mirrored rotation is about -mirror(axis).
    for (const h of hinged.filter((x) => x.node.includes('_l'))) {
      const other = hinged.find((x) => x.node === h.node.replace('_l', '_r'));
      expect(other, `mirror of ${h.node}`).toBeDefined();
      if (!other) continue;
      expect(other.pivot[0]).toBeCloseTo(-h.pivot[0], 3);
      expect(other.axis[0]).toBeCloseTo(h.axis[0], 4);
      expect(other.axis[1]).toBeCloseTo(-h.axis[1], 4);
      expect(other.axis[2]).toBeCloseTo(-h.axis[2], 4);
    }
    // Trailing edge down for a positive angle: the axis points inboard on the left wing.
    for (const h of [...manifest.flaps, ...manifest.ailerons, ...manifest.elevators]) {
      if (h.node.endsWith('_l') || h.node.includes('_l_')) expect(h.axis[0]).toBeLessThan(-0.5);
    }
    expect(manifest.rudder.axis[1]).toBeGreaterThan(0.5);
    for (const p of manifest.props) expect(p.axis).toEqual([0, 0, 1]);
    // Props are numbered from the left wing (+X) to the right.
    for (let i = 1; i < manifest.props.length; i++) expect(manifest.props[i].hub[0]).toBeLessThan(manifest.props[i - 1].hub[0]);
    const { min, max } = bounds(m.triangles);
    const radius = Math.max(
      ...[min, max].flatMap((a) => [min, max].flatMap((b) => [min, max].map((c) => Math.hypot(a[0], b[1], c[2])))),
    );
    expect(manifest.boundingRadiusM).toBeLessThanOrEqual(radius + 0.01);
    expect(manifest.boundingRadiusM).toBeGreaterThan(Math.max(data.published.wingSpanM, data.published.lengthM) * 0.45);
  });

  it('puts the tyres on the gear contact points of the data file (within 5 cm)', () => {
    const m = model();
    for (const leg of manifest.gear) {
      const contact = toModel(data.geometry.gear.find((g) => g.id === leg.id)?.pos ?? [0, 0, 0]);
      const tris = subtree(m, leg.node);
      const b = bounds(tris);
      expect(Math.abs(b.min[1] - contact[1]), `${leg.node} lowest point`).toBeLessThan(0.05);
      // The wheel group is centred on the contact point laterally and fore-aft.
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
      if (!manifest.gearRetractable) expect(leg.retractAngleDeg).toBe(0);
      else expect(leg.retractAngleDeg).toBeGreaterThan(60);
    }
    expect(manifest.gear.map((g) => g.id).sort()).toEqual(['mainL', 'mainR', 'nose']);
  });

  it.runIf(data.geometry.gearRetractable)('hides the retracted gear inside the airframe', () => {
    const m = model();
    // The airframe without the gear, and without the flaps: they travel, so the fixed
    // structure alone has to cover the stowed legs.
    const moving = new Set(manifest.gear.map((g) => g.node));
    const airframe: number[] = [];
    for (const [name, node] of m.nodes) {
      if (moving.has(name) || name.startsWith('flap')) continue;
      for (const v of node.triangles) airframe.push(v);
    }
    const solid = new Float32Array(airframe);
    for (const leg of manifest.gear) {
      const stowed = rotateAbout(subtree(m, leg.node), leg.pivot, leg.retractAxis, leg.retractAngleDeg);
      let worst = 0;
      for (const p of sampleSurface(stowed, 0.2)) {
        if (!insideSolid(solid, p)) worst = Math.max(worst, distanceToMesh(solid, p));
      }
      // Nothing of the stowed leg shows more than 4 cm proud of the skin.
      expect(worst, `${leg.node} protrusion`).toBeLessThan(0.04);
    }
  });

  it('puts the wing tips on the hull points of the data file (within 0.3 m)', () => {
    const tris = model().triangles;
    const { min, max } = bounds(tris);
    for (const side of ['wingtipL', 'wingtipR'] as const) {
      const hull = toModel(data.geometry.hull.find((h) => h.id === side)?.pos ?? [0, 0, 0]);
      const extreme = side === 'wingtipL' ? max[0] : min[0];
      expect(Math.abs(extreme - hull[0]), `${side} span`).toBeLessThan(0.3);
      // Station: mean of the outermost vertices (the tip chord) against the hull point.
      let sz = 0;
      let n = 0;
      let lowY = Infinity;
      let highY = -Infinity;
      for (let i = 0; i < tris.length; i += 3) {
        const out = side === 'wingtipL' ? extreme - tris[i] : tris[i] - extreme;
        if (out < 0.05) {
          sz += tris[i + 2];
          n++;
        }
        // Height: the hull point is ONE point on the tip; where the tip carries a winglet it
        // must lie within the winglet's height range (outermost metre of span).
        if (out < 1.0) {
          lowY = Math.min(lowY, tris[i + 1]);
          highY = Math.max(highY, tris[i + 1]);
        }
      }
      expect(Math.abs(sz / n - hull[2]), `${side} station`).toBeLessThan(0.3);
      expect(hull[1], `${side} height`).toBeGreaterThan(lowY - 0.3);
      expect(hull[1], `${side} height`).toBeLessThan(highY + 0.3);
    }
  });

  it('agrees with the other hull points of the data file', () => {
    const tris = model().triangles;
    const nearest = (p: [number, number, number]): number => distanceToMesh(tris, p);
    const tolerance: Record<string, number> = { nose: 0.05, tail: 0.3, finTip: 0.3, belly: 0.3 };
    for (const h of data.geometry.hull) {
      const limit = tolerance[h.id] ?? (h.id.startsWith('nacelleBottom') || h.id.startsWith('propArcBottom') ? 0.1 : undefined);
      if (limit === undefined) continue;
      expect(nearest(toModel(h.pos)), `hull point ${h.id}`).toBeLessThan(limit);
    }
    // Engines: prop hubs are node origins; turbofan intake centres sit inside the nacelle lip ring.
    data.geometry.engines.forEach((e, i) => {
      const p = toModel(e);
      if (data.published.engine.kind === 'piston') {
        const hub = manifest.props.find((x) => Math.abs(x.hub[0] - p[0]) < 1e-3);
        expect(hub, `prop hub ${i}`).toBeDefined();
        if (hub) expect(Math.hypot(hub.hub[1] - p[1], hub.hub[2] - p[2])).toBeLessThan(1e-3);
      } else {
        const bottom = data.geometry.hull.find((h) => h.id === (p[0] > 0 ? 'nacelleBottomL' : 'nacelleBottomR'));
        const radius = bottom ? bottom.pos[2] - e[2] : 0;
        expect(nearest(p)).toBeGreaterThan(radius * 0.15);
        expect(nearest(p)).toBeLessThan(radius);
      }
    });
  });

  it('has no inside-out surfaces', () => {
    const tris = model().triangles;
    const audit = auditOrientation(tris);
    // Neighbouring triangles never disagree about which side is out.
    expect(audit.inconsistentEdges).toBe(0);
    // Every watertight body (fuselage, wings, control surfaces, nacelles, wheels, ...) encloses a positive volume.
    expect(audit.closedComponents).toBeGreaterThan(10);
    expect(audit.insideOutComponents).toBe(0);
    // The only open sheets are the windows / paint patches lying on the fuselage, and they face outward.
    expect(audit.openTriangles / model().triangleCount).toBeLessThan(0.3);
    expect(audit.openTrianglesFacingInward).toBe(0);
    expect(audit.closedTriangles + audit.openTriangles).toBe(model().triangleCount);
    // Independent ray-parity check (see outwardFraction): the remainder are faces buried inside another body.
    expect(outwardFraction(tris, 500)).toBeGreaterThan(0.8);
  });

  it('uses only the neutral livery palette', () => {
    const allowed = ['paintWhite', 'paintGrey', 'antiGlare', 'glass', 'metal', 'darkMetal', 'strut', 'tyre', 'propBlade'];
    for (const name of model().materials) expect(allowed).toContain(name);
    expect(model().materials).toContain('paintWhite');
    expect(model().materials).toContain('glass');
    expect(model().materials).toContain('tyre');
  });
});
