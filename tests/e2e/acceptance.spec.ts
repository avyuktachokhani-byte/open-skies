/**
 * Definition-of-done checks that the feature specs leave open, in the fixture world (no network):
 *
 *  - take-off on a phone with the on-screen controls alone (the keyboard take-off is in
 *    flight.spec.ts, desktop project);
 *  - switching views with the C key, the toolbar's view button and (phone) the on-screen View
 *    button, on both projects;
 *  - the flight keys flight.spec.ts does not press: W / S pitch, A / D roll, Q / E rudder;
 *  - the settings no other spec changes: graphics quality, debug readout, handling, inverted pitch.
 *
 * Real input events (keys, DevTools-protocol touches, clicks); the simulation is moved with
 * advance() so nothing depends on the software-rendered frame rate. Every test ends with zero
 * console errors and zero page errors.
 */
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const KNOT = 1852 / 3600;

type OpenSkies = NonNullable<Window['__openSkies']>;

async function boot(page: Page): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=fixture');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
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

function hook(page: Page): Promise<OpenSkies> {
  return page.evaluate(() => {
    const api = window.__openSkies;
    if (api === undefined) {
      throw new Error('hook missing');
    }
    // The getters are read here, in the page; what comes back is a plain copy.
    return { telemetry: api.telemetry, controls: api.controls, state: api.state, view: api.view, cockpit: api.cockpit } as OpenSkies;
  });
}

const telemetry = (page: Page) => page.evaluate(() => window.__openSkies?.telemetry as OpenSkies['telemetry']);
const controls = (page: Page) => page.evaluate(() => window.__openSkies?.controls as OpenSkies['controls']);
const flightState = (page: Page) => page.evaluate(() => window.__openSkies?.state as OpenSkies['state']);
const advance = (page: Page, seconds: number) => page.evaluate((s) => window.__openSkies?.advance(s) ?? 0, seconds);

async function spawn(page: Page, eastM: number, northM: number, headingDeg: number, mode: 'air' | 'ground', aglM?: number) {
  const point = fixturePointDeg(eastM, northM);
  const result = await page.evaluate((request) => window.__openSkies?.spawn(request), { ...point, headingDeg, mode, aglM });
  expect(result?.released).toBe(true);
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 60_000 });
}

async function advanceUntil(
  page: Page,
  maxSeconds: number,
  step: number,
  done: (t: OpenSkies['telemetry'], s: OpenSkies['state']) => boolean,
): Promise<boolean> {
  for (let elapsed = 0; elapsed < maxSeconds; elapsed += step) {
    await advance(page, step);
    if (done(await telemetry(page), await flightState(page))) {
      return true;
    }
  }
  return false;
}

/** Several fingers at once through the DevTools protocol (each event lists every finger that is down). */
class Fingers {
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  send(type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: { id: number; x: number; y: number }[]): Promise<unknown> {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fingers.map(({ id, x, y }) => ({ id, x, y, radiusX: 4, radiusY: 4, force: 1 })),
    });
  }

  async tap(locator: Locator): Promise<void> {
    const { x, y } = await centre(locator);
    await this.send('touchStart', [{ id: 9, x, y }]);
    await this.send('touchEnd', []);
  }

  detach(): Promise<void> {
    return this.cdp.detach();
  }
}

async function centre(locator: Locator): Promise<{ x: number; y: number; top: number; height: number }> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('element has no box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y, height: box.height };
}

/** The camera really is where the view says: at the pilot's eye (cockpit) or well behind (chase). */
async function expectView(page: Page, view: 'cockpit' | 'external'): Promise<void> {
  expect((await flightState(page)).view).toBe(view);
  await waitFrames(page, 2);
  const { view: camera, cockpit } = await hook(page);
  if (view === 'cockpit') {
    expect(camera.cameraToEyeM).toBeLessThan(0.05);
    expect(camera.aircraftShown).toBe(false);
    expect(cockpit.shown).toBe(true);
  } else {
    expect(camera.cameraToAircraftM).toBeGreaterThan(15);
    expect(camera.aircraftShown).toBe(true);
    expect(cockpit.shown).toBe(false);
  }
}

