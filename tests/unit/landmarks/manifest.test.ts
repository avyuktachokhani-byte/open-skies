import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANDMARKS_BY_ID } from '@/data/landmarks';
import { LANDMARK_MODEL_IDS, LANDMARK_MODELS } from '@/data/landmarkModels';
import { ShapeSet, shapeChord, shapeProblems } from '@/engine/world/landmarks/shapes';
import {
  builtProblems,
  definitionIds,
  definitionProblems,
  glbPath,
  groundDistanceM,
  loadDefinition,
  manifestEntry,
} from '../../../scripts/build-models/landmarks/definitions';
import { checkDimensions, readGlb, summarise, type GlbSummary } from '../../../scripts/build-models/landmarks/measure';
import { LANDMARK_BUDGET, type LandmarkDefinition } from '../../../scripts/build-models/landmarks/types';

interface Loaded {
  def: LandmarkDefinition;
  bytes: Uint8Array;
  summary: GlbSummary;
}

const cache = new Map<string, Promise<Loaded>>();
function load(id: string): Promise<Loaded> {
  let pending = cache.get(id);
  if (pending === undefined) {
    pending = (async () => {
      const def = await loadDefinition(id);
      const bytes = new Uint8Array(readFileSync(glbPath(id)));
      return { def, bytes, summary: summarise(await readGlb(bytes)) };
    })();
    cache.set(id, pending);
  }
  return pending;
}

/** Recursively compares numbers to a tolerance (the manifest rounds to micrometres). */
function expectClose(actual: unknown, expected: unknown, path = ''): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(Math.abs((actual as number) - expected), path).toBeLessThan(2e-6);
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, path).toBe(expected.length);
    expected.forEach((value, i) => expectClose((actual as unknown[])[i], value, `${path}[${i}]`));
    return;
  }
  if (typeof expected === 'object' && expected !== null) {
    const keys = Object.keys(expected).filter((k) => (expected as Record<string, unknown>)[k] !== undefined);
    expect(Object.keys(actual as object).sort(), path).toEqual(keys.sort());
    for (const key of keys) expectClose((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
    return;
  }
  expect(actual, path).toEqual(expected);
}

describe('landmark model manifest', () => {
  it('has exactly the models defined in scripts/build-models/landmarks/models', () => {
    expect([...LANDMARK_MODEL_IDS].sort()).toEqual(definitionIds());
    expect(LANDMARK_MODEL_IDS).toEqual(expect.arrayContaining(['eiffel-tower', 'pyramids-of-giza', 'golden-gate-bridge']));
  });

  for (const id of definitionIds()) {
    describe(id, () => {
      it('is a valid definition of a man-made landmark of the list, anchored near its list coordinate', async () => {
        const { def } = await load(id);
        expect(definitionProblems(def, id)).toEqual([]);
        const listed = LANDMARKS_BY_ID.get(id);
        expect(listed?.kind).not.toBe('natural');
        // Our three anchors are the structures' centres, a few tens of metres from the list point.
        expect(groundDistanceM(listed?.latDeg ?? 0, listed?.lonDeg ?? 0, def.anchor.latDeg, def.anchor.lonDeg)).toBeLessThan(60);
      });

      it('stays within the triangle, byte and node budgets', async () => {
        const { def, bytes, summary } = await load(id);
        expect(builtProblems(def, summary, bytes.byteLength)).toEqual([]);
        expect(summary.triangles).toBeLessThanOrEqual(LANDMARK_BUDGET.triangles);
        expect(bytes.byteLength).toBeLessThanOrEqual(LANDMARK_BUDGET.bytes);
        expect(summary.nodes).toBeLessThanOrEqual(LANDMARK_BUDGET.nodes);
      });

      it('matches its published dimensions, measured on the GLB the game loads', async () => {
        const { def, summary } = await load(id);
        const checks = checkDimensions(def.dimensions, summary);
        expect(checks.length).toBeGreaterThanOrEqual(4);
        for (const check of checks) {
          expect(Math.abs(check.actual - check.expected), check.what).toBeLessThanOrEqual(check.toleranceM);
        }
      });

      it('has a manifest entry that describes the GLB on disk and the definition', async () => {
        const { def, bytes, summary } = await load(id);
        expectClose(LANDMARK_MODELS[id], manifestEntry(def, summary, bytes.byteLength));
        expect(LANDMARK_MODELS[id].collision.every((shape) => shapeProblems(shape).length === 0)).toBe(true);
      });

      it('is what the definition builds today (the GLB is not stale)', async () => {
        const { def, bytes } = await load(id);
        const { glb } = await def.build().toGlb();
        expect(glb.byteLength).toBe(bytes.byteLength);
        expect(Buffer.from(glb).equals(Buffer.from(bytes))).toBe(true);
      });

      it('has collision that reaches the top of the model and stays within its footprint', async () => {
        const { def, summary } = await load(id);
        const set = new ShapeSet(def.collision);
        let top = -Infinity;
        for (const shape of set.shapes) {
          // Highest point of the shape: its chord over a grid on its horizontal bounds
          // (the grid includes the middle, where apexes and spires are).
          for (let i = 0; i <= 8; i++) {
            for (let k = 0; k <= 8; k++) {
              const chord = shapeChord(shape, shape.minX + ((shape.maxX - shape.minX) * i) / 8, shape.minZ + ((shape.maxZ - shape.minZ) * k) / 8);
              if (chord !== null) top = Math.max(top, chord[1]);
            }
          }
          expect(shape.minX).toBeGreaterThan(summary.bounds.min[0] - 3);
          expect(shape.maxX).toBeLessThan(summary.bounds.max[0] + 3);
          expect(shape.minZ).toBeGreaterThan(summary.bounds.min[2] - 3);
          expect(shape.maxZ).toBeLessThan(summary.bounds.max[2] + 3);
        }
        expect(Math.abs(top - summary.bounds.max[1])).toBeLessThan(1);
      });
    });
  }
});
