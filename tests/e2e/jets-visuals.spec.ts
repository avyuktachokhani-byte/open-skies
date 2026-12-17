/**
 * The five fighter jets as the player sees them, on the fixture world (no network), on desktop
 * and on a phone: each one can be chosen in the aircraft picker (its own "Fighter jets" group,
 * figures, picture of our model and the not-affiliated note) and flown; the chase camera frames
 * it by the manifest's bounding radius; the cockpit view shows that type's own cockpit; C switches
 * between the two; at full throttle the afterburner lights and its flame is drawn behind the
 * nozzles, and it goes out again at military power. Zero console errors throughout.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { AIRCRAFT_MODELS } from '../../src/data/modelManifest';
import { fixturePointDeg } from '../../src/engine/world/fixture';
import { AIRCRAFT_DATA } from '../../src/sim/aircraft/data';
import { CIVIL_AIRCRAFT_IDS, FIGHTER_IDS, type FighterId } from '../../src/sim/types';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

/** Roles every cockpit must show (layouts/types.ts REQUIRED_ROLES). */
const REQUIRED = ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading', 'engine', 'flaps', 'gear'];
/** What the head-up / helmet display of each type is called in its layout. */
const HEAD_UP: Record<FighterId, 'hud' | 'hmd'> = { f16c: 'hud', fa18e: 'hud', f35a: 'hmd', typhoon: 'hud', su27: 'hud' };
/** Thumbnails are rendered from our models at this size (public/thumbs/aircraft). */
const THUMB = { width: 640, height: 360 };
/** Smallest comfortable touch target, CSS pixels. */
const TOUCH_MIN_PX = 44;
/**
 * Least share of the picture around the aircraft that the lit flame must add: about a tenth of
 * what the smallest flame (two nozzles seen from the chase camera) covers.
 */
const FLAME_MIN_FRACTION = 0.0005;
/**
 * Applied while measuring the flame: hides everything over the 3D view (HUD, touch controls,
 * toolbar, credits), whose own orange "AB" captions would otherwise count as flame.
 */
const ONLY_THE_3D_VIEW = '[data-testid="game-root"] > *:not(:first-child) { visibility: hidden !important; }';

async function boot(page: Page): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=fixture');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
}

async function spawnAirborne(page: Page): Promise<void> {
  const result = await page.evaluate((request) => window.__openSkies?.spawn(request), {
    ...fixturePointDeg(-6000, -6000),
    headingDeg: 90,
    mode: 'air' as const,
    aglM: 1500,
  });
  expect(result?.released).toBe(true);
}

function hook(page: Page) {
  return page.evaluate(() => {
    const os = window.__openSkies;
    if (os === undefined) {
      throw new Error('hook missing');
    }
    return { state: os.state, telemetry: os.telemetry, view: os.view, cockpit: os.cockpit };
  });
}

/** Waits until the player's aircraft is `id`, placed, and its exterior model has loaded. */
async function waitForModel(page: Page, id: string): Promise<void> {
  await page.waitForFunction(
    (aircraft) => {
      const state = window.__openSkies?.state;
      return state?.spawn === 'ready' && state.aircraft === aircraft && state.model === 'ready';
    },
    id,
    { timeout: 120_000 },
  );
}

/** Taps on a touch screen, clicks with a mouse. */
async function press(page: Page, testId: string, touch: boolean): Promise<void> {
  const target = page.getByTestId(testId);
  if (touch) {
    await target.tap();
  } else {
    await target.click();
  }
}

/**
 * Fraction of flame-coloured pixels (orange to yellow-white: bright, red well above blue) in a PNG,
 * decoded in a blank page so no image library is needed.
 */
async function warmFraction(context: BrowserContext, png: Buffer): Promise<number> {
  const page = await context.newPage();
  try {
    return await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context2d = canvas.getContext('2d');
      if (context2d === null) {
        throw new Error('2D canvas is unavailable');
      }
      context2d.drawImage(bitmap, 0, 0);
      const { data } = context2d.getImageData(0, 0, bitmap.width, bitmap.height);
      let warm = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (r > 190 && g > 90 && r - b > 60) {
          warm += 1;
        }
      }
      return warm / (bitmap.width * bitmap.height);
    }, png.toString('base64'));
  } finally {
    await page.close();
  }
}

/** Screenshot of the square around the aircraft's bounding sphere, the 3D view only. */
async function aircraftShot(page: Page): Promise<Buffer> {
  const { view } = await hook(page);
  const onScreen = view.aircraftOnScreen;
  expect(onScreen?.insideViewport).toBe(true);
  const viewport = page.viewportSize();
  const width = viewport?.width ?? 0;
  const height = viewport?.height ?? 0;
  const r = (onScreen?.radiusPx ?? 0) * 1.3;
  const x = Math.max(0, (onScreen?.x ?? 0) - r);
  const y = Math.max(0, (onScreen?.y ?? 0) - r);
  return page.screenshot({
    clip: { x, y, width: Math.min(2 * r, width - x), height: Math.min(2 * r, height - y) },
    style: ONLY_THE_3D_VIEW,
  });
}

