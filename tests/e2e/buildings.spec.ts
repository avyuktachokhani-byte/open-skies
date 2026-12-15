/**
 * OpenStreetMap buildings (OpenFreeMap vector tiles), extruded and collidable.
 *
 * Default run (no internet): the fixture and offline worlds have no OSM buildings and never ask
 * the tile server for anything.
 * @live (npm run test:e2e:live): Manhattan around the Empire State Building with the real tiles.
 */
import { expect, test, type Page } from '@playwright/test';
import { geoidUndulation } from '../../src/lib/geo/geoid';
import { DAYTIME, expectCreditsVisible, waitFrames, waitUntilReady, watchPage } from './helpers';

const TILE_HOST = 'tiles.openfreemap.org';
/**
 * Empire State Building, axis of the mooring mast and antenna (OpenStreetMap building parts). Our
 * landmark model stands there and replaces the OSM parts of the lot; its antenna is a thin mast
 * (radius 2 m at the 381 m roof, 0.6 m at the 443.2 m tip), so the point must be on the axis.
 */
const ESB = { latDeg: 40.7484198, lonDeg: -73.9856692 };
const DEG_LAT_M = 111_320;

test.describe('buildings outside the open world', () => {
  for (const world of ['fixture', 'offline'] as const) {
    test(`the ${world} world has no OSM buildings and never asks for building tiles`, async ({ page }) => {
      const watch = watchPage(page);
      await page.goto(`/?e2e=1&world=${world}`);
      await waitUntilReady(page);
      await waitFrames(page, 10);
      expect(await page.evaluate(() => window.__openSkies?.buildings === undefined)).toBe(true);
      expect(await page.evaluate(() => window.__openSkies?.ground.sources)).not.toContain('buildings');
      expect(watch.thirdPartyHosts.has(TILE_HOST)).toBe(false);
    });
  }
});

/** Waits until the buildings layer has loaded everything it wants around the focus. */
async function waitForBuildings(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const buildings = window.__openSkies?.buildings;
      return buildings !== undefined && buildings.idle && buildings.stats.tiles > 0;
    },
    undefined,
    { timeout: 300_000, polling: 1_000 },
  );
}

/** A point near (latDeg, lonDeg) with no building on it, searched outwards on a 5 m grid. */
async function findStreet(page: Page, latDeg: number, lonDeg: number): Promise<{ latDeg: number; lonDeg: number; heightM: number }> {
  const street = await page.evaluate(
    ({ latDeg, lonDeg, degLatM }) => {
      const hook = window.__openSkies;
      if (hook === undefined) {
        throw new Error('hook missing');
      }
      const metresPerDegLon = degLatM * Math.cos((latDeg * Math.PI) / 180);
      for (let ring = 0; ring <= 30; ring += 1) {
        for (let i = -ring; i <= ring; i += 1) {
          for (let j = -ring; j <= ring; j += 1) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== ring) {
              continue;
            }
            const lat = latDeg + (i * 5) / degLatM;
            const lon = lonDeg + (j * 5) / metresPerDegLon;
            const terrain = hook.terrain.heightAt(lat, lon);
            const surface = hook.ground.sampleHeight(lat, lon);
            if (terrain !== null && surface === terrain) {
              return { latDeg: lat, lonDeg: lon, heightM: terrain };
            }
          }
        }
      }
      return null;
    },
    { latDeg, lonDeg, degLatM: DEG_LAT_M },
  );
  expect(street, 'a street near the point').not.toBeNull();
  return street ?? { latDeg, lonDeg, heightM: Number.NaN };
}

