/**
 * Landmarks in the running game.
 *
 * Default run (fixture world, no network): a copy of the Golden Gate Bridge model is injected
 * through the e2e hook (`window.__openSkies.landmarks.inject`) 6 km south of the fixture origin
 * with its deck running east-west, on the fixture's flat 0 m ground. The layer must place it,
 * draw it and register its collision; the aircraft then flies under the main span without a
 * crash and into the north leg of a tower, which is an obstacle crash.
 *
 * Offline globe (no network): the Eiffel Tower model loads near the aircraft, stands on the
 * flat ellipsoid and is solid.
 *
 * @live (OPEN_SKIES_LIVE=1): the three modelled landmarks at their real places on the real
 * terrain: the model is loaded and shown, it stands on the terrain the test reads itself at the
 * placement samples, a downward ray hits it at its modelled height, and a screenshot and the
 * measured numbers (<id>.png, <id>.txt) are kept in the test output directory.
 *
 * @live walk: every model in the manifest, one after another in one session (the aircraft is
 * placed near each in turn): placed on the terrain, shown, a downward ray onto its highest
 * point hits the landmark there, and nothing logs an error.
 */
import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { LANDMARK_MODEL_IDS, LANDMARK_MODELS } from '../../src/data/landmarkModels';
import { LANDMARKS_BY_ID } from '../../src/data/landmarks';
import { anchorFrame, modelPointToGeodetic } from '../../src/engine/world/landmarks/placement';
import { ShapeSet } from '../../src/engine/world/landmarks/shapes';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import type { LandmarkModelEntry } from '../../src/engine/world/landmarks/types';
import { DAYTIME, measureImage, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const METRES_PER_DEG_LAT = 110_575;
const METRES_PER_DEG_LON = 111_320 * Math.cos((FIXTURE.originLatDeg * Math.PI) / 180);

function northOf(latDeg: number): number {
  return (latDeg - FIXTURE.originLatDeg) * METRES_PER_DEG_LAT;
}

function eastOf(lonDeg: number): number {
  return (lonDeg - FIXTURE.originLonDeg) * METRES_PER_DEG_LON;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  // Building tile downloads for tiles the aircraft has left (in the live world, the default
  // start's tiles after the spawn) are cancelled on purpose (net::ERR_ABORTED), as in
  // buildings.spec.ts; nothing else may fail.
  expect(watch.problems.badResponses.filter((line) => !line.startsWith('net::ERR_ABORTED https://tiles.openfreemap.org/'))).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
}

function landmarkStatus(page: Page, id: string) {
  return page.evaluate((wanted) => window.__openSkies?.landmarks?.status.find((s) => s.id === wanted) ?? null, id);
}

async function waitShown(page: Page, id: string, timeout: number): Promise<void> {
  await page.waitForFunction(
    (wanted) => window.__openSkies?.landmarks?.status.some((s) => s.id === wanted && s.state === 'shown') === true,
    id,
    { timeout },
  );
}

async function spawn(page: Page, latDeg: number, lonDeg: number, headingDeg: number, aglM: number): Promise<void> {
  const result = await page.evaluate((request) => window.__openSkies?.spawn(request), {
    latDeg,
    lonDeg,
    headingDeg,
    mode: 'air' as const,
    aglM,
  });
  expect(result?.released).toBe(true);
  expect(result?.mode).toBe('air');
}

function downRay(page: Page, latDeg: number, lonDeg: number, fromM: number) {
  return page.evaluate(
    ({ lat, lon, from }) => window.__openSkies?.ground.raycast(lat, lon, from, 0, -90, 2000) ?? null,
    { lat: latDeg, lon: lonDeg, from: fromM },
  );
}

/** Advances in steps until `done` holds, or `maxSeconds` have passed. */
async function advanceUntil(
  page: Page,
  maxSeconds: number,
  step: number,
  done: (sample: { latDeg: number; lonDeg: number; altM: number; crashCount: number; crashed: string | null }) => boolean,
): Promise<boolean> {
  for (let elapsed = 0; elapsed < maxSeconds; elapsed += step) {
    const sample = await page.evaluate(async (s) => {
      const hook = window.__openSkies;
      if (hook === undefined) {
        throw new Error('hook missing');
      }
      await hook.advance(s);
      const t = hook.telemetry;
      const state = hook.state;
      return { latDeg: t.latDeg, lonDeg: t.lonDeg, altM: t.altEllipsoidM, crashCount: state.crashCount, crashed: state.crashed };
    }, step);
    if (done(sample)) {
      return true;
    }
  }
  return false;
}

test.describe('landmarks in the fixture world', () => {
  test('an injected bridge is placed, drawn and solid: flown under, crashed into, removed', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same simulation on every screen; run once.');
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=fixture');
    await page.waitForFunction(() => window.__openSkies?.landmarks !== undefined, undefined, { timeout: 120_000 });
    await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
    await page.evaluate(() => window.__openSkies?.setRealtime(false));
    expect(await page.evaluate(() => window.__openSkies?.layers)).toContain('landmarks');
    expect(await page.evaluate(() => window.__openSkies?.ground.sources)).toContain('landmarks');
    // The real landmarks are thousands of kilometres away: none is loaded.
    expect(await page.evaluate(() => window.__openSkies?.landmarks?.status.length)).toBe(0);

    const deckNorthM = -6000;
    const anchor = fixturePointDeg(0, deckNorthM);
    const bridge: LandmarkModelEntry = {
      ...LANDMARK_MODELS['golden-gate-bridge'],
      id: 'test-bridge',
      anchor,
      // Model +Z (the bridge axis) points east; model +X (left of the axis) points north.
      headingDeg: 90,
    };
    await page.evaluate((entry) => window.__openSkies?.landmarks?.inject(entry), bridge);
    await waitShown(page, 'test-bridge', 120_000);
    const status = await landmarkStatus(page, 'test-bridge');
    expect(status).toMatchObject({ injected: true, state: 'shown', groundM: 0, originHeightM: 0, partOffsets: {} });
    expect(status?.distanceM ?? 0).toBeGreaterThan(5_900);
    expect(status?.distanceM ?? 0).toBeLessThan(6_100);

    // Collision, read through the same probe the flight model uses.
    const onDeck = await downRay(page, anchor.latDeg, anchor.lonDeg, 300);
    expect(onDeck?.source).toBe('landmarks');
    expect(onDeck?.heightM ?? 0).toBeGreaterThan(75);
    expect(onDeck?.heightM ?? 0).toBeLessThan(79);
    const underside = await page.evaluate(
      ({ latDeg, lonDeg }) => window.__openSkies?.ground.raycast(latDeg, lonDeg, 10, 0, 90, 200) ?? null,
      anchor,
    );
    expect(underside?.source).toBe('landmarks');
    const deckBottomM = underside?.heightM ?? 0;
    expect(deckBottomM).toBeGreaterThan(60);
    // Below the deck the surface is the fixture's ground.
    expect(await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.sampleHeight(latDeg, lonDeg, 50), anchor)).toBe(0);
    const beside = fixturePointDeg(0, deckNorthM + 80);
    expect((await downRay(page, beside.latDeg, beside.lonDeg, 300))?.source).not.toBe('landmarks');
    const tower = await downRay(page, fixturePointDeg(640.1, deckNorthM + 13.7).latDeg, fixturePointDeg(640.1, deckNorthM + 13.7).lonDeg, 400);
    expect(tower?.source).toBe('landmarks');
    expect(tower?.heightM ?? 0).toBeGreaterThan(225);

    // Drawn: a view from the north-east shows the model inside the frustum and on screen.
    await page.evaluate(() => window.__openSkies?.setAircraftVisible(false));
    const view = fixturePointDeg(1500, deckNorthM + 1800);
    await page.evaluate((v) => window.__openSkies?.camera.pin({ ...v, heightM: 160, headingDeg: 220, pitchDeg: -4 }), view);
    await waitFrames(page, 4);
    await page.waitForFunction(() => window.__openSkies?.landmarks?.status.find((s) => s.id === 'test-bridge')?.visible === true, undefined, {
      timeout: 30_000,
    });
    const shot = await page.screenshot({ path: info.outputPath('fixture-bridge.png') });
    const image = await measureImage(context, shot);
    expect(image.distinctColours).toBeGreaterThan(20);
    await page.evaluate(() => {
      window.__openSkies?.camera.unpin();
      window.__openSkies?.setAircraftVisible(true);
    });

    // 1. Level at 30 m along the axis' perpendicular through mid-span: under the deck, no crash.
    const start = fixturePointDeg(0, deckNorthM + 1700);
    await spawn(page, start.latDeg, start.lonDeg, 180, 30);
    let highest = 0;
    let lowest = Number.POSITIVE_INFINITY;
    const passed = await advanceUntil(page, 60, 0.5, (s) => {
      highest = Math.max(highest, s.altM);
      lowest = Math.min(lowest, s.altM);
      return s.crashCount > 0 || northOf(s.latDeg) < deckNorthM - 300;
    });
    expect(passed).toBe(true);
    let state = await page.evaluate(() => window.__openSkies?.state);
    expect(state?.crashCount).toBe(0);
    expect(state?.crashed).toBeNull();
    expect(highest).toBeLessThan(deckBottomM - 15);
    expect(lowest).toBeGreaterThan(15);

    // 2. Level at 100 m into the east tower: an obstacle crash at the north leg's face.
    const run = fixturePointDeg(640.1, deckNorthM + 1700);
    await spawn(page, run.latDeg, run.lonDeg, 180, 100);
    let wreck = { latDeg: 0, lonDeg: 0 };
    expect(
      await advanceUntil(page, 60, 0.25, (s) => {
        wreck = s;
        return s.crashCount === 1;
      }),
    ).toBe(true);
    state = await page.evaluate(() => window.__openSkies?.state);
    expect(state?.crashed).toBe('obstacle');
    // The leg (7.6 m wide, centred 13.7 m north of the axis) has its north face 17.5 m north of it.
    expect(northOf(wreck.latDeg) - deckNorthM).toBeGreaterThan(10);
    expect(northOf(wreck.latDeg) - deckNorthM).toBeLessThan(17.5 + 20);
    expect(Math.abs(eastOf(wreck.lonDeg) - 640.1)).toBeLessThan(15);

    // 3. Removed: no model, no collision.
    await page.evaluate(() => window.__openSkies?.landmarks?.remove('test-bridge'));
    expect(await landmarkStatus(page, 'test-bridge')).toBeNull();
    expect((await downRay(page, anchor.latDeg, anchor.lonDeg, 300))?.source).not.toBe('landmarks');

    await expectClean(page, watch);
    expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
  });
});

