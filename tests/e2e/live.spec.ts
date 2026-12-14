/**
 * Live tests against the real open-data servers. Excluded from the default run; start them with
 *   npm run test:e2e:live
 * They need internet access and depend on third-party services being up.
 */
import { expect, test } from '@playwright/test';
import { geoidUndulation } from '../../src/lib/geo/geoid';
import { expectCreditsVisible, waitFrames, waitUntilReady, watchPage } from './helpers';

interface Place {
  name: string;
  latDeg: number;
  lonDeg: number;
  /** Published height above mean sea level, metres. */
  publishedM: number;
  /**
   * For summits: the highest point within this distance of the published coordinates is
   * compared (published summit coordinates and a 30 m grid rarely agree to the metre).
   * 0 compares the height exactly at the coordinates.
   */
  searchRadiusM: number;
  /**
   * Accepted difference, metres. The data is a 30 m bare-earth grid: it rounds sharp summits
   * off (Everest and the Matterhorn come out 100 to 125 m low) and is within a few tens of
   * metres elsewhere.
   */
  toleranceM: number;
}

/** Every third-party host the open world may use (brief: terrain, imagery, buildings). */
const OPEN_DATA_HOSTS = ['s3.amazonaws.com', 'tiles.maps.eox.at', 'tiles.openfreemap.org'];

const PLACES: Place[] = [
  { name: 'Mount Everest summit', latDeg: 27.9881, lonDeg: 86.925, publishedM: 8849, searchRadiusM: 300, toleranceM: 120 },
  { name: 'Mount Fuji summit', latDeg: 35.3606, lonDeg: 138.7274, publishedM: 3776, searchRadiusM: 300, toleranceM: 40 },
  { name: 'Matterhorn summit', latDeg: 45.9763, lonDeg: 7.6586, publishedM: 4478, searchRadiusM: 300, toleranceM: 140 },
  { name: 'Uluru summit', latDeg: -25.3444, lonDeg: 131.0369, publishedM: 863, searchRadiusM: 400, toleranceM: 30 },
  // The lake has fallen about a metre a year since the data was surveyed (February 2000, -412 m).
  { name: 'Dead Sea, water\'s edge near the western shore', latDeg: 31.5, lonDeg: 35.47, publishedM: -430, searchRadiusM: 0, toleranceM: 25 },
  { name: 'Mid-Pacific (0 N, 150 W)', latDeg: 0, lonDeg: -150, publishedM: 0, searchRadiusM: 0, toleranceM: 0.05 },
];

