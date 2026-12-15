/**
 * "Go anywhere" in flight: the teleport dialog (T key, toolbar button) and its landmarks menu.
 * Flying to a landmark puts the aircraft where its suggested view looks from (1.5-4 km out,
 * 300-900 m above the ground, on its side; 3 km and 600 m without one), heading straight for it,
 * flying at a cruise-safe speed, and our 3D model of the landmark loads.
 *
 * Default run: the offline globe (no network), three landmarks with models one after another.
 * @live (OPEN_SKIES_LIVE=1): the same for the Golden Gate Bridge over real terrain.
 */
import { expect, test, type Page } from '@playwright/test';
import { LANDMARKS, type Landmark } from '../../src/data/landmarks';
import { approachAglM, approachDistanceM } from '../../src/lib/approach';
import { geodesicInverse } from '../../src/lib/geo/geodesic';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const TARGETS = ['eiffel-tower', 'golden-gate-bridge', 'pyramids-of-giza'] as const;

function landmark(id: string): Landmark {
  const found = LANDMARKS.find((item) => item.id === id);
  if (found === undefined) {
    throw new Error(`no landmark ${id}`);
  }
  return found;
}

async function boot(page: Page, world: 'offline' | 'open'): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto(`/?e2e=1&world=${world}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  return watch;
}

async function expectClean(page: Page, watch: Watch, world: 'offline' | 'open'): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  // Building tile downloads for tiles the aircraft has left (the default start's tiles after the
  // teleport) are cancelled on purpose (net::ERR_ABORTED), as in buildings.spec.ts and
  // landmarks.spec.ts; nothing else may fail.
  expect(watch.problems.badResponses.filter((line) => !line.startsWith('net::ERR_ABORTED https://tiles.openfreemap.org/'))).toEqual([]);
  expect(watch.forbiddenRequests).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  if (world === 'offline') {
    expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
  }
}

/** Opens the dialog the way a player would: the toolbar button on a wide screen, T on a phone. */
async function openTeleport(page: Page, viaButton: boolean): Promise<void> {
  if (viaButton) {
    await page.getByTestId('toolbar-teleport').click();
  } else {
    await page.keyboard.press('t');
  }
  await expect(page.getByTestId('teleport-dialog')).toBeVisible();
}

async function flyToLandmark(page: Page, id: string, viaButton: boolean): Promise<void> {
  await openTeleport(page, viaButton);
  const dialog = page.getByTestId('teleport-dialog');
  await dialog.getByRole('tab', { name: 'Landmarks' }).click();
  const card = dialog.getByTestId(`landmark-fly-${id}`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(dialog).toBeHidden();
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 180_000 });
}

/** Checks the arrival geometry, that the aircraft flies on towards the target, and the model. */
async function expectArrival(page: Page, target: Landmark, modelTimeoutMs: number): Promise<void> {
  const t = await page.evaluate(() => window.__openSkies?.telemetry);
  if (t === undefined) {
    throw new Error('hook missing');
  }
  const toTarget = geodesicInverse(t.latDeg, t.lonDeg, target.latDeg, target.lonDeg);
  const view = target.suggestedView;
  const startM = approachDistanceM({ suggestedDistanceM: view?.distanceM });
  const startAglM = approachAglM({ suggestedAglM: view?.aglM });
  expect(toTarget.distanceM, `${target.id}: distance`).toBeGreaterThan(startM - 100);
  expect(toTarget.distanceM, `${target.id}: distance`).toBeLessThan(startM + 100);
  expect(t.aglM, `${target.id}: height above ground`).not.toBeNull();
  expect(t.aglM ?? 0, `${target.id}: height above ground`).toBeGreaterThan(startAglM - 60);
  expect(t.aglM ?? 0, `${target.id}: height above ground`).toBeLessThan(startAglM + 100);
  if (view !== undefined) {
    expect(Math.abs(((toTarget.finalBearingDeg - view.headingDeg + 540) % 360) - 180), `${target.id}: arrives on the suggested heading`).toBeLessThan(2);
  }
  const headingError = Math.abs(((t.headingDeg - toTarget.initialBearingDeg + 540) % 360) - 180);
  expect(headingError, `${target.id}: heading`).toBeLessThan(2);
  expect(t.onGround).toBe(false);
  const state = await page.evaluate(() => window.__openSkies?.state);
  expect(state?.paused).toBe(false);
  expect(state?.teleportOpen).toBe(false);

  // Our model of the landmark loads and is drawn.
  await page.waitForFunction(
    (id) => window.__openSkies?.landmarks?.status.some((s) => s.id === id && s.state === 'shown') === true,
    target.id,
    { timeout: modelTimeoutMs },
  );

  // Flying: a few simulated seconds later it is closer and not stalling.
  await page.evaluate(() => window.__openSkies?.setRealtime(false));
  await page.evaluate(() => window.__openSkies?.advance(5));
  const later = await page.evaluate(() => window.__openSkies?.telemetry);
  const laterDistance = geodesicInverse(later?.latDeg ?? 0, later?.lonDeg ?? 0, target.latDeg, target.lonDeg).distanceM;
  expect(laterDistance, `${target.id}: closing in`).toBeLessThan(toTarget.distanceM - 150);
  expect(later?.stalled).toBe(false);
  expect(later?.onGround).toBe(false);
  await page.evaluate(() => window.__openSkies?.setRealtime(true));

  // The HUD names it.
  await expect(page.getByTestId('hud-place-name')).toContainText(target.name, { timeout: 30_000 });
}

test.describe('teleport to landmarks', () => {
  test('flies to the Eiffel Tower, the Golden Gate Bridge and the Pyramids of Giza', async ({ page }, info) => {
    const watch = await boot(page, 'offline');
    const viaButton = info.project.name === 'desktop';
    for (const id of TARGETS) {
      await flyToLandmark(page, id, viaButton);
      await expectArrival(page, landmark(id), 120_000);
    }
    await expectClean(page, watch, 'offline');
  });

  test('the dialog holds the flight while open and gives it back on close', async ({ page }) => {
    const watch = await boot(page, 'offline');
    expect((await page.evaluate(() => window.__openSkies?.state))?.paused).toBe(false);
    await page.keyboard.press('t');
    const dialog = page.getByTestId('teleport-dialog');
    await expect(dialog).toBeVisible();
    expect((await page.evaluate(() => window.__openSkies?.state))?.paused).toBe(true);
    // Typing in the search box does not fly the aircraft (and T does not close the dialog).
    await dialog.getByTestId('search-input').pressSequentially('tower', { delay: 30 });
    await expect(dialog).toBeVisible();
    // Escape clears the text first, then closes the dialog; the pause menu does not open.
    await page.keyboard.press('Escape');
    await expect(dialog.getByTestId('search-input')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('pause-menu')).toHaveCount(0);
    const state = await page.evaluate(() => window.__openSkies?.state);
    expect(state?.paused).toBe(false);
    expect(state?.teleportOpen).toBe(false);
    await expectClean(page, watch, 'offline');
  });
});

test.describe('@live teleport over real terrain', () => {
  test('flies to the Golden Gate Bridge', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Run once.');
    const watch = await boot(page, 'open');
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await flyToLandmark(page, 'golden-gate-bridge', true);
    await expectArrival(page, landmark('golden-gate-bridge'), 240_000);
    await expectClean(page, watch, 'open');
  });
});