test.describe('landmarks on the offline globe', () => {
  test('a real landmark loads with no network, stands on the flat ellipsoid and is solid', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same placement on every screen; run once.');
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=offline');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('offline');
    const entry = LANDMARK_MODELS['eiffel-tower'];
    const at = offsetDeg(entry.anchor.latDeg, entry.anchor.lonDeg, 135, 3000);
    await spawn(page, at.latDeg, at.lonDeg, 315, 400);
    await page.evaluate(() => window.__openSkies?.setRealtime(false));
    await waitShown(page, 'eiffel-tower', 120_000);
    const status = await landmarkStatus(page, 'eiffel-tower');
    expect(status).toMatchObject({ injected: false, state: 'shown', groundM: 0, originHeightM: 0 });
    // Only the landmark the aircraft is near is loaded.
    expect(await page.evaluate(() => window.__openSkies?.landmarks?.status.map((s) => s.id))).toEqual(['eiffel-tower']);
    expect(await page.evaluate(() => window.__openSkies?.landmarks?.nearest?.id)).toBe('eiffel-tower');
    const top = await downRay(page, entry.anchor.latDeg, entry.anchor.lonDeg, 600);
    expect(top?.source).toBe('landmarks');
    expect(top?.heightM ?? 0).toBeCloseTo(330, 0);
    await expectClean(page, watch);
    expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
  });
});

