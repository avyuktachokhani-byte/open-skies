import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import {
  DAYTIME,
  expectCreditsVisible,
  measureImage,
  waitFrames,
  waitUntilReady,
  watchPage,
  type Watch,
} from './helpers';

const TERRAIN_HOST = 's3.amazonaws.com';
const IMAGERY_HOST = 'tiles.maps.eox.at';
const BUILDINGS_HOST = 'tiles.openfreemap.org';
const NO_PROBLEMS = { consoleErrors: [], pageErrors: [], badResponses: [] };

/** A real terrarium tile (the Dead Sea surface: every pixel is -412 m) used to stand in for the terrain server. */
const TERRAIN_TILE = readFileSync(path.join(process.cwd(), 'tests/unit/engine/fixtures/deadsea_12_2451_1670.png'));
/** A 1 x 1 grey-green PNG standing in for a satellite tile. */
const IMAGERY_TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoaMoDAALeAWkzx9x4AAAAAElFTkSuQmCC',
  'base64',
);

const CORS = { 'access-control-allow-origin': '*' };

function fulfilTerrain(route: Route): Promise<void> {
  return route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: TERRAIN_TILE });
}

function fulfilImagery(route: Route): Promise<void> {
  return route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: IMAGERY_TILE });
}

/**
 * Stands in for the building tiles: a valid TileJSON and empty vector tiles (a zero-byte tile is
 * a valid tile with no layers), so these failover tests run without the internet and the
 * buildings source reports its (empty) data as loaded.
 */
function fulfilBuildings(route: Route): Promise<void> {
  if (new URL(route.request().url()).pathname === '/planet') {
    const tileJson = {
      tiles: [`https://${BUILDINGS_HOST}/planet/e2e/{z}/{x}/{y}.pbf`],
      vector_layers: [{ id: 'building', maxzoom: 14 }],
    };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(tileJson) });
  }
  return route.fulfill({ status: 200, contentType: 'application/x-protobuf', headers: CORS, body: Buffer.alloc(0) });
}

/**
 * What the browser itself prints when a request is blocked (it cannot be silenced from page
 * code). Anything else on the console at error level is a failure of ours.
 */
function isBlockedRequestNoise(text: string): boolean {
  return /^Failed to load resource: net::ERR_FAILED/.test(text);
}

function expectNoThirdParty(watch: Watch): void {
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
  expect(watch.forbiddenRequests).toEqual([]);
}

async function hookErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__openSkies?.errors ?? ['hook missing']);
}

