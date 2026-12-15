/**
 * The minimap and the full-screen world map, in the offline world (no network). The world map
 * opens and closes with M and with the toolbar button, closes with Escape, shows the player
 * where the aircraft is with its heading, shows friends (through the same API multiplayer
 * uses), pans and zooms, and a tapped landmark asks "Fly there?" and then flies there.
 */
import { expect, test, type Page } from '@playwright/test';
import { LANDMARK_MODELS } from '../../src/data/landmarkModels';
import { LANDMARKS } from '../../src/data/landmarks';
import { approachAglM, approachDistanceM } from '../../src/lib/approach';
import { geodesicInverse } from '../../src/lib/geo/geodesic';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const EIFFEL = LANDMARKS.find((landmark) => landmark.id === 'eiffel-tower');
const MONT_SAINT_MICHEL = LANDMARKS.find((landmark) => landmark.id === 'mont-saint-michel');

async function boot(page: Page): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=offline');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  // South of Paris, heading north-east, held still so positions can be compared.
  await page.evaluate(() => window.__openSkies?.spawn({ latDeg: 48.8, lonDeg: 2.29, headingDeg: 45, mode: 'air', aglM: 600 }));
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
  await page.evaluate(() => window.__openSkies?.setRealtime(false));
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
}

function mapOpen(page: Page) {
  return page.evaluate(() => window.__openSkies?.state.mapOpen);
}

/** The toolbar's Map button: on the bar on a wide screen, under "More" on a phone. */
async function pressMapButton(page: Page): Promise<void> {
  const more = page.getByTestId('toolbar-more');
  if ((await more.count()) > 0 && (await page.getByTestId('toolbar-map').count()) === 0) {
    await more.click();
  }
  await page.getByTestId('toolbar-map').click();
}