interface LivePlace {
  id: 'eiffel-tower' | 'golden-gate-bridge' | 'pyramids-of-giza';
  /** Where the aircraft waits: bearing (degrees from north) and distance from the anchor, metres. */
  spawnBearingDeg: number;
  spawnDistanceM: number;
  /** Point probed with a downward ray (model frame x, z) and the model height expected there. */
  probe: { x: number; z: number; heightM: number; toleranceM: number };
  /**
   * The terrain at (at least) this fraction of the main ground samples lies within `withinM`
   * of the model's ground. All of them on the flat Champ de Mars and on the water of the Golden
   * Gate; at Giza the ring 170 m around Khufu is on a plateau that drops 17 m to the north-east.
   */
  ground: { withinM: number; fraction: number };
  /** World clock for the picture: around local noon, so the camera has the sun behind it. */
  timeIso: string;
  /** Camera for the screenshot: bearing and distance from the anchor, height above the model's ground, pitch. */
  camera: { bearingDeg: number; distanceM: number; heightM: number; pitchDeg: number };
}

const LIVE_PLACES: LivePlace[] = [
  {
    id: 'eiffel-tower',
    spawnBearingDeg: 135,
    spawnDistanceM: 3000,
    probe: { x: 0, z: 0, heightM: 330, toleranceM: 1 },
    ground: { withinM: 4, fraction: 1 },
    timeIso: '2026-06-21T10:00:00Z',
    camera: { bearingDeg: 128, distanceM: 750, heightM: 120, pitchDeg: 4 },
  },
  {
    id: 'golden-gate-bridge',
    spawnBearingDeg: 100,
    spawnDistanceM: 3500,
    probe: { x: 0, z: 0, heightM: 77, toleranceM: 2 },
    ground: { withinM: 1, fraction: 1 },
    timeIso: '2026-06-21T19:00:00Z',
    camera: { bearingDeg: 110, distanceM: 2600, heightM: 220, pitchDeg: -3 },
  },
  {
    id: 'pyramids-of-giza',
    spawnBearingDeg: 120,
    spawnDistanceM: 3000,
    probe: { x: 0, z: 0, heightM: 138.5, toleranceM: 1 },
    ground: { withinM: 4, fraction: 0.75 },
    timeIso: '2026-06-21T07:30:00Z',
    camera: { bearingDeg: 150, distanceM: 1300, heightM: 140, pitchDeg: -5 },
  },
];