test.describe('fixture world (no network)', () => {
  test('boots, draws the scene, shows credits, contacts no other host and logs no errors', async ({
    page,
    context,
  }) => {
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=fixture');

    await expect(page.getByTestId('loading-overlay')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading progress' })).toBeAttached();

    // Look from the south-west across the runway to the hill, in daylight.
    await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
    const eye = fixturePointDeg(-1300, -1100);
    await page.evaluate(
      ({ view, iso }) => {
        window.__openSkies?.setTime(iso);
        window.__openSkies?.camera.pin(view);
      },
      { view: { ...eye, heightM: 500, headingDeg: 50, pitchDeg: -15 }, iso: DAYTIME },
    );

    await waitUntilReady(page);
    await expect(page.getByTestId('loading-overlay')).toBeHidden();
    // One WebGL canvas; the minimap (src/components/map) draws on a 2D canvas of its own.
    await expect(page.locator('canvas:not([data-testid="minimap-canvas"])')).toHaveCount(1);

    const state = await page.evaluate(() => ({
      mode: window.__openSkies?.worldMode,
      notice: window.__openSkies?.worldNotice,
      layers: window.__openSkies?.layers,
      sources: window.__openSkies?.ground.sources,
    }));
    expect(state.mode).toBe('open');
    expect(state.notice).toBeNull();
    expect(state.layers).toContain('fixture');
    expect(state.sources).toEqual(expect.arrayContaining(['terrain', 'fixture']));

    // Nothing is missing, so no banner; the credit line is there.
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);
    await expect(page.getByTestId('scenery-chip')).toHaveCount(0);
    await expectCreditsVisible(page);
    await expect(page.getByTestId('credits')).toContainText('CesiumJS');
    await expect(page.getByTestId('credits')).toContainText('Data attribution');

    // Frames keep coming and the simulation clock runs.
    const before = await page.evaluate(() => ({
      frames: window.__openSkies?.frameCount ?? 0,
      simTime: window.__openSkies?.simTime ?? 0,
    }));
    await waitFrames(page, 5);
    const after = await page.evaluate(() => ({
      frames: window.__openSkies?.frameCount ?? 0,
      simTime: window.__openSkies?.simTime ?? 0,
    }));
    expect(after.frames).toBeGreaterThan(before.frames);
    expect(after.simTime).toBeGreaterThan(before.simTime);

    // A real picture: sky, green ground, grid, runway, hill and building.
    const stats = await measureImage(context, await page.screenshot());
    expect(stats.litFraction).toBeGreaterThan(0.9);
    expect(stats.distinctColours).toBeGreaterThan(60);

    expectNoThirdParty(watch);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems).toEqual(NO_PROBLEMS);
  });

  test('ground queries answer the fixture layout: heights, under-deck, raycasts, planes', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=fixture');
    await page.waitForFunction(() => window.__openSkies?.worldMode === 'open', undefined, { timeout: 120_000 });

    const origin = fixturePointDeg(0, 0);
    // Nothing is known about ground that has not been loaded. (The aircraft starts at the
    // origin, so the area around it is already being loaded: ask about a point far away.)
    const unloaded = fixturePointDeg(0, 150_000);
    expect(await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.sampleHeight(latDeg, lonDeg), unloaded)).toBeNull();
    expect(
      await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.ensureLoaded(latDeg, lonDeg, 4000), origin),
    ).toBe(true);

    const { hill, building, arch, runway } = FIXTURE;
    const points = {
      origin,
      runwayWest: fixturePointDeg(runway.westEndEastM + 50, 10),
      runwayEast: fixturePointDeg(runway.eastEndEastM - 50, -10),
      hillTop: fixturePointDeg(hill.eastM, hill.northM),
      hillSide: fixturePointDeg(hill.eastM + hill.radiusM / 2, hill.northM),
      hillFoot: fixturePointDeg(hill.eastM + hill.radiusM + 30, hill.northM),
      roof: fixturePointDeg(building.eastM, building.northM),
      roofCorner: fixturePointDeg(building.eastM + building.sizeEastM / 2 - 1, building.northM + building.sizeNorthM / 2 - 1),
      besideBuilding: fixturePointDeg(building.eastM + building.sizeEastM / 2 + 2, building.northM),
      underDeck: fixturePointDeg(arch.eastM, arch.northM),
      pillar: fixturePointDeg(arch.eastM, arch.northM + arch.openingM / 2 + arch.pillarWidthM / 2),
      westOfArch: fixturePointDeg(arch.eastM - 500, 0),
    };

    const result = await page.evaluate((p) => {
      const hook = window.__openSkies;
      if (hook === undefined) {
        throw new Error('hook missing');
      }
      const g = hook.ground;
      const height = (point: { latDeg: number; lonDeg: number }, max?: number) =>
        g.sampleHeight(point.latDeg, point.lonDeg, max);
      return {
        origin: height(p.origin),
        runwayWest: height(p.runwayWest),
        runwayEast: height(p.runwayEast),
        hillTop: height(p.hillTop),
        hillSide: height(p.hillSide),
        hillFoot: height(p.hillFoot),
        roof: height(p.roof),
        roofCorner: height(p.roofCorner),
        besideBuilding: height(p.besideBuilding),
        underRoof: height(p.roof, 20),
        deckTop: height(p.underDeck),
        underDeck: height(p.underDeck, 35),
        pillarUnderDeck: height(p.pillar, 65),
        terrainAtRoof: hook.terrain.heightAt(p.roof.latDeg, p.roof.lonDeg),
        terrainLevel: hook.terrain.levelAt(p.origin.latDeg, p.origin.lonDeg),
        downOntoRoof: g.raycastDown(p.roof.latDeg, p.roof.lonDeg, 200),
        downOntoRunway: g.raycastDown(p.origin.latDeg, p.origin.lonDeg, 200),
        downOntoHill: g.raycastDown(p.hillTop.latDeg, p.hillTop.lonDeg, 1000),
        downOntoDeck: g.raycastDown(p.underDeck.latDeg, p.underDeck.lonDeg, 100),
        eastIntoBuilding: g.raycast(p.origin.latDeg, p.origin.lonDeg, 20, 90, 0, 5000),
        eastOverBuilding: g.raycast(p.origin.latDeg, p.origin.lonDeg, 45, 90, 0, 3000),
        throughArch: g.raycast(p.westOfArch.latDeg, p.westOfArch.lonDeg, 30, 90, 0, 6000),
        intoDeck: g.raycast(p.westOfArch.latDeg, p.westOfArch.lonDeg, 65, 90, 0, 6000),
        glideToRunway: g.raycast(p.origin.latDeg, p.origin.lonDeg, 100, 270, -6, 5000),
        runwayPlane: g.plane(p.origin.latDeg, p.origin.lonDeg, 10),
        hillPlane: g.plane(p.hillSide.latDeg, p.hillSide.lonDeg, 10),
        underDeckPlane: g.plane(p.underDeck.latDeg, p.underDeck.lonDeg, 10, 35),
        stats: hook.terrain.stats,
      };
    }, points);

    // Heights (ellipsoidal metres).
    expect(result.origin).toBeCloseTo(0, 3);
    expect(result.runwayWest).toBeCloseTo(0, 3);
    expect(result.runwayEast).toBeCloseTo(0, 3);
    expect(result.hillTop).toBeGreaterThan(299.5);
    expect(result.hillTop).toBeLessThanOrEqual(300);
    expect(result.hillSide).toBeGreaterThan(148);
    expect(result.hillSide).toBeLessThan(152);
    expect(result.hillFoot).toBeCloseTo(0, 3);
    expect(result.roof).toBe(building.heightM);
    expect(result.roofCorner).toBe(building.heightM);
    expect(result.besideBuilding).toBeCloseTo(0, 3);
    // maxHeight: below the roof / under the deck the answer is the ground, not the surface above.
    expect(result.underRoof).toBeCloseTo(0, 3);
    expect(result.deckTop).toBe(arch.deckTopM);
    expect(result.underDeck).toBeCloseTo(0, 3);
    expect(result.pillarUnderDeck).toBe(arch.deckBottomM);
    expect(result.terrainAtRoof).toBeCloseTo(0, 3);
    expect(result.terrainLevel).toBe(14);

    // Rays.
    expect(result.downOntoRoof).toBeCloseTo(200 - building.heightM, 2);
    expect(result.downOntoRunway).toBeCloseTo(200, 1);
    expect(result.downOntoHill).toBeGreaterThan(699.9);
    expect(result.downOntoHill).toBeLessThan(700.6);
    expect(result.downOntoDeck).toBeCloseTo(100 - arch.deckTopM, 2);
    expect(result.eastIntoBuilding?.source).toBe('fixture');
    expect(result.eastIntoBuilding?.distanceM).toBeCloseTo(building.eastM - building.sizeEastM / 2, 0);
    expect(result.eastOverBuilding).toBeNull();
    // Under the deck, between the pillars, and on to the building 2.8 km further east.
    expect(result.throughArch?.source).toBe('fixture');
    expect(result.throughArch?.distanceM).toBeCloseTo(500 + 2000 + 770, 0);
    expect(result.intoDeck?.source).toBe('fixture');
    expect(result.intoDeck?.distanceM).toBeCloseTo(500 - arch.depthM / 2, 0);
    // A 6 degree descent from 100 m reaches the flat ground after 100 / sin(6 deg) = 957 m.
    expect(result.glideToRunway?.source).toBe('terrain');
    expect(result.glideToRunway?.distanceM).toBeGreaterThan(950);
    expect(result.glideToRunway?.distanceM).toBeLessThan(960);
    expect(Math.abs(result.glideToRunway?.heightM ?? 99)).toBeLessThan(0.1);

    // Planes for the flight model.
    expect(result.runwayPlane?.heightM).toBeCloseTo(0, 3);
    expect(result.runwayPlane?.slopeNorth).toBeCloseTo(0, 4);
    expect(result.runwayPlane?.slopeEast).toBeCloseTo(0, 4);
    expect(result.hillPlane?.slopeEast).toBeGreaterThan(-0.82);
    expect(result.hillPlane?.slopeEast).toBeLessThan(-0.75);
    expect(Math.abs(result.hillPlane?.slopeNorth ?? 1)).toBeLessThan(0.03);
    expect(result.underDeckPlane).toEqual({ heightM: expect.closeTo(0, 3), slopeNorth: expect.closeTo(0, 4), slopeEast: expect.closeTo(0, 4) });

    // The cache holds 256 x 256 float heights per tile, and nothing was downloaded.
    expect(result.stats.bytes).toBe(result.stats.tiles * 262_144);
    expect(result.stats.downloadedBytes).toBe(0);
    expect(result.stats.failed).toBe(0);

    expectNoThirdParty(watch);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems).toEqual(NO_PROBLEMS);
  });

  test('the drawn terrain is the terrain the ground queries report', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=fixture');
    await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
    const { hill } = FIXTURE;
    // Close to the hillside, looking at it.
    const eye = fixturePointDeg(hill.eastM + 700, hill.northM);
    await page.evaluate(
      (view) => window.__openSkies?.camera.pin(view),
      { ...eye, heightM: 220, headingDeg: 270, pitchDeg: -20 },
    );
    await waitUntilReady(page);
    await waitFrames(page, 10);

    const samples = [0, 100, 200, 300, 400, 500, 590].map((distance) => ({
      distance,
      ...fixturePointDeg(hill.eastM + distance, hill.northM),
    }));
    const heights = await page.evaluate(
      (list) =>
        list.map((point) => ({
          distance: point.distance,
          query: window.__openSkies?.terrain.heightAt(point.latDeg, point.lonDeg) ?? null,
          drawn: window.__openSkies?.terrain.renderedHeight(point.latDeg, point.lonDeg) ?? null,
        })),
      samples,
    );
    for (const sample of heights) {
      expect(sample.query, `heightAt at ${sample.distance} m`).not.toBeNull();
      expect(sample.drawn, `drawn mesh at ${sample.distance} m`).not.toBeNull();
      // The mesh is a triangulation of the same samples: the difference is the mesh's own
      // interpolation error on a 38 degree slope, well under a metre this close.
      expect(Math.abs((sample.drawn ?? 0) - (sample.query ?? 0)), `at ${sample.distance} m`).toBeLessThan(1.5);
    }
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems).toEqual(NO_PROBLEMS);
  });
});