test.describe('maps', () => {
  test('world map: M, the toolbar and Escape open and close it; the player marker; pan and zoom', async ({ page }) => {
    const watch = await boot(page);
    const map = page.getByTestId('world-map');

    // The minimap is up while flying, with its data loaded.
    await expect(page.getByTestId('minimap')).toBeVisible();
    await expect(page.getByTestId('minimap-canvas')).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });

    // M opens and closes it.
    await page.keyboard.press('m');
    await expect(map).toBeVisible();
    expect(await mapOpen(page)).toBe(true);
    await expect(page.getByTestId('minimap')).toHaveCount(0);
    await expect(page.getByTestId('world-map-canvas')).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    await page.keyboard.press('m');
    await expect(map).toBeHidden();
    expect(await mapOpen(page)).toBe(false);

    // The toolbar button opens it; Escape closes it without opening the pause menu.
    await pressMapButton(page);
    await expect(map).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(map).toBeHidden();
    await expect(page.getByTestId('pause-menu')).toHaveCount(0);
    expect((await page.evaluate(() => window.__openSkies?.state))?.paused).toBe(false);

    // The player: at the centre (the map follows the aircraft), pointing along its heading.
    await pressMapButton(page);
    await expect(map).toBeVisible();
    const player = page.getByTestId('map-player');
    await expect(player).toBeVisible();
    const surface = await page.getByTestId('world-map-surface').boundingBox();
    const at = async () => ({
      sx: Number(await player.getAttribute('data-sx')),
      sy: Number(await player.getAttribute('data-sy')),
    });
    const centred = await at();
    expect(Math.abs(centred.sx - (surface?.width ?? 0) / 2)).toBeLessThan(2);
    expect(Math.abs(centred.sy - (surface?.height ?? 0) / 2)).toBeLessThan(2);
    const heading = (await page.evaluate(() => window.__openSkies?.telemetry.headingDeg)) ?? Number.NaN;
    const shown = Number(await player.getAttribute('data-heading'));
    expect(Math.abs(((shown - heading + 540) % 360) - 180)).toBeLessThan(1);

    // Drag: the map stops following and the marker moves with the drag.
    const box = surface ?? { x: 0, y: 0, width: 0, height: 0 };
    await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 120);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 80, { steps: 6 });
    await page.mouse.up();
    await expect(map).toHaveAttribute('data-follow', 'false');
    const dragged = await at();
    expect(dragged.sx - centred.sx).toBeCloseTo(-60, -1);
    expect(dragged.sy - centred.sy).toBeCloseTo(-40, -1);

    // Zoom: the buttons double and halve the scale; centring follows the aircraft again.
    const zoom = async () => Number(await map.getAttribute('data-zoom'));
    const before = await zoom();
    await page.getByTestId('world-map-zoom-in').click();
    await expect.poll(zoom).toBeCloseTo(before + 1, 1);
    await page.getByTestId('world-map-zoom-out').click();
    await page.getByTestId('world-map-zoom-out').click();
    await expect.poll(zoom).toBeCloseTo(before - 1, 1);
    await page.getByTestId('world-map-follow').click();
    await expect(map).toHaveAttribute('data-follow', 'true');
    await expect.poll(async () => Math.abs((await at()).sx - box.width / 2)).toBeLessThan(2);

    // The close button.
    await page.getByTestId('world-map-close').click();
    await expect(map).toBeHidden();
    await expectClean(page, watch);
  });

  test('a landmark tapped on the world map asks first, then flies there', async ({ page }) => {
    if (EIFFEL === undefined || MONT_SAINT_MICHEL === undefined) {
      throw new Error('landmarks missing');
    }
    const watch = await boot(page);
    await page.keyboard.press('m');
    const map = page.getByTestId('world-map');
    await expect(map).toBeVisible();

    // Zoomed out once, Mont-Saint-Michel (300 km west) is on screen on a phone too.
    await page.getByTestId('world-map-zoom-out').click();
    // Cancel first: nothing happens.
    await page.getByTestId(`map-landmark-${MONT_SAINT_MICHEL.id}`).click();
    const confirm = page.getByTestId('map-confirm');
    await expect(confirm).toContainText('Fly to Mont-Saint-Michel?');
    await page.getByTestId('map-confirm-cancel').click();
    await expect(confirm).toHaveCount(0);
    await expect(map).toBeVisible();
    // Escape closes the question before the map.
    await page.getByTestId(`map-landmark-${EIFFEL.id}`).click();
    await expect(confirm).toContainText('Fly to Eiffel Tower?');
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(map).toBeVisible();

    // Fly there.
    await page.getByTestId(`map-landmark-${EIFFEL.id}`).click();
    await expect(confirm).toContainText('France');
    await page.getByTestId('map-confirm-fly').click();
    await expect(map).toBeHidden();
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
    const t = await page.evaluate(() => window.__openSkies?.telemetry);
    const toTarget = geodesicInverse(t?.latDeg ?? 0, t?.lonDeg ?? 0, EIFFEL.latDeg, EIFFEL.lonDeg);
    // The landmark's suggested view sets the start (3 km and 600 m without one).
    const startM = approachDistanceM({ suggestedDistanceM: EIFFEL.suggestedView?.distanceM });
    const startAglM = approachAglM({ suggestedAglM: EIFFEL.suggestedView?.aglM });
    expect(toTarget.distanceM).toBeGreaterThan(startM - 100);
    expect(toTarget.distanceM).toBeLessThan(startM + 100);
    expect(t?.aglM ?? 0).toBeGreaterThan(startAglM - 60);
    // The spawn stands that high above the highest surface of its run-in area (spawnArea.ts),
    // which 1.5 km out reaches the tower once its model is loaded, as it is here (we start near Paris).
    expect(t?.aglM ?? 0).toBeLessThan(startAglM + LANDMARK_MODELS['eiffel-tower'].boundsMax[1] + 100);
    expect(Math.abs((((t?.headingDeg ?? 0) - toTarget.initialBearingDeg + 540) % 360) - 180)).toBeLessThan(2);
    expect((await page.evaluate(() => window.__openSkies?.state))?.mapOpen).toBe(false);
    await expectClean(page, watch);
  });

  test('friends from the multiplayer API, and the minimap controls', async ({ page }) => {
    const watch = await boot(page);
    await page.evaluate(() =>
      window.__openSkies?.maps?.setFriends([
        { id: 'p1', name: 'Amelia', latDeg: 48.9, lonDeg: 2.5, headingDeg: 270 },
        { id: 'p2', name: 'Bad data', latDeg: Number.NaN, lonDeg: 2, headingDeg: 0 },
      ]),
    );

    // Minimap: orientation and range.
    const minimap = page.getByTestId('minimap');
    await expect(minimap).toHaveAttribute('data-orientation', /north-up|track-up/);
    const orientation = await minimap.getAttribute('data-orientation');
    await page.getByTestId('minimap-orientation').click();
    await expect(minimap).not.toHaveAttribute('data-orientation', orientation ?? '');
    await page.getByTestId('minimap-orientation').click();
    await expect(minimap).toHaveAttribute('data-orientation', orientation ?? '');
    const range = Number(await minimap.getAttribute('data-range-m'));
    await page.getByTestId('minimap-zoom-out').click();
    await expect.poll(async () => Number(await minimap.getAttribute('data-range-m'))).toBeGreaterThan(range);
    await page.getByTestId('minimap-zoom-in').click();
    await expect.poll(async () => Number(await minimap.getAttribute('data-range-m'))).toBe(range);
    // Hidden and shown again.
    await page.getByTestId('minimap-hide').click();
    await expect(minimap).toHaveCount(0);
    await page.getByTestId('minimap-show').click();
    await expect(page.getByTestId('minimap-canvas')).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });

    // Tapping the minimap opens the world map, where the valid friend is shown by name.
    await page.getByTestId('minimap-canvas').click();
    await expect(page.getByTestId('world-map')).toBeVisible();
    const friends = page.getByTestId('map-friend');
    await expect(friends).toHaveCount(1);
    await expect(friends.first()).toHaveAttribute('aria-label', 'Amelia');
    await page.evaluate(() => window.__openSkies?.maps?.setFriends([]));
    await expect(friends).toHaveCount(0);
    await page.keyboard.press('m');
    await expect(page.getByTestId('world-map')).toBeHidden();
    await expectClean(page, watch);
  });
});
