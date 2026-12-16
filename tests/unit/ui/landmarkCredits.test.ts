/**
 * The About & credits screen lists where every landmark model's dimensions, positions and
 * orientation come from. Those sources live in the model definitions
 * (scripts/build-models/landmarks/models/<id>.ts), which are build-time code (they import the
 * glTF writer) and cannot go into the page bundle, so src/data/landmarkModelSources.ts is a
 * generated copy of them, written by the landmarks CLI (scripts/build-models/landmarks/index.ts)
 * together with the manifest (src/data/landmarkModels.ts). This test only checks that the
 * committed copy is current: it never writes a file.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDefinition, MODEL_SOURCES_PATH, modelSourcesSource } from '../../../scripts/build-models/landmarks/definitions';
import type { LandmarkDefinition } from '../../../scripts/build-models/landmarks/types';
import { LANDMARK_MODEL_SOURCES } from '@/data/landmarkModelSources';
import { LANDMARK_MODEL_IDS } from '@/data/landmarkModels';

describe('landmark model credits', () => {
  it('src/data/landmarkModelSources.ts is the sources of every model in the manifest, as the definitions give them', async () => {
    const defs: LandmarkDefinition[] = [];
    for (const id of LANDMARK_MODEL_IDS) defs.push(await loadDefinition(id));
    expect(
      readFileSync(MODEL_SOURCES_PATH, 'utf8'),
      'out of date: run npx tsx scripts/build-models/landmarks/index.ts (it writes the file with the manifest)',
    ).toBe(modelSourcesSource(defs));
  });

  it('gives every model at least one linkable source', () => {
    expect(Object.keys(LANDMARK_MODEL_SOURCES).sort()).toEqual([...LANDMARK_MODEL_IDS].sort());
    for (const id of LANDMARK_MODEL_IDS) {
      const sources = LANDMARK_MODEL_SOURCES[id];
      expect(sources.length, id).toBeGreaterThan(0);
      for (const source of sources) expect(source.url, `${id}: ${source.label}`).toMatch(/^https:\/\//);
    }
  });
});