test.describe('offline globe', () => {
  test('runs with no third-party requests, says what it is, and the notice can be put away and recalled', async ({
    page,
    context,
  }) => {
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=offline');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('offline');

    const banner = page.getByTestId('scenery-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Offline scenery');
    await expect(banner).toContainText('low-detail globe with flat terrain');
    await expect(page.getByTestId('scenery-retry')).toHaveCount(0);
    await expectCreditsVisible(page);

    // Flat ellipsoid everywhere, known everywhere.
    expect(await page.evaluate(() => window.__openSkies?.ground.sampleHeight(27.9881, 86.925))).toBe(0);
    expect(await page.evaluate(() => window.__openSkies?.ground.raycastDown(48, 11, 1000))).toBeCloseTo(1000, 3);

    await page.getByRole('button', { name: 'Hide scenery notice' }).click();
    await expect(banner).toHaveCount(0);
    const chip = page.getByTestId('scenery-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('offline globe');

    // Put away for good: still away after a reload.
    await page.reload();
    await waitUntilReady(page);
    await expect(page.getByTestId('scenery-chip')).toBeVisible();
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);

    // And one tap brings it back.
    await page.getByTestId('scenery-chip').click();
    await expect(page.getByTestId('scenery-banner')).toBeVisible();

    await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
    await waitFrames(page, 4);
    const stats = await measureImage(context, await page.screenshot());
    expect(stats.litFraction).toBeGreaterThan(0.6);
    expect(stats.distinctColours).toBeGreaterThan(40);

    expectNoThirdParty(watch);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems).toEqual(NO_PROBLEMS);
  });
});