test.describe('definition of done: take-off, views, keys', () => {
  test('take-off on a phone with the on-screen controls only', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device; the keyboard take-off is in flight.spec.ts.');
    const watch = await boot(page);
    await spawn(page, FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    expect((await telemetry(page)).parkingBrake).toBe(true);
    const fingers = await Fingers.on(page);

    // PARK off, then slide the throttle to the top.
    await fingers.tap(page.getByTestId('touch-parking-brake'));
    expect((await controls(page)).parkingBrake).toBe(false);
    const track = await centre(page.getByTestId('touch-throttle'));
    const start = { id: 1, x: track.x, y: track.top + track.height - 10 };
    await fingers.send('touchStart', [start]);
    for (let i = 1; i <= 6; i += 1) {
      await fingers.send('touchMove', [{ ...start, y: start.y - ((track.height + 20) * i) / 6 }]);
    }
    await fingers.send('touchEnd', []);
    await waitFrames(page, 2);
    expect((await controls(page)).throttle).toBe(1);

    // Ground roll to 55 KIAS, then pull the stick back (finger dragged down) to rotate.
    expect(await advanceUntil(page, 45, 1, (t) => t.iasMs > 55 * KNOT)).toBe(true);
    expect((await telemetry(page)).onGround).toBe(true);
    const stick = await centre(page.getByTestId('touch-stick'));
    const finger = { id: 2, x: stick.x, y: stick.y };
    await fingers.send('touchStart', [finger]);
    for (let i = 1; i <= 5; i += 1) {
      await fingers.send('touchMove', [{ ...finger, y: stick.y + 9 * i }]);
    }
    // Pointer moves land with the next frame; the stick reaches the controls on the next step.
    await waitFrames(page, 2);
    expect(await page.evaluate(() => window.__openSkies?.touch.pitch ?? 0)).toBeGreaterThan(0.6);
    await advance(page, 0.6);
    expect((await controls(page)).pitch).toBeGreaterThan(0.6);
    await fingers.send('touchEnd', []);
    await fingers.detach();

    expect(await advanceUntil(page, 20, 0.5, (t) => !t.onGround && (t.aglM ?? 0) > 3)).toBe(true);
    expect(await advanceUntil(page, 120, 2, (t, s) => (t.aglM ?? 0) > 150 || s.crashCount > 0)).toBe(true);
    const t = await telemetry(page);
    expect((await flightState(page)).crashCount).toBe(0);
    expect(t.aglM ?? 0).toBeGreaterThan(150);
    expect(t.verticalSpeedMs).toBeGreaterThan(0);
    expect(Math.abs(t.headingDeg - 90)).toBeLessThan(10);
    await expect(page.getByTestId('hud-agl')).not.toContainText('AGL 0 ft');
    await expectClean(page, watch);
  });

  test('views: the C key, the toolbar button and the on-screen button switch at once', async ({ page }, info) => {
    const watch = await boot(page);
    const mobile = info.project.name === 'mobile';
    await expectView(page, 'external');

    // C key (a hardware keyboard on a phone or tablet works the same).
    await page.keyboard.press('KeyC');
    await expectView(page, 'cockpit');
    await page.keyboard.press('KeyC');
    await expectView(page, 'external');

    // The toolbar's view button (pinned: on the bar on every screen).
    const toolbarView = page.getByTestId('toolbar-view');
    await expect(toolbarView).toBeVisible();
    await expect(toolbarView).toHaveAccessibleName(/Switch to the cockpit view/);
    await (mobile ? toolbarView.tap() : toolbarView.click());
    await expectView(page, 'cockpit');
    await expect(toolbarView).toHaveAccessibleName(/Switch to the outside view/);
    await (mobile ? toolbarView.tap() : toolbarView.click());
    await expectView(page, 'external');

    // Phones: the View button among the on-screen flight controls.
    if (mobile) {
      const fingers = await Fingers.on(page);
      await fingers.tap(page.getByTestId('touch-view'));
      await expect.poll(async () => (await flightState(page)).view).toBe('cockpit');
      await expectView(page, 'cockpit');
      await fingers.tap(page.getByTestId('touch-view'));
      await expect.poll(async () => (await flightState(page)).view).toBe('external');
      await expectView(page, 'external');
      await fingers.detach();
    }
    await expectClean(page, watch);
  });

  test('toolbar "Fly with friends": opens the room step where the aircraft is, holds the flight, and gives it back', async ({ page }, info) => {
    const watch = await boot(page);
    const press = (locator: Locator) => (info.project.name === 'mobile' ? locator.tap() : locator.click());
    await spawn(page, -6000, -6000, 90, 'air', 600);
    await advance(page, 1);
    const before = await telemetry(page);
    expect((await flightState(page)).paused).toBe(false);

    // On phones it sits under "More" (the toolbar has more items than fit).
    if ((await page.getByTestId('toolbar-rooms').count()) === 0) {
      await press(page.getByTestId('toolbar-more'));
    }
    const rooms = page.getByTestId('toolbar-rooms');
    await expect(rooms).toHaveAccessibleName(/Fly with friends/);
    await press(rooms);
    const menu = page.getByTestId('main-menu');
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('data-step', 'session');
    await expect(page.getByTestId('room-session')).toBeVisible();
    await expect(page.getByTestId('room-create')).toBeVisible();
    await expect(page.getByTestId('menu-summary')).toContainText('Where I am');
    // The flight is held while the menu is open: no time passes, the aircraft stays put.
    expect((await flightState(page)).paused).toBe(true);
    await advance(page, 2);
    const held = await telemetry(page);
    expect(Math.abs(held.latDeg - before.latDeg) * 111_000).toBeLessThan(1);
    expect(Math.abs(held.lonDeg - before.lonDeg) * 111_000).toBeLessThan(1);

    // Closing the menu gives the flight back, unpaused, where it was.
    await press(page.getByTestId('menu-close'));
    await expect(menu).toBeHidden();
    await expect.poll(async () => (await flightState(page)).paused).toBe(false);
    await advance(page, 1);
    expect((await telemetry(page)).lonDeg).toBeGreaterThan(before.lonDeg);
    await expectClean(page, watch);
  });

  test('settings take effect: graphics quality, debug readout, handling, inverted pitch keys', async ({ page }, info) => {
    const watch = await boot(page);
    const mobile = info.project.name === 'mobile';
    const press = (locator: Locator) => (mobile ? locator.tap() : locator.click());
    const dialog = page.getByTestId('settings-dialog');
    const openSettings = async (tab: 'graphics' | 'controls') => {
      if ((await page.getByTestId('toolbar-settings').count()) === 0) {
        await press(page.getByTestId('toolbar-more'));
      }
      await press(page.getByTestId('toolbar-settings'));
      await expect(dialog).toBeVisible();
      await press(dialog.locator(`#settings-tab-${tab}`));
    };
    const closeSettings = async () => {
      await press(dialog.getByTestId('dialog-close'));
      await expect(dialog).toHaveCount(0);
    };
    /** Drawing-buffer pixels per CSS pixel of the 3D canvas (the render resolution). */
    const renderScale = () =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.cesium-widget canvas');
        return canvas === null ? 0 : canvas.width / canvas.clientWidth;
      });

    // Graphics quality: High renders at the device pixel ratio (up to 2), Low at one pixel per
    // CSS pixel scaled by three quarters (src/engine/world/quality.ts).
    await openSettings('graphics');
    await press(dialog.getByTestId('settings-quality').locator('[data-value="high"]'));
    await expect(dialog.getByTestId('settings-quality-now')).toHaveText('In effect now: High.');
    await waitFrames(page, 3);
    const high = await renderScale();
    await press(dialog.getByTestId('settings-quality').locator('[data-value="low"]'));
    await expect(dialog.getByTestId('settings-quality-now')).toHaveText('In effect now: Low.');
    await waitFrames(page, 3);
    const low = await renderScale();
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    expect(high).toBeCloseTo(Math.min(dpr, 2), 2);
    expect(low).toBeCloseTo(Math.min(dpr, 1) * 0.75, 2);

    // Debug readout on and off.
    await press(dialog.getByTestId('settings-debug'));
    await closeSettings();
    await expect(page.getByTestId('debug-readout')).toBeVisible();
    await expect(page.getByTestId('debug-fps')).toBeVisible();
    await openSettings('graphics');
    await press(dialog.getByTestId('settings-debug'));
    await closeSettings();
    await expect(page.getByTestId('debug-readout')).toHaveCount(0);

    // Handling: Realistic reaches the engine, and back to Assisted.
    await openSettings('controls');
    await press(dialog.getByTestId('settings-handling').locator('[data-value="realistic"]'));
    await expect.poll(async () => (await flightState(page)).handlingMode).toBe('realistic');
    await press(dialog.getByTestId('settings-handling').locator('[data-value="assisted"]'));
    await expect.poll(async () => (await flightState(page)).handlingMode).toBe('assisted');

    // Invert pitch keys: W now raises the nose.
    await press(dialog.getByTestId('settings-invert-pitch'));
    await expect(dialog.getByTestId('settings-invert-pitch')).toHaveAttribute('aria-checked', 'true');
    await closeSettings();
    await spawn(page, -6000, -6000, 90, 'air', 600);
    await page.keyboard.down('KeyW');
    await advance(page, 1);
    expect((await controls(page)).pitch).toBeGreaterThan(0.5);
    await page.keyboard.up('KeyW');
    await expectClean(page, watch);
  });

  test('W / S pitch, A / D roll and Q / E rudder fly the aircraft', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
    const watch = await boot(page);
    await spawn(page, -6000, -6000, 90, 'air', 600);
    await advance(page, 0.1);

    const hold = async (code: string, seconds: number) => {
      await page.keyboard.down(code);
      await advance(page, seconds);
      const held = await controls(page);
      const after = await telemetry(page);
      await page.keyboard.up(code);
      return { held, after };
    };
    const settle = async () => {
      await advance(page, 6);
      const t = await telemetry(page);
      expect(Math.abs(t.rollDeg)).toBeLessThan(5);
    };

    // W: nose down; S: nose up.
    let before = await telemetry(page);
    let r = await hold('KeyW', 1.5);
    expect(r.held.pitch).toBeLessThan(-0.5);
    expect(r.after.pitchDeg - before.pitchDeg).toBeLessThan(-2);
    // Released keys centre the stick within a fraction of a second.
    await advance(page, 0.5);
    expect((await controls(page)).pitch).toBe(0);
    before = await telemetry(page);
    r = await hold('KeyS', 2);
    expect(r.held.pitch).toBeGreaterThan(0.5);
    expect(r.after.pitchDeg - before.pitchDeg).toBeGreaterThan(2);
    await settle();

    // A: roll left; D: roll right.
    before = await telemetry(page);
    r = await hold('KeyA', 1.5);
    expect(r.held.roll).toBeLessThan(-0.5);
    expect(r.after.rollDeg - before.rollDeg).toBeLessThan(-8);
    await advance(page, 0.5);
    expect((await controls(page)).roll).toBe(0);
    await settle();
    before = await telemetry(page);
    r = await hold('KeyD', 1.5);
    expect(r.held.roll).toBeGreaterThan(0.5);
    expect(r.after.rollDeg - before.rollDeg).toBeGreaterThan(8);
    await settle();

    // Q: rudder left, the nose swings left; E: rudder right, the nose swings right.
    const turn = (from: number, to: number) => ((to - from + 540) % 360) - 180;
    before = await telemetry(page);
    r = await hold('KeyQ', 2);
    expect(r.held.yaw).toBeLessThan(-0.5);
    expect(turn(before.headingDeg, r.after.headingDeg)).toBeLessThan(-1);
    await advance(page, 1);
    expect((await controls(page)).yaw).toBe(0);
    await settle();
    before = await telemetry(page);
    r = await hold('KeyE', 2);
    expect(r.held.yaw).toBeGreaterThan(0.5);
    expect(turn(before.headingDeg, r.after.headingDeg)).toBeGreaterThan(1);
    await advance(page, 1);
    expect((await controls(page)).yaw).toBe(0);

    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });
});
