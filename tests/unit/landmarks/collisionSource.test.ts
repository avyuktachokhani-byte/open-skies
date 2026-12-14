import { describe, expect, it } from 'vitest';
import { LANDMARK_MODELS } from '@/data/landmarkModels';
import { geodeticToEcef } from '@/lib/geo/ecef';
import type { Vec3 } from '@/lib/geo/wgs84';
import { LandmarkCollisionSource, placedShapeSet } from '@/engine/world/landmarks/collisionSource';
import { modelPointToGeodetic, modelToEcef, placeOnGround } from '@/engine/world/landmarks/placement';
import type { LandmarkModelEntry } from '@/engine/world/landmarks/types';

/** Places a manifest entry with every ground sample at `ground` (and each part's at partGround[i]). */
function placed(entry: LandmarkModelEntry, ground: number, partGround: number[] = []) {
  const placement = placeOnGround(
    entry,
    entry.placement.samples.map(() => ground),
    entry.placement.parts.map((part, i) => part.samples.map(() => partGround[i] ?? ground)),
  );
  const source = new LandmarkCollisionSource();
  source.set({ id: entry.id, frame: placement.frame, shapes: placedShapeSet(entry.collision, placement.partOffsets) });
  return { source, placement };
}

type Frame = ReturnType<typeof placed>['placement']['frame'];

/** Geodetic position of the model-frame ground point (x, z). */
function at(frame: Frame, x: number, z: number) {
  return modelPointToGeodetic(frame, [x, z]);
}

function ray(frame: Frame, from: Vec3, to: Vec3): { origin: Vec3; dir: Vec3; length: number } {
  const a = modelToEcef(frame, from, [0, 0, 0]);
  const b = modelToEcef(frame, to, [0, 0, 0]);
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = Math.hypot(...d);
  return { origin: a, dir: [d[0] / length, d[1] / length, d[2] / length], length };
}

describe('landmark collision on the globe', () => {
  const bridge = LANDMARK_MODELS['golden-gate-bridge'];
  const WATER = -32.17;

  it('lets an aircraft fly under the Golden Gate Bridge deck and stops it at the deck and the towers', () => {
    const { source, placement } = placed(bridge, WATER);
    const { frame } = placement;
    const mid = at(frame, 0, 0);
    // Nothing at or below 40 m above the water at mid-span; the deck top above it.
    expect(source.heightAt(mid.latRad, mid.lonRad, WATER + 40)).toBeUndefined();
    const deck = source.heightAt(mid.latRad, mid.lonRad);
    expect(deck).toBeDefined();
    expect((deck ?? 0) - WATER).toBeGreaterThan(75.5);
    expect((deck ?? 0) - WATER).toBeLessThan(78);
    // Flying across the strait 35 m above the water, under mid-span: no hit.
    const under = ray(frame, [-1500, 35, 0], [1500, 35, 0]);
    expect(source.raycast(under.origin, under.dir, under.length)).toBeNull();
    // Same line at 100 m: through the south tower's legs.
    const tower = ray(frame, [-1500, 100, -640.1], [1500, 100, -640.1]);
    const hit = source.raycast(tower.origin, tower.dir, tower.length);
    expect(hit?.source).toBe('landmarks');
    // The west leg's outer face is 17.5 m west of the centre line (+X is west).
    expect(hit?.distance).toBeCloseTo(1500 - 17.5, 0);
    // Along the bridge just above the roadway: the deck box is entered at once.
    const along = ray(frame, [0, 90, -100], [0, 60, -100]);
    expect(source.raycast(along.origin, along.dir, along.length)?.distance).toBeGreaterThan(10);
  });

  it('places each Giza building on its own ground and follows the pyramid faces', () => {
    const giza = LANDMARK_MODELS['pyramids-of-giza'];
    const partNames = giza.placement.parts.map((p) => p.node);
    const ground = partNames.map((name) => (name === 'khafre' ? 86 : name === 'sphinx' ? 40 : 76));
    const { source, placement } = placed(giza, 76, ground);
    expect(placement.partOffsets.get('khafre')).toBeCloseTo(10, 9);
    expect(placement.partOffsets.get('sphinx')).toBeCloseTo(-36, 9);
    const { frame } = placement;
    // Khufu's summit platform is 138.5 m above its base.
    const top = at(frame, 0, 0);
    expect((source.heightAt(top.latRad, top.lonRad) ?? 0) - 76).toBeCloseTo(138.5, 1);
    // Halfway up the east face (50 m from the centre): the face line of a 146.6 m apex over a
    // 115.165 m half-base, 51.84 degrees.
    const face = at(frame, -50, 0);
    const expected = ((115.165 - 50) * 146.6) / 115.165;
    expect((source.heightAt(face.latRad, face.lonRad) ?? 0) - 76).toBeCloseTo(expected, 0);
    // Khafre's summit, 10 m higher ground.
    const khafre = at(frame, 335.8, -352.3);
    expect((source.heightAt(khafre.latRad, khafre.lonRad) ?? 0) - 86).toBeCloseTo(136.4, 1);
    // A glide down onto Khufu's west face touches it where the face is.
    const glide = ray(frame, [400, 200, 0], [0, 50, 0]);
    const hit = source.raycast(glide.origin, glide.dir, glide.length);
    expect(hit).not.toBeNull();
    const t = (hit?.distance ?? 0) / glide.length;
    const x = 400 - 400 * t;
    const y = 200 - 150 * t;
    expect(y).toBeCloseTo(((115.165 - x) * 146.6) / 115.165, 0);
  });

  it('hits the Eiffel Tower antenna from above and not the open air beside it', () => {
    const eiffel = LANDMARK_MODELS['eiffel-tower'];
    const { source, placement } = placed(eiffel, 80);
    const { frame } = placement;
    const centre = at(frame, 0, 0);
    expect((source.heightAt(centre.latRad, centre.lonRad) ?? 0) - 80).toBeCloseTo(330, 3);
    const origin = geodeticToEcef(centre.latRad, centre.lonRad, 800, [0, 0, 0]);
    const down: Vec3 = [-frame.up[0], -frame.up[1], -frame.up[2]];
    expect(source.raycast(origin, down, 1000)?.distance).toBeCloseTo(800 - 80 - 330, 1);
    // 120 m from the centre at 150 m: outside the shaft (20 m half-width at 115.7 m).
    const beside = at(frame, 120, 0);
    expect(source.heightAt(beside.latRad, beside.lonRad, 80 + 150)).toBeUndefined();
  });

  it('asks the layer to place landmarks through ensureLoaded and forgets removed ones', async () => {
    const calls: number[] = [];
    const source = new LandmarkCollisionSource((_lat, _lon, radius) => {
      calls.push(radius);
      return Promise.resolve(true);
    });
    await expect(source.ensureLoaded(0, 0, 1200)).resolves.toBe(true);
    expect(calls).toEqual([1200]);
    const { placement } = placed(bridge, 0);
    source.set({ id: 'a', frame: placement.frame, shapes: placedShapeSet(bridge.collision, placement.partOffsets) });
    expect(source.ids).toEqual(['a']);
    source.remove('a');
    const mid = modelPointToGeodetic(placement.frame, [0, 0]);
    expect(source.heightAt(mid.latRad, mid.lonRad)).toBeUndefined();
  });
});