test.describe('failover', () => {
  test('terrain and imagery servers unreachable at start: offline globe, plain-language banner, app stays up', async ({
    page,
  }) => {
    const watch = watchPage(page);
    const blocked: string[] = [];
    await page.route(/^https:\/\/(s3\.amazonaws\.com|tiles\.maps\.eox\.at)\//, (route) => {
      blocked.push(route.request().url());
      return route.abort();
    });
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);

    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('offline');
    const banner = page.getByTestId('scenery-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Real scenery is unavailable');
    await expect(banner).toContainText('The terrain server could not be reached. Check your internet connection.');
    await expect(banner).toContainText('low-detail globe');
    expect((await banner.innerText()).toLowerCase()).not.toMatch(/key|token|account|google|cesium/);
    await expectCreditsVisible(page);

    // Only the first terrain tile was tried (three attempts), and no imagery at all.
    expect(blocked.length).toBeGreaterThanOrEqual(1);
    expect(blocked.length).toBeLessThanOrEqual(3);
    expect(blocked.every((url) => url.includes(`${TERRAIN_HOST}/elevation-tiles-prod/terrarium/0/0/0.png`))).toBe(true);

    // The world still works: frames render and the ground answers.
    await waitFrames(page, 5);
    expect(await page.evaluate(() => window.__openSkies?.ground.sampleHeight(40.7, -74))).toBe(0);

    // Dismissible, recallable.
    await page.getByRole('button', { name: 'Hide scenery notice' }).click();
    await expect(banner).toHaveCount(0);
    await page.getByTestId('scenery-chip').click();
    await expect(banner).toBeVisible();

    // Trying again while the server is still down keeps the offline globe and the explanation.
    await page.getByTestId('scenery-retry').click();
    await expect(page.getByTestId('scenery-retry')).toHaveText('Try again', { timeout: 60_000 });
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('offline');
    await expect(banner).toContainText('Real scenery is unavailable');

    expect(watch.forbiddenRequests).toEqual([]);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(watch.problems.consoleErrors.filter((text) => !isBlockedRequestNoise(text))).toEqual([]);
    expect(watch.problems.badResponses.every((line) => line.includes(TERRAIN_HOST))).toBe(true);
  });

  test('terrain server goes away mid-session: the world falls back and comes back with "Try again"', async ({ page }) => {
    const watch = watchPage(page);
    let terrainUp = true;
    let terrainRequests = 0;
    await page.route(`https://${TERRAIN_HOST}/**`, (route) => {
      terrainRequests += 1;
      return terrainUp ? fulfilTerrain(route) : route.abort();
    });
    await page.route(`https://${IMAGERY_HOST}/**`, fulfilImagery);
    // The buildings layer is not under test here; keep the run independent of the internet.
    await page.route(`https://${BUILDINGS_HOST}/**`, fulfilBuildings);

    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);
    await expect(page.getByTestId('credits')).toContainText('Mapzen Terrain Tiles');
    await expect(page.getByTestId('credits')).toContainText('EOxCloudless');
    await expect(page.getByTestId('credits')).toContainText('Contains modified Copernicus Sentinel data 2016 & 2017');
    await expectCreditsVisible(page);

    // The stand-in tile decodes to -412 m above sea level everywhere (plus the geoid).
    expect(await page.evaluate(() => window.__openSkies?.ground.ensureLoaded(31.5, 35.47, 500))).toBe(true);
    const height = await page.evaluate(() => window.__openSkies?.ground.sampleHeight(31.5, 35.47));
    expect(height).toBeGreaterThan(-400);
    expect(height).toBeLessThan(-385);

    // The server disappears; the player flies somewhere new.
    terrainUp = false;
    const requestsBefore = terrainRequests;
    await page.evaluate(() => window.__openSkies?.setFocus({ latDeg: -33.86, lonDeg: 151.21, heightM: 800 }));
    await page.waitForFunction(() => window.__openSkies?.worldMode === 'offline', undefined, { timeout: 120_000 });
    const banner = page.getByTestId('scenery-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Real scenery is unavailable');
    await expect(banner).toContainText('Downloads from the terrain server kept failing.');
    expect(terrainRequests).toBeGreaterThan(requestsBefore);
    await waitFrames(page, 5);
    expect(await page.evaluate(() => window.__openSkies?.ground.sampleHeight(-33.86, 151.21))).toBe(0);
    // Offline means no further requests to the scenery servers.
    const requestsOffline = terrainRequests;
    await waitFrames(page, 20);
    expect(terrainRequests).toBe(requestsOffline);

    // The server returns; "Try again" restores the open world and clears the notice.
    terrainUp = true;
    await page.getByTestId('scenery-retry').click();
    await page.waitForFunction(() => window.__openSkies?.worldMode === 'open', undefined, { timeout: 120_000 });
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);
    await expect(page.getByTestId('scenery-chip')).toHaveCount(0);

    expect(watch.forbiddenRequests).toEqual([]);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(watch.problems.consoleErrors.filter((text) => !isBlockedRequestNoise(text))).toEqual([]);
  });

  test('only the satellite imagery fails: the world stays open on the built-in map and says so', async ({ page }) => {
    const watch = watchPage(page);
    let imageryRequests = 0;
    await page.route(`https://${TERRAIN_HOST}/**`, fulfilTerrain);
    await page.route(`https://${IMAGERY_HOST}/**`, (route) => {
      imageryRequests += 1;
      return route.fulfill({ status: 503, headers: CORS, body: 'unavailable' });
    });
    await page.route(`https://${BUILDINGS_HOST}/**`, fulfilBuildings);

    await page.goto('/?e2e=1&world=open');
    await page.waitForFunction(() => window.__openSkies?.worldNotice !== null && window.__openSkies?.worldNotice !== undefined, undefined, {
      timeout: 180_000,
    });
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    const banner = page.getByTestId('scenery-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Satellite imagery is unavailable');
    await expect(banner).toContainText('The satellite imagery server reported an error (503).');
    await expect(banner).toContainText('terrain and everything else work normally');

    // The failing server is left alone from then on, and the terrain keeps working.
    const requestsAtNotice = imageryRequests;
    await waitFrames(page, 20);
    expect(imageryRequests).toBeLessThanOrEqual(requestsAtNotice + 8);
    expect(await page.evaluate(() => window.__openSkies?.ground.ensureLoaded(31.5, 35.47, 500))).toBe(true);
    await expect(page.getByTestId('credits')).not.toContainText('EOxCloudless');
    await expect(page.getByTestId('credits')).toContainText('Mapzen Terrain Tiles');

    expect(watch.forbiddenRequests).toEqual([]);
    expect(await hookErrors(page)).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    // The browser logs each 503 itself; nothing else may be logged as an error.
    expect(
      watch.problems.consoleErrors.filter(
        (text) => !/^Failed to load resource: the server responded with a status of 503/.test(text),
      ),
    ).toEqual([]);
  });
});

