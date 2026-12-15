/**
 * The settings dialog in the offline world (no network): the units switch the HUD at once, a
 * rebound key flies the aircraft and survives a reload, and a key that is already in use is
 * named before anything changes. Every test ends with zero console errors and zero page errors.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const SETTINGS_STORAGE_KEY = 'open-skies.settings';

async function boot(page: Page): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=offline');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
}

function view(page: Page): Promise<string> {
  return page.evaluate(() => window.__openSkies?.state.view ?? 'hook missing');
}

/** The settings as saved in the browser ({ version, settings }, src/state/settingsStore.ts). */
function savedSettings(page: Page): Promise<unknown> {
  return page.evaluate(
    (key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { settings?: unknown }).settings ?? null,
    SETTINGS_STORAGE_KEY,
  );
}

async function openSettings(page: Page, tab: 'graphics' | 'units' | 'controls' | 'audio'): Promise<Locator> {
  // On a phone, with more than four toolbar buttons, Settings sits in the "More" list.
  if ((await page.getByTestId('toolbar-settings').count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await page.getByTestId('toolbar-settings').click();
  const dialog = page.getByTestId('settings-dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator(`#settings-tab-${tab}`).click();
  await expect(dialog.getByTestId(`settings-panel-${tab}`)).toBeVisible();
  return dialog;
}

test.describe('settings', () => {
  test('units: the HUD follows at once, and the choice is kept', async ({ page }) => {
    const watch = await boot(page);
    await expect(page.getByTestId('hud-ias')).toContainText('kt');
    await expect(page.getByTestId('hud-gs')).toContainText(/^GS [\d,]+ kt$/);
    await expect(page.getByTestId('hud-alt')).toContainText('ft');
    await expect(page.getByTestId('hud-vs')).toContainText('fpm');

    const dialog = await openSettings(page, 'units');
    const units = dialog.getByTestId('settings-units');
    await expect(units.locator('[data-value="aviation"]')).toHaveAttribute('aria-checked', 'true');
    await units.locator('[data-value="metric"]').click();
    await expect(units.locator('[data-value="metric"]')).toHaveAttribute('aria-checked', 'true');
    // The HUD behind the dialog has already switched.
    await expect(page.getByTestId('hud-ias')).toContainText('km/h');
    await expect(page.getByTestId('hud-gs')).toContainText(/^GS [\d,]+ km\/h$/);
    await expect(page.getByTestId('hud-alt')).toContainText(/m$/);
    await expect(page.getByTestId('hud-agl')).toContainText(/^AGL [\d,]+ m$/);
    await expect(page.getByTestId('hud-vs')).toContainText('m/s');

    await units.locator('[data-value="imperial"]').click();
    await expect(page.getByTestId('hud-ias')).toContainText('mph');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await savedSettings(page)).toMatchObject({ units: 'imperial' });

    await page.reload();
    await waitUntilReady(page);
    await expect(page.getByTestId('hud-ias')).toContainText('mph');
    await expectClean(page, watch);
  });

  test('rebinding: press the new key, it flies the aircraft, survives a reload and shows in the help', async ({ page }) => {
    const watch = await boot(page);
    const dialog = await openSettings(page, 'controls');

    // Choose the key for "Switch view", then press K.
    const viewKey = dialog.getByTestId('binding-view-key-0');
    await expect(viewKey).toHaveAttribute('data-code', 'KeyC');
    await viewKey.click();
    await expect(dialog.getByTestId('binding-capture')).toBeVisible();
    await expect(dialog.getByTestId('binding-capture-prompt')).toContainText('Switch view');
    // The game is not listening while the dialog is open: the key is captured, not flown.
    await page.keyboard.press('KeyK');
    await expect(dialog.getByTestId('binding-capture')).toBeHidden();
    await expect(viewKey).toHaveAttribute('data-code', 'KeyK');
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Switch view: K.');
    expect(await view(page)).toBe('external');

    // Escape while waiting for a key cancels and leaves the dialog open.
    await dialog.getByTestId('binding-view-add').click();
    await expect(dialog.getByTestId('binding-capture')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog.getByTestId('binding-capture')).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Cancelled: no key changed.');
    await expect(dialog.getByTestId('binding-view-key-1')).toHaveCount(0);

    await dialog.getByTestId('dialog-close').click();
    await expect(dialog).toBeHidden();

    // C no longer switches the view; K does.
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(300);
    expect(await view(page)).toBe('external');
    await page.keyboard.press('KeyK');
    await expect.poll(() => view(page)).toBe('cockpit');
    expect(await savedSettings(page)).toMatchObject({ keyBindings: { view: ['KeyK'] } });

    // After a reload the new key still works, and the controls help lists it.
    await page.reload();
    await waitUntilReady(page);
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
    const before = await view(page);
    await page.keyboard.press('KeyK');
    await expect.poll(() => view(page)).not.toBe(before);
    await page.getByTestId('toolbar-menu').click();
    await page.getByTestId('pause-controls-help').click();
    const help = page.getByTestId('controls-help');
    await expect(help).toBeVisible();
    await expect(help.getByTestId('help-view')).toContainText('K');
    await expect(help.getByTestId('help-view')).not.toContainText(/\bC\b/);
    await expectClean(page, watch);
  });

  test('a key already in use: the clash is named, and replacing it moves the key', async ({ page }) => {
    const watch = await boot(page);
    const dialog = await openSettings(page, 'controls');

    await dialog.getByTestId('binding-gear-key-0').click();
    await page.keyboard.press('KeyF');
    const conflict = dialog.getByTestId('binding-conflict');
    await expect(conflict).toBeVisible();
    await expect(dialog.getByTestId('binding-conflict-message')).toHaveText(
      'F is already used for Flaps down one notch. Use it for Landing gear instead?',
    );
    // Nothing has changed yet.
    await expect(dialog.getByTestId('binding-gear-key-0')).toHaveAttribute('data-code', 'KeyG');
    await expect(dialog.getByTestId('binding-flapsDown-key-0')).toHaveAttribute('data-code', 'KeyF');

    // "Choose another key" listens again; a key the browser needs is refused with the reason.
    await dialog.getByTestId('binding-conflict-retry').click();
    await expect(conflict).toBeHidden();
    await page.keyboard.press('F5');
    await expect(dialog.getByTestId('binding-refused')).toContainText('F5');
    await page.keyboard.press('KeyF');
    await expect(conflict).toBeVisible();

    await dialog.getByTestId('binding-conflict-replace').click();
    await expect(conflict).toBeHidden();
    await expect(dialog.getByTestId('binding-gear-key-0')).toHaveAttribute('data-code', 'KeyF');
    await expect(dialog.getByTestId('binding-flapsDown-none')).toBeVisible();
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Flaps down one notch has no key now.');
    await expect(dialog.getByTestId('bindings-unbound')).toContainText('Flaps down one notch');

    // Reset all puts the defaults back.
    await dialog.getByTestId('bindings-reset-all').click();
    await expect(dialog.getByTestId('binding-gear-key-0')).toHaveAttribute('data-code', 'KeyG');
    await expect(dialog.getByTestId('binding-flapsDown-key-0')).toHaveAttribute('data-code', 'KeyF');
    await expect(dialog.getByTestId('bindings-unbound')).toHaveCount(0);
    await expect(dialog.getByTestId('bindings-reset-all')).toBeDisabled();
    await expect(dialog.getByTestId('bindings-notice')).toHaveText('Every key is back to its default.');
    expect(await savedSettings(page)).toMatchObject({ keyBindings: {} });
    expect(Object.keys(((await savedSettings(page)) as { keyBindings: object }).keyBindings)).toEqual([]);
    await expectClean(page, watch);
  });

  test('Cancel changes no key, in the capture and in the clash; Remove takes a key away', async ({ page }) => {
    const watch = await boot(page);
    const dialog = await openSettings(page, 'controls');
    const viewKey = dialog.getByTestId('binding-view-key-0');
    await expect(viewKey).toHaveAttribute('data-code', 'KeyC');

    // Cancel while waiting for a key.
    await viewKey.click();
    await expect(dialog.getByTestId('binding-capture')).toBeVisible();
    await dialog.getByTestId('binding-cancel').click();
    await expect(dialog.getByTestId('binding-capture')).toBeHidden();
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Cancelled: no key changed.');
    await expect(viewKey).toHaveAttribute('data-code', 'KeyC');
    // A new key slot offers no Remove (there is nothing to remove yet).
    await dialog.getByTestId('binding-view-add').click();
    await expect(dialog.getByTestId('binding-capture')).toBeVisible();
    await expect(dialog.getByTestId('binding-remove')).toHaveCount(0);
    await dialog.getByTestId('binding-cancel').click();

    // Cancel in the clash question: both keys stay where they were.
    await dialog.getByTestId('binding-gear-key-0').click();
    await page.keyboard.press('KeyF');
    await expect(dialog.getByTestId('binding-conflict')).toBeVisible();
    await dialog.getByTestId('binding-conflict').getByTestId('binding-cancel').click();
    await expect(dialog.getByTestId('binding-conflict')).toBeHidden();
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Cancelled: no key changed.');
    await expect(dialog.getByTestId('binding-gear-key-0')).toHaveAttribute('data-code', 'KeyG');
    await expect(dialog.getByTestId('binding-flapsDown-key-0')).toHaveAttribute('data-code', 'KeyF');
    // Nothing saved (no settings stored at all yet, or no key overrides).
    expect(((await savedSettings(page)) as { keyBindings?: object } | null)?.keyBindings ?? {}).toEqual({});

    // Remove: Switch view is left without a key, which is named and saved.
    await viewKey.click();
    await dialog.getByTestId('binding-remove').click();
    await expect(dialog.getByTestId('binding-capture')).toBeHidden();
    await expect(dialog.getByTestId('bindings-notice')).toContainText('Switch view: C removed.');
    await expect(dialog.getByTestId('binding-view-none')).toBeVisible();
    await expect(dialog.getByTestId('bindings-unbound')).toContainText('Switch view');
    expect(await savedSettings(page)).toMatchObject({ keyBindings: { view: [] } });
    await dialog.getByTestId('dialog-close').click();
    await expect(dialog).toBeHidden();
    // C no longer switches the view.
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(300);
    expect(await view(page)).toBe('external');
    await expectClean(page, watch);
  });

  test('audio: the master volume scales the sound, 0 silences it, and it is kept', async ({ page }, info) => {
    const watch = await boot(page);
    const audio = () =>
      page.evaluate(() => {
        const status = window.__openSkies?.environment?.audio;
        if (status === undefined) {
          throw new Error('audio hook missing');
        }
        return status;
      });
    /** The median of a few output level readings (the level is measured every 0.1 s). */
    const level = async () => {
      const samples: number[] = [];
      for (let i = 0; i < 7; i += 1) {
        samples.push((await audio()).level);
        await page.waitForTimeout(150);
      }
      return samples.sort((a, b) => a - b)[3];
    };
    // Sound starts with the player's first touch of the page.
    const box = page.viewportSize() ?? { width: 800, height: 600 };
    if (info.project.use.hasTouch === true) {
      await page.touchscreen.tap(box.width / 2, box.height * 0.3);
    } else {
      await page.mouse.click(box.width / 2, box.height * 0.3);
    }
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');
    // The idling engine is audible at full volume.
    await expect.poll(async () => (await audio()).level, { timeout: 15_000 }).toBeGreaterThan(0.002);
    const full = await level();

    const setMaster = async (value: string, shown: string) => {
      const dialog = await openSettings(page, 'audio');
      const master = dialog.getByTestId('settings-audio-master');
      await master.fill(value);
      await expect(master).toHaveAttribute('aria-valuetext', shown);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    };

    // A quarter of the volume: the output drops to about a quarter.
    await setMaster('0.25', '25 %');
    expect(await savedSettings(page)).toMatchObject({ audio: { master: 0.25 } });
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');
    await expect.poll(level, { timeout: 15_000 }).toBeLessThan(full * 0.5);
    const quarter = await level();
    expect(quarter).toBeGreaterThan(full * 0.1);
    expect((await audio()).audible).toBe(true);

    // 0: silent, and the sound engine rests.
    await setMaster('0', '0 %');
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('suspended');
    const silent = await audio();
    expect(silent.audible).toBe(false);
    expect(silent.level).toBe(0);
    expect(silent.muted).toBe(false);

    // The choice survives a reload.
    await page.reload();
    await waitUntilReady(page);
    expect(await savedSettings(page)).toMatchObject({ audio: { master: 0 } });
    const dialog = await openSettings(page, 'audio');
    await expect(dialog.getByTestId('settings-audio-master')).toHaveAttribute('aria-valuetext', '0 %');
    await expectClean(page, watch);
  });
});