/** Point at a bearing and distance from another (good to a metre over a few km). */
function offsetDeg(latDeg: number, lonDeg: number, bearingDeg: number, distanceM: number): { latDeg: number; lonDeg: number } {
  const b = (bearingDeg * Math.PI) / 180;
  return {
    latDeg: latDeg + (distanceM * Math.cos(b)) / 111_132,
    lonDeg: lonDeg + (distanceM * Math.sin(b)) / (111_320 * Math.cos((latDeg * Math.PI) / 180)),
  };
}

/** Model-frame (x left of the heading, z along it) point to degrees. */
function modelPointDeg(entry: LandmarkModelEntry, x: number, z: number): { latDeg: number; lonDeg: number } {
  const h = (entry.headingDeg * Math.PI) / 180;
  const east = z * Math.sin(h) - x * Math.cos(h);
  const north = z * Math.cos(h) + x * Math.sin(h);
  return offsetDeg(entry.anchor.latDeg, entry.anchor.lonDeg, (Math.atan2(east, north) * 180) / Math.PI, Math.hypot(east, north));
}

function rule(values: number[], kind: 'median' | 'min' | 'max' | 'mean'): number {
  const sorted = [...values].sort((a, b) => a - b);
  switch (kind) {
    case 'min':
      return sorted[0];
    case 'max':
      return sorted[sorted.length - 1];
    case 'mean':
      return sorted.reduce((sum, v) => sum + v, 0) / sorted.length;
    case 'median': {
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
  }
}

test.describe('@live landmarks at their real places', () => {
  for (const place of LIVE_PLACES) {
    test(`${place.id}: loaded, standing on the terrain, solid, on screen`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Run once.');
      const entry = LANDMARK_MODELS[place.id];
      const watch = watchPage(page);
      await page.goto('/?e2e=1&world=open');
      await waitUntilReady(page);
      expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
      await page.evaluate((iso) => window.__openSkies?.setTime(iso), place.timeIso);

      const at = offsetDeg(entry.anchor.latDeg, entry.anchor.lonDeg, place.spawnBearingDeg, place.spawnDistanceM);
      await spawn(page, at.latDeg, at.lonDeg, (place.spawnBearingDeg + 180) % 360, 400);
      await page.evaluate(() => window.__openSkies?.setRealtime(false));
      await waitShown(page, place.id, 180_000);

      // Placed on the finest terrain (zoom 14) around the model.
      await page.waitForFunction(
        (id) => (window.__openSkies?.landmarks?.status.find((s) => s.id === id)?.terrainLevel ?? 0) >= 14,
        place.id,
        { timeout: 120_000 },
      );
      // Let a re-placement on finer terrain (checked every 2 s) happen before measuring.
      await page.waitForTimeout(3_000);
      const status = await landmarkStatus(page, place.id);
      expect(status?.state).toBe('shown');
      const groundM = status?.groundM ?? Number.NaN;

      // Measured first, asserted after the numbers and the picture are saved.
      // The terrain the test reads itself at the main samples.
      const heights = await page.evaluate(
        (points) => points.map((p) => window.__openSkies?.terrain.heightAt(p.latDeg, p.lonDeg) ?? Number.NaN),
        status?.samples ?? [],
      );
      const spread = Math.max(...heights.map((h) => Math.abs(h - groundM)));
      const near = heights.filter((h) => Math.abs(h - groundM) <= place.ground.withinM).length / heights.length;
      // The terrain at each separately placed part's own samples.
      const parts = [];
      for (const part of entry.placement.parts) {
        const partHeights = await page.evaluate(
          (points) => points.map((p) => window.__openSkies?.terrain.heightAt(p.latDeg, p.lonDeg) ?? Number.NaN),
          part.samples.map(([x, z]) => modelPointDeg(entry, x, z)),
        );
        const offset = status?.partOffsets[part.node] ?? Number.NaN;
        parts.push({ node: part.node, offset, ground: rule(partHeights, part.rule), baseY: part.baseY });
      }
      // A downward ray onto the model.
      const probe = modelPointDeg(entry, place.probe.x, place.probe.z);
      const hit = await downRay(page, probe.latDeg, probe.lonDeg, groundM + place.probe.heightM + 200);
      const hitAboveGround = (hit?.heightM ?? Number.NaN) - groundM;

      await writeFile(
        info.outputPath(`${place.id}.txt`),
        `${place.id}: ground ${groundM.toFixed(1)} m (ellipsoid), samples within ${spread.toFixed(1)} m ` +
          `(${(near * 100).toFixed(0)} % within ${place.ground.withinM} m), ` +
          `terrain level ${status?.terrainLevel}, ray hit ${hit?.source} ${hitAboveGround.toFixed(1)} m above ground` +
          (parts.length > 0 ? `, parts ${parts.map((p) => `${p.node} ${p.offset >= 0 ? '+' : ''}${p.offset.toFixed(1)} m`).join(', ')}` : '') +
          `\nterrain at the samples: ${heights.map((h) => h.toFixed(1)).join(' ')}\n`,
      );

      // A picture from a typical viewpoint, kept with the test output.
      const eye = offsetDeg(entry.anchor.latDeg, entry.anchor.lonDeg, place.camera.bearingDeg, place.camera.distanceM);
      await page.evaluate(() => window.__openSkies?.setAircraftVisible(false));
      await page.evaluate(
        (v) => window.__openSkies?.camera.pin(v),
        {
          ...eye,
          heightM: groundM + place.camera.heightM,
          headingDeg: (place.camera.bearingDeg + 180) % 360,
          pitchDeg: place.camera.pitchDeg,
        },
      );
      expect(await page.evaluate(() => window.__openSkies?.waitForScenery(180_000))).toBe(true);
      await waitFrames(page, 4);
      await page.screenshot({ path: info.outputPath(`${place.id}.png`) });
      expect((await landmarkStatus(page, place.id))?.visible).toBe(true);

      // The runtime placed the model on that terrain by its rule, and the terrain under the
      // samples lies within a few metres of the model's ground.
      expect(heights.every((h) => Number.isFinite(h))).toBe(true);
      expect(Math.abs(rule(heights, entry.placement.rule) - groundM)).toBeLessThan(0.5);
      expect(near).toBeGreaterThanOrEqual(place.ground.fraction);
      expect(status?.originHeightM ?? Number.NaN).toBeCloseTo(groundM - entry.placement.baseY, 3);
      for (const part of parts) {
        expect(Math.abs(groundM - entry.placement.baseY + part.offset + part.baseY - part.ground), part.node).toBeLessThan(0.5);
      }
      // The ray hits the model at its modelled height above that ground.
      expect(hit?.source).toBe('landmarks');
      expect(Math.abs(hitAboveGround - place.probe.heightM)).toBeLessThanOrEqual(place.probe.toleranceM);
      await expectClean(page, watch);
    });
  }
});