test.describe('the page itself cannot start', () => {
  test('its scripts never arrive: after a minute the loading screen says so, and its reload link starts the game', async ({
    page,
  }) => {
    // Every script of the page is dropped, as a download cut off on the way would be (its style
    // sheets, which live beside the scripts, still arrive): the server-rendered loading screen is
    // all there is, and no script can run to change it.
    const isScript = (url: URL) => url.pathname.startsWith('/_next/') && url.pathname.endsWith('.js');
    const dropScripts = (route: Route) => route.abort('connectionreset');
    await page.route(isScript, dropScripts);
    await page.goto('/?e2e=1&world=fixture');

    const overlay = page.getByTestId('loading-overlay');
    await expect(overlay).toContainText('Starting');
    const slow = page.getByTestId('loading-slow');
    await expect(slow).toHaveCount(1);
    await expect(slow).toBeHidden();
    // Still hidden well before the minute is up ...
    await page.waitForTimeout(40_000);
    await expect(slow).toBeHidden();
    // ... and shown once it is.
    await expect(slow).toBeVisible({ timeout: 40_000 });
    await expect(slow).toContainText('Still starting. If nothing changes, check your connection and reload the page.');
    expect(await page.evaluate(() => window.__openSkies)).toBeUndefined();

    // The link is a plain reload of the same address: with the scripts back, the game starts.
    await page.unroute(isScript, dropScripts);
    const watch = watchPage(page);
    await page.getByRole('link', { name: 'reload the page' }).click();
    await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
    expect(new URL(page.url()).search).toBe('?e2e=1&world=fixture');
    await waitUntilReady(page);
    // Once the scripts run, the message is gone from the page, not just hidden.
    await expect(slow).toHaveCount(0);
    expect(watch.problems).toEqual(NO_PROBLEMS);
  });

  test('JavaScript switched off: the loading screen says the game needs it', async ({ browser }, info) => {
    const use = info.project.use;
    const context = await browser.newContext({
      baseURL: use.baseURL,
      viewport: use.viewport,
      deviceScaleFactor: use.deviceScaleFactor,
      isMobile: use.isMobile,
      hasTouch: use.hasTouch,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    await page.goto('/?e2e=1&world=fixture');
    // (Playwright's text locators skip <noscript> content, so the line is found by its element.)
    const notice = page.locator('noscript p');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText('Open Skies needs JavaScript. Turn it on in your browser and reload the page.');
    // The "still starting" line is for scripts that never arrive; with scripting off it is not shown at all.
    await expect(page.getByTestId('loading-slow')).toHaveCSS('display', 'none');
    await context.close();
  });
});