test.describe('fighter jets', () => {
  test('the picker groups civil types and fighter jets, and each jet can be chosen and flown', async ({
    page,
    isMobile,
  }) => {
    const watch = await boot(page);
    await spawnAirborne(page);
    const menu = page.getByTestId('main-menu');

    for (const id of FIGHTER_IDS) {
      await press(page, 'toolbar-menu', isMobile);
      await press(page, 'pause-change-aircraft', isMobile);
      await expect(menu).toHaveAttribute('data-step', 'aircraft');

      // Two groups: the five civil types, then the five fighters with the not-affiliated note.
      const civil = page.getByTestId('aircraft-group-civil');
      const fighters = page.getByTestId('aircraft-group-fighter');
      await expect(civil).toContainText('Civil');
      await expect(fighters).toContainText('Fighter jets');
      await expect(civil.getByRole('radio')).toHaveCount(CIVIL_AIRCRAFT_IDS.length);
      await expect(fighters.getByRole('radio')).toHaveCount(FIGHTER_IDS.length);
      const note = page.getByTestId('fighter-disclaimer');
      for (const maker of ['Lockheed Martin', 'Boeing', 'Eurofighter', 'Sukhoi']) {
        await expect(note).toContainText(maker);
      }
      await expect(note).toContainText('not affiliated');

      const option = page.getByTestId(`aircraft-option-${id}`);
      await option.scrollIntoViewIfNeeded();
      // Big enough to hit with a finger, and on screen across the phone's width.
      const box = await option.boundingBox();
      const viewport = page.viewportSize();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_MIN_PX);
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
      await press(page, `aircraft-option-${id}`, isMobile);
      await expect(option).toHaveAttribute('aria-checked', 'true');

      // The details: our model's picture at full size, and the fighter figures.
      const details = page.getByTestId('aircraft-details');
      await expect(details).toHaveAttribute('data-aircraft', id);
      await expect(details).toContainText(AIRCRAFT_DATA[id].name);
      await expect(details.getByTestId('spec-cruise')).toContainText('Maximum speed');
      await expect(details.getByTestId('spec-cruise')).toContainText('Mach');
      await expect(details.getByTestId('spec-engines')).toContainText('afterburner');
      await expect(details.getByTestId('spec-ceiling')).toBeVisible();
      await expect(details.getByTestId('spec-gLimit')).toContainText('g');
      const picture = option.locator('img');
      await expect(picture).toHaveJSProperty('complete', true);
      expect(await picture.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([
        THUMB.width,
        THUMB.height,
      ]);

      await press(page, 'menu-step-session', isMobile);
      await expect(page.getByTestId('menu-briefing')).toContainText('Where I am now');
      await press(page, 'menu-fly', isMobile);
      await expect(menu).toBeHidden();
      await waitForModel(page, id);
      const { state, view } = await hook(page);
      expect(state.aircraft).toBe(id);
      expect(state.crashed).toBeNull();
      expect(view.aircraftShown).toBe(true);
      if (isMobile) {
        // On a phone the place-name line spans the width under the cards: it starts below the
        // fighter's airspeed card, which is two rows taller than a civil one (G, alpha).
        await expect(page.getByTestId('hud-g')).toBeVisible();
        const cardBottom = await page.getByTestId('hud-speed').evaluate((element) => element.getBoundingClientRect().bottom);
        const placeTop = await page.getByLabel('Current place').evaluate((element) => element.getBoundingClientRect().top);
        expect(cardBottom).toBeLessThanOrEqual(placeTop);
      }
    }
    await expectClean(page, watch);
  });

  for (const id of FIGHTER_IDS) {
    test(`${id}: chase view, its own cockpit, C key, afterburner flame`, async ({ page, context }) => {
      const watch = await boot(page);
      await page.evaluate(() => window.__openSkies?.setRealtime(false));
      await spawnAirborne(page);
      await page.evaluate((type) => window.__openSkies?.setAircraft(type), id);
      await page.evaluate(() => window.__openSkies?.setView('external'));
      await waitForModel(page, id);
      await page.evaluate(() => window.__openSkies?.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.5, gearDown: false }));
      await page.evaluate(() => window.__openSkies?.advance(1));
      await waitFrames(page, 3);

      // Chase: the camera sits at the default distance for this type's bounding radius and the
      // model is drawn inside the picture at a sensible size.
      let { view, state } = await hook(page);
      expect(state.view).toBe('external');
      expect(view.aircraftShown).toBe(true);
      expect(view.orbit.distanceM).toBeCloseTo(3.2 * AIRCRAFT_MODELS[id].boundingRadiusM, 1);
      expect(view.aircraftOnScreen?.insideViewport).toBe(true);
      const viewport = page.viewportSize();
      const shorter = Math.min(viewport?.width ?? 0, viewport?.height ?? 0);
      expect(view.aircraftOnScreen?.radiusPx ?? 0).toBeGreaterThan(shorter * 0.15);
      expect(view.aircraftOnScreen?.radiusPx ?? 0).toBeLessThan(shorter * 0.9);

      // Below the detent: no afterburner, no flame.
      let telemetry = (await hook(page)).telemetry;
      expect(telemetry.afterburner ?? 'off').toBe('off');
      const dryShot = await aircraftShot(page);
      const dry = await warmFraction(context, dryShot);

      // Full throttle lights the afterburner; its flame is drawn behind the nozzles.
      await page.evaluate(() => window.__openSkies?.setControls({ throttle: 1 }));
      await page.evaluate(() => window.__openSkies?.advance(6));
      await waitFrames(page, 3);
      telemetry = (await hook(page)).telemetry;
      expect(telemetry.afterburner).toBe('lit');
      const litShot = await aircraftShot(page);
      const lit = await warmFraction(context, litShot);
      expect(lit, `flame-coloured fraction ${lit} with afterburner, ${dry} without`).toBeGreaterThan(dry + FLAME_MIN_FRACTION);

      // Back to military power: it goes out again.
      await page.evaluate(() => window.__openSkies?.setControls({ throttle: 0.5 }));
      await page.evaluate(() => window.__openSkies?.advance(3));
      await waitFrames(page, 3);
      telemetry = (await hook(page)).telemetry;
      expect(telemetry.afterburner ?? 'off').toBe('off');
      const outShot = await aircraftShot(page);
      const out = await warmFraction(context, outShot);
      test.info().annotations.push({ type: 'flame-coloured fraction', description: `dry ${dry}, lit ${lit}, cancelled ${out}` });
      await test.info().attach('military power', { body: dryShot, contentType: 'image/png' });
      await test.info().attach('afterburner lit', { body: litShot, contentType: 'image/png' });
      await test.info().attach('afterburner cancelled', { body: outShot, contentType: 'image/png' });
      expect(out, `flame-coloured fraction ${out} after cancelling, ${lit} lit`).toBeLessThan(lit - FLAME_MIN_FRACTION);

      // Cockpit: this type's own layout, its head-up or helmet display, no errors, the instruments
      // showing the flight, the own exterior hidden.
      await page.evaluate(() => window.__openSkies?.setView('cockpit'));
      await waitFrames(page, 3);
      await expect.poll(async () => (await hook(page)).cockpit.aircraft).toBe(id);
      let cockpit = (await hook(page)).cockpit;
      expect(cockpit.shown).toBe(true);
      expect(cockpit.error).toBeNull();
      expect(cockpit.instrumentFit).toBeTruthy();
      const roles = new Set<string>(cockpit.faces.flatMap((f) => f.roles));
      for (const role of REQUIRED) {
        expect(roles.has(role), `${id} ${role}`).toBe(true);
      }
      const faceIds = cockpit.faces.map((f) => f.id);
      if (HEAD_UP[id] === 'hud') {
        expect(faceIds).toContain('hud');
      } else {
        expect(faceIds).not.toContain('hud');
      }
      expect(cockpit.drawCalls).toBeGreaterThan(0);
      await expect.poll(async () => (await hook(page)).cockpit.readings?.afterburner ?? null).toBe('off');
      ({ view } = await hook(page));
      expect(view.aircraftShown).toBe(false);
      expect(view.cameraToEyeM).toBeLessThan(0.05);
      expect(cockpit.alignment?.directionErrorDeg ?? 99).toBeLessThan(0.01);

      // C switches to the chase view and back, instantly both ways.
      const canvas = page.getByTestId('cockpit-canvas');
      await page.keyboard.press('KeyC');
      expect((await hook(page)).state.view).toBe('external');
      await expect(canvas).toBeHidden();
      await waitFrames(page, 2);
      expect((await hook(page)).view.aircraftShown).toBe(true);
      await page.keyboard.press('KeyC');
      await waitFrames(page, 2);
      ({ state } = await hook(page));
      expect(state.view).toBe('cockpit');
      await expect(canvas).toBeVisible();
      cockpit = (await hook(page)).cockpit;
      expect(cockpit.aircraft).toBe(id);
      expect(cockpit.error).toBeNull();
      await expectClean(page, watch);
    });
  }
});