test.describe('@live buildings', () => {
  test('Manhattan: buildings stream in around the Empire State Building, collide, and are plausible', async ({ page }) => {
    test.setTimeout(600_000);
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    expect(await page.evaluate(() => window.__openSkies?.layers)).toContain('buildings');
    expect(await page.evaluate(() => window.__openSkies?.ground.sources)).toEqual(expect.arrayContaining(['terrain', 'buildings']));

    await page.evaluate(
      ({ esb, time }) => {
        const hook = window.__openSkies;
        hook?.setTime(time);
        hook?.setFocus({ latDeg: esb.latDeg, lonDeg: esb.lonDeg, heightM: 600 });
        hook?.camera.pin({ latDeg: esb.latDeg - 0.016, lonDeg: esb.lonDeg - 0.006, heightM: 320, headingDeg: 20, pitchDeg: -8 });
      },
      { esb: ESB, time: DAYTIME },
    );
    // Collision first: what physics asks for before it trusts the ground.
    expect(await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.ensureLoaded(latDeg, lonDeg, 1_000), ESB)).toBe(true);
    await waitForBuildings(page);
    await waitFrames(page, 5);

    const stats = await page.evaluate(() => window.__openSkies?.buildings?.stats);
    const tallest = (await page.evaluate(() => window.__openSkies?.buildings?.tallest(10))) ?? [];
    if (stats === undefined) {
      throw new Error('buildings hook missing');
    }
    console.log(
      `\nManhattan buildings: ${stats.tiles} tiles, ${stats.buildings} buildings, ${stats.triangles} triangles ` +
        `(budget ${stats.triangleBudget}, pinned ${stats.pinnedTriangles}, ring ${stats.radiusM} m), ${(stats.meshBytes / 1e6).toFixed(1)} MB mesh, ` +
        `${(stats.downloadedBytes / 1e6).toFixed(1)} MB downloaded (${stats.built} tiles built), build ${stats.meanBuildMs.toFixed(1)} ms mean / ` +
        `${stats.maxBuildMs.toFixed(1)} ms max per tile, decode ${stats.meanDecodeMs.toFixed(1)} ms, worker ${stats.worker}`,
    );
    console.log(
      `Tallest roofs (ellipsoidal m / height m): ${tallest
        .map((b) => `${b.roofM.toFixed(0)}/${b.heightM} at ${b.latDeg.toFixed(4)},${b.lonDeg.toFixed(4)}`)
        .join('; ')}`,
    );
    expect(stats.failed).toBe(0);
    expect(stats.worker).toBe(true);
    expect(stats.template).toMatch(/^https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/);
    expect(stats.tiles).toBeGreaterThanOrEqual(4);
    // Midtown and the surrounding blocks hold tens of thousands of footprints.
    expect(stats.buildings).toBeGreaterThan(15_000);
    // Tiles pinned for collision (ensureLoaded) count first and are never dropped.
    expect(stats.triangles).toBeLessThanOrEqual(Math.max(stats.triangleBudget, stats.pinnedTriangles));
    // Tiles are built once each (plus the ones left behind at the start position), not loaded
    // and dropped over and over at the edge of the budget.
    expect(stats.built).toBeLessThan(stats.tiles * 3 + 10);
    // Supertalls: Central Park Tower (472 m), One Vanderbilt, 432 Park (the ESB is our landmark model, not OSM).
    expect(tallest.length).toBe(10);
    expect(tallest[0].roofM).toBeGreaterThan(400);
    expect(tallest[0].roofM).toBeLessThan(520);
    expect(tallest.filter((b) => b.roofM > 300).length).toBeGreaterThanOrEqual(8);

    const street = await findStreet(page, ESB.latDeg - 0.0012, ESB.lonDeg - 0.0004);
    const esb = await page.evaluate(
      ({ latDeg, lonDeg }) => {
        const hook = window.__openSkies;
        return {
          top: hook?.ground.sampleHeight(latDeg, lonDeg) ?? null,
          roof: hook?.ground.sampleHeight(latDeg, lonDeg, 400) ?? null,
          terrain: hook?.terrain.heightAt(latDeg, lonDeg) ?? null,
          ray: hook?.ground.raycast(latDeg, lonDeg, 1_500, 0, -90, 3_000) ?? null,
        };
      },
      ESB,
    );
    if (esb.top === null || esb.roof === null || esb.terrain === null) {
      throw new Error('no ground at the Empire State Building');
    }
    const geoid = geoidUndulation(ESB.latDeg, ESB.lonDeg);
    console.log(
      `Empire State Building: ground ${esb.terrain.toFixed(1)} m ellipsoidal (${(esb.terrain - geoid).toFixed(1)} m MSL); ` +
        `highest surface ${esb.top.toFixed(1)} m (${(esb.top - esb.terrain).toFixed(0)} m above ground); ` +
        `highest surface below 400 m ${esb.roof.toFixed(1)} m (${(esb.roof - esb.terrain).toFixed(0)} m above ground); ` +
        `street ${street.heightM.toFixed(1)} m at ${street.latDeg.toFixed(5)},${street.lonDeg.toFixed(5)}`,
    );
    // Our landmark model (the OSM parts of the lot are excluded under it): the 381 m roof of the
    // mast (102nd floor) and, on the mast axis, the antenna to 443.2 m.
    expect(esb.roof - esb.terrain).toBeGreaterThan(360);
    expect(esb.roof - esb.terrain).toBeLessThan(410);
    expect(esb.top - esb.terrain).toBeGreaterThan(420);
    expect(esb.top - esb.terrain).toBeLessThan(460);

    // A ray from the sky stops on the building (our landmark model), where heightAt says the top is.
    expect(esb.ray?.source).toBe('landmarks');
    expect(esb.ray?.heightM ?? Number.NaN).toBeCloseTo(esb.top, 0);
    // Height above ground at 600 m: over the roof it is the roof that counts, over the street the street.
    const aglRoof = 600 - esb.top;
    const aglStreet = 600 - street.heightM;
    expect(aglRoof).toBeLessThan(aglStreet - 300);
    const streetRay = await page.evaluate(
      ({ latDeg, lonDeg }) => window.__openSkies?.ground.raycast(latDeg, lonDeg, 600, 0, -90, 3_000) ?? null,
      street,
    );
    expect(streetRay?.source).toBe('terrain');

    // An exclusion zone (what the landmarks layer uses) removes an OSM building from view and
    // collision: the tallest one here (the ESB's OSM parts are excluded already, under our model).
    const tower = { latDeg: tallest[0].latDeg, lonDeg: tallest[0].lonDeg };
    const tower0 = await page.evaluate(({ latDeg, lonDeg }) => {
      const hook = window.__openSkies;
      return {
        top: hook?.ground.sampleHeight(latDeg, lonDeg) ?? null,
        ray: hook?.ground.raycast(latDeg, lonDeg, 1_500, 0, -90, 3_000) ?? null,
        zones: hook?.buildings?.stats.zones ?? null,
      };
    }, tower);
    expect(tower0.ray?.source).toBe('buildings');
    expect(tower0.ray?.heightM ?? Number.NaN).toBeCloseTo(tallest[0].roofM, 0);
    await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.buildings?.setExclusions([{ latDeg, lonDeg, radiusM: 60 }]), tower);
    await waitForBuildings(page);
    const excluded = await page.evaluate(({ latDeg, lonDeg }) => {
      const hook = window.__openSkies;
      return {
        surface: hook?.ground.sampleHeight(latDeg, lonDeg) ?? null,
        terrain: hook?.terrain.heightAt(latDeg, lonDeg) ?? null,
        ray: hook?.ground.raycast(latDeg, lonDeg, 1_500, 0, -90, 3_000)?.source ?? null,
        zones: hook?.buildings?.stats.zones ?? null,
      };
    }, tower);
    // One more than the landmarks layer's own zones.
    expect(excluded.zones).toBe((tower0.zones ?? Number.NaN) + 1);
    expect(excluded.surface).toBe(excluded.terrain);
    expect(excluded.ray).toBe('terrain');
    await page.evaluate(() => window.__openSkies?.buildings?.setExclusions([]));
    await waitForBuildings(page);
    expect(await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.sampleHeight(latDeg, lonDeg), tower)).toBeCloseTo(
      tower0.top ?? Number.NaN,
      3,
    );

    await expectCreditsVisible(page);
    await expect(page.getByTestId('credits')).toContainText('OpenStreetMap contributors');
    expect([...watch.thirdPartyHosts.keys()]).toContain(TILE_HOST);
    expect(watch.forbiddenRequests).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors)).toEqual([]);
    // Building tile downloads for tiles the aircraft has left are cancelled on purpose
    // (net::ERR_ABORTED); nothing else may fail.
    const badResponses = watch.problems.badResponses.filter((line) => !line.startsWith(`net::ERR_ABORTED https://${TILE_HOST}/`));
    expect({ ...watch.problems, badResponses }).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });
});
