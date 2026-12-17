import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MeshKit } from '@/engine/render/cockpit/build/kit';
import { buildCab, mirrorBand } from '@/engine/render/cockpit/build/cab';
import { PAINTERS } from '@/engine/render/cockpit/instruments/painters';
import { COCKPIT_LAYOUTS } from '@/engine/render/cockpit/layouts';
import {
  REQUIRED_ROLES,
  facetNormal,
  facetPoint,
  type ControlPositions,
  type InstrumentRole,
  type PartSpec,
} from '@/engine/render/cockpit/layouts/types';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { isFighterId, type AircraftId } from '@/sim/types';

const IDS = Object.keys(AIRCRAFT_DATA) as AircraftId[];

const NEUTRAL: ControlPositions = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flapIndex: 0, gearDown: true, speedbrake: 0, brake: 0 };

/** Where a point given in a part's mesh frame ends up in the cockpit for some control positions. */
function partPoint(part: PartSpec, controls: Partial<ControlPositions>, local: Vector3): Vector3 {
  const c = { ...NEUTRAL, ...controls };
  const m = new Matrix4().makeTranslation(part.pivot[0], part.pivot[1], part.pivot[2]);
  for (const motion of part.motions) {
    const amount = motion.amount(c);
    const axis = new Vector3(...motion.axis);
    const step = motion.type === 'rotate' ? new Matrix4().makeRotationAxis(axis.normalize(), amount) : new Matrix4().makeTranslation(axis.multiplyScalar(amount));
    m.multiply(step);
  }
  return local.clone().applyMatrix4(m);
}

/** The centre of a part's geometry in its mesh frame. */
function partCentre(part: PartSpec): Vector3 {
  const kit = new MeshKit();
  part.build(kit);
  const geometry = kit.toGeometry();
  geometry.computeBoundingBox();
  const centre = new Vector3();
  geometry.boundingBox?.getCenter(centre);
  return centre;
}

