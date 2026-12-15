/**
 * The main menu and the pause menu, in the offline world (no network). The app opens on the
 * main menu (`menu=1` asks for it in an e2e run); choosing an aircraft and a landmark and
 * pressing Fly puts the aircraft 3 km out, 600 m above the ground, heading for the landmark (a
 * landmark with a suggested view: its distance and height, src/lib/approach.ts).
 * Every test ends with zero console errors and zero page errors.
 */
import { expect, test, type Page } from '@playwright/test';
import { LANDMARKS } from '../../src/data/landmarks';
import { LANDMARK_MODEL_IDS } from '../../src/data/landmarkModels';
import { approachAglM, approachDistanceM } from '../../src/lib/approach';
import { geodesicInverse } from '../../src/lib/geo/geodesic';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const EIFFEL = LANDMARKS.find((landmark) => landmark.id === 'eiffel-tower');

async function boot(page: Page, query: string): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
}

function flightState(page: Page) {
  return page.evaluate(() => {
    const os = window.__openSkies;
    if (os === undefined) {
      throw new Error('hook missing');
    }
    return os.state;
  });
}

function telemetry(page: Page) {
  return page.evaluate(() => {
    const os = window.__openSkies;
    if (os === undefined) {
      throw new Error('hook missing');
    }
    return os.telemetry;
  });
}

async function paused(page: Page): Promise<boolean> {
  return (await flightState(page)).paused;
}

async function waitForFlying(page: Page, aircraft: string): Promise<void> {
  await page.waitForFunction(
    (id) => window.__openSkies?.state.spawn === 'ready' && window.__openSkies.state.aircraft === id,
    aircraft,
    { timeout: 120_000 },
  );
}