/**
 * The highest point of each group of a model's collision shapes, found on a grid over the
 * group's extent: the main shapes (key '') and those of each separately placed part (key: the
 * part's node), which the layer lifts by that part's offset at run time. Model-frame (x, z)
 * and the height there above the model origin, before any part offset.
 */
function highestPoints(entry: LandmarkModelEntry): Map<string, { x: number; z: number; heightM: number }> {
  const groups = new Map<string, typeof entry.collision[number][]>();
  for (const shape of entry.collision) {
    const key = shape.part ?? '';
    groups.set(key, [...(groups.get(key) ?? []), shape]);
  }
  const tops = new Map<string, { x: number; z: number; heightM: number }>();
  for (const [key, shapes] of groups) {
    const set = new ShapeSet(shapes);
    const x0 = Math.min(...set.shapes.map((sh) => sh.minX));
    const x1 = Math.max(...set.shapes.map((sh) => sh.maxX));
    const z0 = Math.min(...set.shapes.map((sh) => sh.minZ));
    const z1 = Math.max(...set.shapes.map((sh) => sh.maxZ));
    const samples: { x: number; z: number; heightM: number }[] = [];
    const steps = 200;
    for (let i = 0; i <= steps; i += 1) {
      for (let j = 0; j <= steps; j += 1) {
        const x = x0 + ((x1 - x0) * i) / steps;
        const z = z0 + ((z1 - z0) * j) / steps;
        const h = set.heightAt(x, z);
        if (h !== undefined) {
          samples.push({ x, z, heightM: h });
        }
      }
    }
    if (samples.length === 0) {
      continue;
    }
    // The middle of the top (not an edge of it, where a thin board or a needle is easily missed):
    // of the samples within 0.3 m of the highest, the one nearest their centroid.
    const highest = Math.max(...samples.map((p) => p.heightM));
    const plateau = samples.filter((p) => p.heightM >= highest - 0.3);
    const cx = plateau.reduce((sum, p) => sum + p.x, 0) / plateau.length;
    const cz = plateau.reduce((sum, p) => sum + p.z, 0) / plateau.length;
    tops.set(key, plateau.reduce((a, b) => (Math.hypot(a.x - cx, a.z - cz) <= Math.hypot(b.x - cx, b.z - cz) ? a : b)));
  }
  return tops;
}