// Civil types. The fighters are single-seat (one stick, one pair of pedals, a flap lever only
// where there are flap positions to select): fighterLayouts.test.ts checks them.
describe.each(IDS.filter((id) => !isFighterId(id)))('%s cockpit layout', (id) => {
  const layout = COCKPIT_LAYOUTS[id];
  const data = AIRCRAFT_DATA[id];

  it('is the layout of this type and says what it is', () => {
    expect(layout.aircraft).toBe(id);
    expect(layout.description.length).toBeGreaterThan(40);
    expect(layout.instrumentFit.length).toBeGreaterThan(5);
    expect(layout.restLookPitch).toBeLessThan(0);
    expect(layout.restLookPitch).toBeGreaterThan((-25 * Math.PI) / 180);
  });

  it('has every required instrument (gear only where it retracts)', () => {
    const roles = new Set<InstrumentRole>(layout.surfaces.flatMap((s) => s.faces.flatMap((f) => f.roles)));
    for (const role of REQUIRED_ROLES) {
      if (role === 'gear' && !data.geometry.gearRetractable) {
        continue;
      }
      expect(roles.has(role), `${id} lacks ${role}`).toBe(true);
    }
  });

  it('paints every face with a painter of its surface, inside the canvas, at the painter aspect', () => {
    for (const surface of layout.surfaces) {
      const painters = PAINTERS[surface.painter];
      for (const face of surface.faces) {
        const painter = painters[face.id];
        expect(painter, `${surface.id}/${face.id}`).toBeDefined();
        const [x, y, w, h] = face.rect;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(surface.canvasWidth);
        expect(y + h).toBeLessThanOrEqual(surface.canvasHeight);
        if (painter !== undefined) {
          expect(Math.abs(w / h - painter.width / painter.height) / (painter.width / painter.height)).toBeLessThan(0.02);
        }
        expect(face.height / face.width).toBeCloseTo(h / w, 6);
      }
      expect(surface.hz).toBeGreaterThanOrEqual(10);
      expect(surface.hz).toBeLessThanOrEqual(30);
    }
  });

  it('puts every instrument face ahead of the pilot, inside the cab, facing the eye', () => {
    const eye = new Vector3(data.geometry.eye[1], 0, 0);
    for (const surface of layout.surfaces) {
      for (const face of surface.faces) {
        const centre = new Vector3(...facetPoint(face.facet, face.u, face.v));
        expect(centre.z, face.id).toBeLessThan(-0.4);
        expect(centre.z, face.id).toBeGreaterThan(-1.3);
        expect(Math.abs(centre.x), face.id).toBeLessThan(1.05);
        expect(centre.y, face.id).toBeLessThan(0.3);
        const toEye = eye.clone().sub(centre).normalize();
        expect(new Vector3(...facetNormal(face.facet)).dot(toEye), face.id).toBeGreaterThan(0.5);
      }
    }
  });

  it('builds a closed cab and structure with finite geometry', () => {
    const band = mirrorBand(layout.cab.band);
    expect(band.segments.filter((s) => s === 'glass').length).toBeGreaterThanOrEqual(3);
    const kit = new MeshKit();
    buildCab(kit, layout.cab);
    layout.build(kit);
    expect(kit.triangles).toBeGreaterThan(200);
    const positions = kit.toGeometry().getAttribute('position');
    for (let i = 0; i < positions.count * 3; i += 1) {
      expect(Number.isFinite(positions.array[i])).toBe(true);
    }
  });

  it('has the moving controls the type has', () => {
    const roles = layout.parts.map((p) => p.role);
    expect(roles.filter((r) => r === 'pitchRoll').length).toBeGreaterThanOrEqual(2);
    expect(roles.filter((r) => r === 'pedals').length).toBe(4);
    expect(roles).toContain('throttle');
    expect(roles).toContain('flapLever');
    expect(roles.includes('gearLever')).toBe(data.geometry.gearRetractable);
    expect(roles.includes('speedbrake')).toBe(data.hasSpoilers);
    expect(new Set(layout.parts.map((p) => p.id)).size).toBe(layout.parts.length);
  });

  it('moves the controls the right way', () => {
    const probe = new Vector3(0, 0.1, 0.2);
    const pitchRoll = layout.parts.filter((p) => p.role === 'pitchRoll');
    for (const part of pitchRoll) {
      // Pulling back moves the stick / yoke aft (+z).
      expect(partPoint(part, { pitch: 1 }, probe).z, part.id).toBeGreaterThan(partPoint(part, { pitch: -1 }, probe).z + 0.01);
    }
    // Rolling right moves the top of the stick / wheel to the right.
    expect(pitchRoll.some((part) => partPoint(part, { roll: 1 }, probe).x > partPoint(part, { roll: -1 }, probe).x + 0.02)).toBe(true);
    for (const part of layout.parts.filter((p) => p.role === 'throttle')) {
      const top = new Vector3(0, 0.1, 0);
      expect(partPoint(part, { throttle: 1 }, top).z, part.id).toBeLessThan(partPoint(part, { throttle: 0 }, top).z - 0.01);
    }
    for (const part of layout.parts.filter((p) => p.role === 'pedals')) {
      const sign = part.id.endsWith('R') ? 1 : -1;
      // Right rudder: right pedal forward (-z), left pedal aft.
      const forward = partPoint(part, { yaw: -sign }, new Vector3()).z - partPoint(part, { yaw: sign }, new Vector3()).z;
      expect(forward, part.id).toBeGreaterThan(0.05);
    }
    const flap = layout.parts.find((p) => p.role === 'flapLever');
    if (flap !== undefined) {
      const centre = partCentre(flap);
      const travel = partPoint(flap, { flapIndex: data.flaps.length - 1 }, centre).distanceTo(partPoint(flap, { flapIndex: 0 }, centre));
      expect(travel).toBeGreaterThan(0.005);
    }
    const gear = layout.parts.find((p) => p.role === 'gearLever');
    if (gear !== undefined) {
      const centre = partCentre(gear);
      expect(partPoint(gear, { gearDown: true }, centre).y).toBeLessThan(partPoint(gear, { gearDown: false }, centre).y - 0.01);
    }
    const speedbrake = layout.parts.find((p) => p.role === 'speedbrake');
    if (speedbrake !== undefined) {
      const top = new Vector3(0, 0.1, 0);
      expect(partPoint(speedbrake, { speedbrake: 1 }, top).z).toBeGreaterThan(partPoint(speedbrake, { speedbrake: 0 }, top).z + 0.01);
    }
  });
});

describe('cockpit layouts', () => {
  it('covers every flyable type', () => {
    expect(Object.keys(COCKPIT_LAYOUTS).sort()).toEqual([...IDS].sort());
  });

  it('placards the flap detents with the aircraft data labels', () => {
    for (const id of ['da62', 'b789'] as const) {
      const texts = new Set(COCKPIT_LAYOUTS[id].labels.map((l) => l.text));
      for (const flap of AIRCRAFT_DATA[id].flaps) {
        expect(texts.has(flap.label), `${id} ${flap.label}`).toBe(true);
      }
    }
    // Airbus: one placard per lever detent (1 and 1+F share one).
    const a320 = new Set(COCKPIT_LAYOUTS.a320neo.labels.map((l) => l.text));
    for (const label of ['0', '1', '2', '3', 'FULL']) {
      expect(a320.has(label)).toBe(true);
    }
  });
});