test.describe('@live open world', () => {
  test('real terrain heights at known places, real imagery, no forbidden hosts, no errors', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    expect(await page.evaluate(() => window.__openSkies?.worldNotice)).toBeNull();
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);
    await expectCreditsVisible(page);
    await expect(page.getByTestId('credits')).toContainText('Mapzen Terrain Tiles');
    await expect(page.getByTestId('credits')).toContainText('EOxCloudless');

    const rows: string[] = [];
    for (const place of PLACES) {
      const result = await page.evaluate(async ({ latDeg, lonDeg, searchRadiusM }) => {
        const hook = window.__openSkies;
        if (hook === undefined) {
          throw new Error('hook missing');
        }
        const loaded = await hook.ground.ensureLoaded(latDeg, lonDeg, searchRadiusM + 500);
        const atPoint = hook.terrain.heightAt(latDeg, lonDeg);
        // Highest point on a 10 m grid within the search radius.
        let highest = atPoint;
        let highestLat = latDeg;
        let highestLon = lonDeg;
        const steps = Math.round(searchRadiusM / 10);
        for (let i = -steps; i <= steps; i += 1) {
          for (let j = -steps; j <= steps; j += 1) {
            if (Math.hypot(i, j) > steps) {
              continue;
            }
            const lat = latDeg + (i * 10) / 111_320;
            const lon = lonDeg + (j * 10) / (111_320 * Math.cos((latDeg * Math.PI) / 180));
            const height = hook.terrain.heightAt(lat, lon);
            if (height !== null && (highest === null || height > highest)) {
              highest = height;
              highestLat = lat;
              highestLon = lon;
            }
          }
        }
        return {
          loaded,
          atPoint,
          highest,
          highestLat,
          highestLon,
          level: hook.terrain.levelAt(latDeg, lonDeg),
          ground: hook.ground.sampleHeight(latDeg, lonDeg),
        };
      }, place);
      expect(result.loaded, place.name).toBe(true);
      expect(result.atPoint, place.name).not.toBeNull();
      expect(result.level, place.name).toBe(14);
      expect(result.ground, place.name).toBe(result.atPoint);
      const atPointMsl = (result.atPoint ?? Number.NaN) - geoidUndulation(place.latDeg, place.lonDeg);
      const msl = (result.highest ?? Number.NaN) - geoidUndulation(result.highestLat, result.highestLon);
      rows.push(
        `${place.name}: ${msl.toFixed(1)} m MSL (published ${place.publishedM}, difference ${(msl - place.publishedM).toFixed(1)})` +
          (place.searchRadiusM > 0
            ? `; exactly at the published coordinates ${atPointMsl.toFixed(1)} m MSL`
            : `; ellipsoidal ${result.atPoint?.toFixed(1)}`),
      );
      expect(Math.abs(msl - place.publishedM), `${place.name}: ${msl.toFixed(1)} m MSL`).toBeLessThanOrEqual(place.toleranceM);
    }
    console.log(`\nTerrain heights (live):\n  ${rows.join('\n  ')}`);

    const stats = await page.evaluate(() => window.__openSkies?.terrain.stats);
    console.log(`Terrain cache: ${JSON.stringify(stats)}`);
    expect(stats?.worker).toBe(true);
    expect(stats?.failed).toBe(0);

    // The world really came from the open-data hosts and from nowhere else: terrain and imagery
    // always, OpenFreeMap building tiles when the aircraft starts over a city (the default start
    // is above New York harbour).
    const hosts = [...watch.thirdPartyHosts.keys()].sort();
    expect(hosts).toEqual(expect.arrayContaining(['s3.amazonaws.com', 'tiles.maps.eox.at']));
    expect(hosts.filter((host) => !OPEN_DATA_HOSTS.includes(host))).toEqual([]);
    expect(watch.forbiddenRequests).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors)).toEqual([]);
    expect(watch.problems).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });

  for (const spot of [
    { name: 'flat (Bonneville Salt Flats)', latDeg: 40.7625, lonDeg: -113.895, eyeAboveM: 150, boundM: 1 },
    { name: 'mountainous (Matterhorn, Hörnli ridge)', latDeg: 45.9805, lonDeg: 7.672, eyeAboveM: 250, boundM: 12 },
  ]) {
    test(`the drawn surface matches heightAt at close range: ${spot.name}`, async ({ page }) => {
      const watch = watchPage(page);
      await page.goto('/?e2e=1&world=open');
      await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
      expect(await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.ground.ensureLoaded(latDeg, lonDeg, 1500), spot)).toBe(
        true,
      );
      const centre = await page.evaluate(({ latDeg, lonDeg }) => window.__openSkies?.terrain.heightAt(latDeg, lonDeg), spot);
      expect(centre).not.toBeNull();
      // Hover just south of the spot, looking down at it, the way a low-flying aircraft sees it.
      await page.evaluate(
        (view) => window.__openSkies?.camera.pin(view),
        {
          latDeg: spot.latDeg - 0.004,
          lonDeg: spot.lonDeg,
          heightM: (centre ?? 0) + spot.eyeAboveM,
          headingDeg: 0,
          pitchDeg: -25,
        },
      );
      await waitUntilReady(page);
      await waitFrames(page, 30);

      const differences = await page.evaluate(({ latDeg, lonDeg }) => {
        const hook = window.__openSkies;
        if (hook === undefined) {
          throw new Error('hook missing');
        }
        const out: number[] = [];
        // A 9 x 9 grid of points 50 m apart around the spot.
        for (let i = -4; i <= 4; i += 1) {
          for (let j = -4; j <= 4; j += 1) {
            const lat = latDeg + (i * 50) / 111_320;
            const lon = lonDeg + (j * 50) / (111_320 * Math.cos((latDeg * Math.PI) / 180));
            const query = hook.terrain.heightAt(lat, lon);
            const drawn = hook.terrain.renderedHeight(lat, lon);
            if (query !== null && drawn !== null) {
              out.push(drawn - query);
            }
          }
        }
        return out;
      }, spot);
      expect(differences.length).toBe(81);
      const worst = Math.max(...differences.map(Math.abs));
      const mean = differences.reduce((sum, value) => sum + Math.abs(value), 0) / differences.length;
      console.log(
        `\nDrawn surface minus heightAt, ${spot.name}: mean |d| ${mean.toFixed(2)} m, worst ${worst.toFixed(2)} m over 81 points`,
      );
      expect(worst).toBeLessThan(spot.boundM);
      expect(watch.forbiddenRequests).toEqual([]);
      expect(watch.problems.pageErrors).toEqual([]);
      expect(watch.problems.consoleErrors).toEqual([]);
    });
  }
});