test.describe('@live every landmark model', () => {
  test('walk: each model is placed, shown and solid at its top, with no errors', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Run once.');
    test.setTimeout(120_000 + 240_000 * LANDMARK_MODEL_IDS.length);
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
    const lines: string[] = [];
    const failures: string[] = [];
    for (const id of LANDMARK_MODEL_IDS) {
      const entry = LANDMARK_MODELS[id];
      const tops = highestPoints(entry);
      expect(tops.size, `${id}: has collision`).toBeGreaterThan(0);
      // Wait where the landmark's suggested view looks from (or south-east of it), 2 km out.
      const view = LANDMARKS_BY_ID.get(id)?.suggestedView;
      const bearing = view === undefined ? 135 : (view.headingDeg + 180) % 360;
      const at = offsetDeg(entry.anchor.latDeg, entry.anchor.lonDeg, bearing, Math.max(2_000, entry.boundingRadiusM + 600));
      await page.evaluate(() => window.__openSkies?.setRealtime(true));
      await spawn(page, at.latDeg, at.lonDeg, (bearing + 180) % 360, 500);
      await page.evaluate(() => window.__openSkies?.setRealtime(false));
      await waitShown(page, id, 180_000);
      // Placed on the finest terrain, re-placement (every 2 s) done.
      await page.waitForFunction(
        (wanted) => (window.__openSkies?.landmarks?.status.find((s) => s.id === wanted)?.terrainLevel ?? 0) >= 14,
        id,
        { timeout: 120_000 },
      );
      await page.waitForTimeout(3_000);
      const status = await landmarkStatus(page, id);
      const groundM = status?.groundM ?? Number.NaN;
      // The highest of the main shapes and the parts, each part lifted by its run-time offset.
      let top = { x: 0, z: 0, heightM: Number.NEGATIVE_INFINITY, part: '' };
      for (const [part, t] of tops) {
        const heightM = t.heightM + (part === '' ? 0 : (status?.partOffsets[part] ?? Number.NaN));
        if (heightM > top.heightM) {
          top = { ...t, heightM, part };
        }
      }
      // Exactly where the layer puts that model point (a flat local plane is metres off 4 km out).
      const geo = modelPointToGeodetic(anchorFrame((entry.anchor.latDeg * Math.PI) / 180, (entry.anchor.lonDeg * Math.PI) / 180, 0, entry.headingDeg), [top.x, top.z]);
      const point = { latDeg: (geo.latRad * 180) / Math.PI, lonDeg: (geo.lonRad * 180) / Math.PI };
      // Heights in the model frame: above the model origin, which is baseY below the ground.
      const originM = groundM - entry.placement.baseY;
      const terrainM = await page.evaluate(({ lat, lon }) => window.__openSkies?.terrain.heightAt(lat, lon) ?? null, {
        lat: point.latDeg,
        lon: point.lonDeg,
      });
      const hit = await downRay(page, point.latDeg, point.lonDeg, Math.max(originM + top.heightM, terrainM ?? originM) + 150);
      const aboveOrigin = (hit?.heightM ?? Number.NaN) - originM;
      // A model whose highest collision is a surface at or under the terrain there (a waterfall's
      // river, 30 m elevation data holding the gorge a little higher) is hit only where it lies
      // above the terrain: the ray then meets the terrain.
      const terrainAboveOrigin = terrainM === null ? Number.NEGATIVE_INFINITY : terrainM - originM;
      const expectedM = Math.max(top.heightM, terrainAboveOrigin);
      const expectedSource = top.heightM >= terrainAboveOrigin ? 'landmarks' : 'terrain';
      const line =
        `${id}: ${status?.state}, ground ${groundM.toFixed(1)} m (ellipsoid), terrain level ${status?.terrainLevel}, ` +
        `top ${top.heightM.toFixed(1)} m at (${top.x.toFixed(0)}, ${top.z.toFixed(0)})${top.part === '' ? '' : ` (part ${top.part})`}, ` +
        `terrain there ${terrainAboveOrigin.toFixed(1)} m, ray hit ${hit?.source ?? 'nothing'} at ${aboveOrigin.toFixed(1)} m`;
      lines.push(line);
      // Near the top: the grid point is within a few decimetres of the true top, which on a
      // sloped top (a pyramid's apex) moves the height a little.
      const toleranceM = Math.max(2, 0.02 * expectedM);
      const sourceOk = hit?.source === expectedSource || Math.abs(top.heightM - terrainAboveOrigin) < toleranceM;
      if (status?.state !== 'shown' || !Number.isFinite(groundM) || !sourceOk || Math.abs(aboveOrigin - expectedM) > toleranceM) {
        failures.push(line);
      }
    }
    await writeFile(info.outputPath('walk.txt'), `${lines.join('\n')}\n`);
    expect(failures).toEqual([]);
    await expectClean(page, watch);
  });
});