test.describe('main menu', () => {
  test('opens on the menu, holds the aircraft, and Fly puts it on the landmark’s approach, heading for the landmark', async ({
    page,
  }) => {
    expect(EIFFEL).toBeDefined();
    if (EIFFEL === undefined) {
      return;
    }
    const watch = await boot(page, 'e2e=1&menu=1&world=offline');
    const menu = page.getByTestId('main-menu');
    await expect(menu).toBeVisible();
    await expect(page.getByTestId('toolbar')).toHaveCount(0);
    await expect(page.getByTestId('hud')).toBeHidden();
    // The world runs behind the menu but the aircraft is held.
    await expect.poll(() => paused(page)).toBe(true);
    // Only advance() moves the aircraft from here on, so its position can be measured exactly.
    await page.evaluate(() => window.__openSkies?.setRealtime(false));

    // About & credits: every landmark model with its sources; Escape returns to the menu.
    await page.getByTestId('menu-credits').click();
    const credits = page.getByTestId('about-credits');
    await expect(credits).toBeVisible();
    await expect(credits.getByTestId('about-landmark-model')).toHaveCount(LANDMARK_MODEL_IDS.length);
    await expect(credits.locator('[data-landmark="eiffel-tower"] a[href^="https://"]').first()).toBeAttached();
    await expect(credits.getByTestId('about-software-item').filter({ hasText: 'CesiumJS' })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(credits).toBeHidden();
    await expect(menu).toBeVisible();

    // 1. Aircraft: a picture of our model, the real figures and their sources.
    await page.getByTestId('aircraft-option-a320neo').click();
    await expect(page.getByTestId('aircraft-option-a320neo')).toHaveAttribute('aria-checked', 'true');
    const details = page.getByTestId('aircraft-details');
    await expect(details).toContainText('Airbus A320neo');
    await expect(details.getByTestId('spec-cruise')).toContainText('Mach 0.78');
    await expect(details.locator('img')).toHaveJSProperty('complete', true);
    expect(await details.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(100);
    await expect(details.locator('a[href^="https://"]').first()).toBeAttached();
    await page.getByTestId('handling-mode').locator('[data-value="realistic"]').click();
    await expect(page.getByTestId('handling-explanation')).toContainText(/.{40,}/);

    // 2. Place: the Fly step is out of reach until a place is chosen.
    await page.getByTestId('menu-next').click();
    await expect(menu).toHaveAttribute('data-step', 'location');
    await expect(page.getByTestId('menu-next')).toBeDisabled();
    await expect(page.getByTestId('location-here')).toHaveCount(0);
    // Each landmark card shows its picture.
    const eiffelThumb = page.getByTestId('landmark-option-eiffel-tower').getByTestId('landmark-thumb');
    await expect(eiffelThumb).toHaveJSProperty('complete', true);
    expect(await eiffelThumb.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(50);
    await page.getByTestId('landmark-option-eiffel-tower').click();
    await expect(page.getByTestId('location-chosen')).toContainText('Eiffel Tower');
    await expect(page.getByTestId('menu-summary')).toContainText('Airbus A320neo');
    await expect(page.getByTestId('menu-summary')).toContainText('Realistic');
    await expect(page.getByTestId('menu-summary')).toContainText('Eiffel Tower');

    // 3. Solo, then Fly.
    await page.getByTestId('menu-next').click();
    await expect(menu).toHaveAttribute('data-step', 'session');
    await expect(page.getByTestId('session-option-solo')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('menu-briefing')).toContainText('Eiffel Tower');
    await page.getByTestId('menu-fly').click();
    await expect(menu).toBeHidden();
    await waitForFlying(page, 'a320neo');

    const state = await flightState(page);
    expect(state).toMatchObject({ aircraft: 'a320neo', handlingMode: 'realistic', paused: false, view: 'external' });
    const t = await telemetry(page);
    const toTarget = geodesicInverse(t.latDeg, t.lonDeg, EIFFEL.latDeg, EIFFEL.lonDeg);
    // The landmark's suggested view sets the start (3 km and 600 m without one).
    const view = EIFFEL.suggestedView;
    const startM = approachDistanceM({ suggestedDistanceM: view?.distanceM });
    const startAglM = approachAglM({ suggestedAglM: view?.aglM });
    expect(toTarget.distanceM).toBeGreaterThan(startM - 50);
    expect(toTarget.distanceM).toBeLessThan(startM + 50);
    expect(t.aglM).not.toBeNull();
    expect(t.aglM ?? 0).toBeGreaterThan(startAglM - 40);
    expect(t.aglM ?? 0).toBeLessThan(startAglM + 100);
    if (view !== undefined) {
      // Arriving on the suggested heading.
      expect(Math.abs(((toTarget.finalBearingDeg - view.headingDeg + 540) % 360) - 180)).toBeLessThan(2);
    }
    const headingError = Math.abs(((t.headingDeg - toTarget.initialBearingDeg + 540) % 360) - 180);
    expect(headingError).toBeLessThan(2);
    // Flying: a few simulated seconds later it is closer, still on course, at a safe speed.
    await page.evaluate(() => window.__openSkies?.advance(5));
    const later = await telemetry(page);
    const laterToTarget = geodesicInverse(later.latDeg, later.lonDeg, EIFFEL.latDeg, EIFFEL.lonDeg);
    expect(laterToTarget.distanceM).toBeLessThan(toTarget.distanceM - 200);
    expect(later.stalled).toBe(false);
    expect(later.onGround).toBe(false);

    // The HUD and the toolbar are back.
    await expect(page.getByTestId('hud-speed')).toBeVisible();
    await expect(page.getByTestId('toolbar-menu')).toBeVisible();
    await expectClean(page, watch);
  });

  test('pause menu: Escape and the toolbar open it, Resume closes it, and it leads back to the main menu', async ({ page }, info) => {
    const watch = await boot(page, 'e2e=1&world=offline');
    // Without menu=1 an e2e run flies at once.
    await expect(page.getByTestId('main-menu')).toBeHidden();
    await waitForFlying(page, 'c172s');
    await expect(page.getByTestId('toolbar')).toBeVisible();

    await page.keyboard.press('Escape');
    const pause = page.getByTestId('pause-menu');
    await expect(pause).toBeVisible();
    await expect(page.getByTestId('pause-resume')).toBeFocused();
    await expect.poll(() => paused(page)).toBe(true);
    // Key hints only where there is a keyboard: the phone project is a touch-only device.
    const touchOnly = info.project.use.hasTouch === true;
    await expect(page.getByTestId('pause-key-hint')).toHaveCount(touchOnly ? 0 : 1);
    // The flight keys do nothing while a menu is open.
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('external');
    await page.getByTestId('pause-resume').click();
    await expect(pause).toBeHidden();
    await expect.poll(() => paused(page)).toBe(false);

    // The toolbar's menu button does the same; Escape closes it again.
    await page.getByTestId('toolbar-menu').click();
    await expect(pause).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pause).toBeHidden();
    await expect.poll(() => paused(page)).toBe(false);

    // P pauses without a menu, and that pause survives opening and closing settings. (Closing
    // the pause menu itself always resumes: "Esc resumes".)
    await page.keyboard.press('KeyP');
    await expect(page.getByTestId('hud-paused')).toBeVisible();
    // On a phone, with more than four toolbar buttons, Settings sits in the "More" list.
    if ((await page.getByTestId('toolbar-settings').count()) === 0) {
      await page.getByTestId('toolbar-more').click();
      // The "More" list names each item's key, but not on a touch-only device.
      const shortcuts = page.getByTestId('toolbar-more-menu').getByTestId('toolbar-shortcut');
      if (touchOnly) {
        await expect(shortcuts).toHaveCount(0);
      } else {
        expect(await shortcuts.count()).toBeGreaterThan(0);
      }
    }
    await page.getByTestId('toolbar-settings').click();
    const settings = page.getByTestId('settings-dialog');
    await expect(settings).toBeVisible();
    await expect(page.getByTestId('hud-paused')).toBeHidden();
    await settings.getByTestId('dialog-close').click();
    await expect(settings).toBeHidden();
    await expect(page.getByTestId('hud-paused')).toBeVisible();
    await expect.poll(() => paused(page)).toBe(true);
    await page.getByTestId('toolbar-menu').click();
    await pause.getByTestId('dialog-close').click();
    await expect(pause).toBeHidden();
    await expect.poll(() => paused(page)).toBe(false);

    // Change location: the main menu at its second step, with "Where I am" offered.
    await page.getByTestId('toolbar-menu').click();
    await page.getByTestId('pause-change-location').click();
    const menu = page.getByTestId('main-menu');
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('data-step', 'location');
    await expect(page.getByTestId('location-here')).toBeVisible();
    // Closing it goes back to the pause menu underneath.
    await page.getByTestId('menu-close').click();
    await expect(menu).toBeHidden();
    await expect(pause).toBeVisible();
    await page.getByTestId('pause-resume').click();
    await expect(pause).toBeHidden();
    await expect.poll(() => paused(page)).toBe(false);

    // Main menu: the menu from its first step, over the held flight; closing it goes back to the
    // pause menu, and the flight keys stay off throughout.
    await page.getByTestId('toolbar-menu').click();
    await page.getByTestId('pause-main-menu').click();
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('data-step', 'aircraft');
    await expect(pause).toBeHidden();
    expect(await paused(page)).toBe(true);
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('external');
    await page.getByTestId('menu-close').click();
    await expect(menu).toBeHidden();
    await expect(pause).toBeVisible();
    expect(await paused(page)).toBe(true);

    // About & credits from the pause menu; Escape goes back to it.
    await page.getByTestId('pause-credits').click();
    const credits = page.getByTestId('about-credits');
    await expect(credits).toBeVisible();
    await expect(credits.getByTestId('about-world')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(credits).toBeHidden();
    await expect(pause).toBeVisible();
    await page.getByTestId('pause-resume').click();
    await expect(pause).toBeHidden();
    await expect.poll(() => paused(page)).toBe(false);

    // Change aircraft keeps the position ("Where I am") and swaps the type in place.
    const before = await telemetry(page);
    await page.getByTestId('toolbar-menu').click();
    await page.getByTestId('pause-change-aircraft').click();
    await expect(menu).toHaveAttribute('data-step', 'aircraft');
    await page.getByTestId('aircraft-option-da62').click();
    await page.getByTestId('menu-step-session').click();
    await expect(page.getByTestId('menu-briefing')).toContainText('Where I am now');
    await page.getByTestId('menu-fly').click();
    await expect(menu).toBeHidden();
    await waitForFlying(page, 'da62');
    const after = await telemetry(page);
    expect(geodesicInverse(before.latDeg, before.lonDeg, after.latDeg, after.lonDeg).distanceM).toBeLessThan(2_000);
    await expectClean(page, watch);
  });
});
