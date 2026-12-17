/**
 * The civil aircraft fly bit-for-bit as they did at the base commit c19000c (design.md 2.7): the
 * fighter work added Mach tables, an afterburning engine and fly-by-wire laws to the same flight
 * model, behind branches the civil types never take. Each scenario of ./digest.ts is hashed and
 * compared with the golden digests that were generated from c19000c itself (see digest.ts for the
 * regeneration command; regenerating from any other commit defeats the test).
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIGEST_IDS, civilDigest, type CivilDigestFile } from './digest';

const golden = JSON.parse(readFileSync(new URL('./fixtures/civil-digests.json', import.meta.url), 'utf8')) as CivilDigestFile;

describe('civil flight model is unchanged since c19000c', () => {
  it('runs on the Node.js version the golden digests were made with', () => {
    // Math.sin, Math.pow and friends are only guaranteed to give the same bits on one V8 build. A
    // different Node major is not a reason to skip: regenerate the file from c19000c (digest.ts).
    expect(process.version.split('.')[0], `golden digests were generated on ${golden.node}; regenerate them from c19000c on ${process.version}`).toBe(
      golden.node.split('.')[0],
    );
    expect(golden.base).toBe('c19000c');
  });

  it.each(DIGEST_IDS)('%s: every scenario hashes exactly as at c19000c', (id) => {
    const now = civilDigest(id);
    const expected = golden.digests[id];
    expect(Object.keys(now).sort()).toEqual(Object.keys(expected).sort());
    for (const [scenario, digest] of Object.entries(expected)) {
      const actual = now[scenario];
      if (digest.windows !== undefined) {
        // Name the first 10 s window that differs, so a divergence can be found.
        const firstBad = digest.windows.findIndex((w, i) => actual.windows?.[i] !== w);
        expect(firstBad, `${id} ${scenario}: first differing 10 s window`).toBe(-1);
      }
      expect(actual.hash, `${id} ${scenario}`).toBe(digest.hash);
    }
  });
});
