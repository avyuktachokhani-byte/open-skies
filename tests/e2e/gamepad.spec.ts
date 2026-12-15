/**
 * Game controllers (engine/input/gamepad.ts, layout in engine/input/gamepadMapping.ts) in the
 * fixture world. The browser's Gamepad API is replaced before the page loads by
 * `navigator.getGamepads()` returning fake pads that the test moves (window.__pads), exactly
 * what the engine polls every frame; connect / disconnect events are fired as a real browser
 * would. The simulation is moved with advance(). Every test ends with zero console errors.
 */
import { expect, test, type Page } from '@playwright/test';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

interface FakePads {
  connect(index: number, id: string, mapping?: string): void;
  disconnect(index: number): void;
  axis(index: number, axis: number, value: number): void;
  button(index: number, button: number, value: number): void;
}

declare global {
  interface Window {
    __pads?: FakePads;
  }
}

type OpenSkies = NonNullable<Window['__openSkies']>;

const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const STICK = 'Logitech Extreme 3D (Vendor: 046d Product: c215)';
/** Standard-layout numbers (https://w3c.github.io/gamepad/#remapping). */
const B = { a: 0, b: 1, x: 2, y: 3, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13 } as const;
const AXIS = { leftX: 0, leftY: 1, rightY: 3 } as const;

/** Installs the fake Gamepad API before any page script runs. */
async function installFakePads(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface FakeButton {
      pressed: boolean;
      touched: boolean;
      value: number;
    }
    interface FakePad {
      index: number;
      id: string;
      mapping: string;
      connected: boolean;
      timestamp: number;
      axes: number[];
      buttons: FakeButton[];
    }
    const pads: (FakePad | null)[] = [null, null, null, null];
    Object.defineProperty(Navigator.prototype, 'getGamepads', {
      configurable: true,
      value: () => pads.slice(),
    });
    window.__pads = {
      connect(index, id, mapping = 'standard') {
        pads[index] = {
          index,
          id,
          mapping,
          connected: true,
          timestamp: performance.now(),
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        };
        window.dispatchEvent(new Event('gamepadconnected'));
      },
      disconnect(index) {
        const pad = pads[index];
        if (pad !== null) {
          pad.connected = false;
        }
        pads[index] = null;
        window.dispatchEvent(new Event('gamepaddisconnected'));
      },
      axis(index, axis, value) {
        const pad = pads[index];
        if (pad !== null) {
          pad.axes[axis] = value;
          pad.timestamp = performance.now();
        }
      },
      button(index, button, value) {
        const pad = pads[index];
        if (pad !== null) {
          pad.buttons[button] = { pressed: value >= 0.5, touched: value > 0, value };
          pad.timestamp = performance.now();
        }
      },
    };
  });
}

async function boot(page: Page): Promise<Watch> {
  await installFakePads(page);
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

function api(page: Page): Promise<Pick<OpenSkies, 'controls' | 'gamepad' | 'telemetry' | 'state' | 'touch'>> {
  return page.evaluate(() => {
    const hook = window.__openSkies;
    if (hook === undefined) {
      throw new Error('hook missing');
    }
    return { controls: hook.controls, gamepad: hook.gamepad, telemetry: hook.telemetry, state: hook.state, touch: hook.touch };
  });
}

const pads = (page: Page) => ({
  connect: (index: number, id: string, mapping?: string) =>
    page.evaluate(([i, name, m]) => window.__pads?.connect(i, name, m), [index, id, mapping] as const),
  disconnect: (index: number) => page.evaluate((i) => window.__pads?.disconnect(i), index),
  axis: (index: number, axis: number, value: number) =>
    page.evaluate(([i, a, v]) => window.__pads?.axis(i, a, v), [index, axis, value] as const),
  button: (index: number, button: number, value: number) =>
    page.evaluate(([i, b, v]) => window.__pads?.button(i, b, v), [index, button, value] as const),
});

const advance = (page: Page, seconds: number) => page.evaluate((s) => window.__openSkies?.advance(s), seconds);

/** The engine reads the pads once per rendered frame: let two frames pass, then one physics step. */
async function poll(page: Page): Promise<void> {
  await waitFrames(page, 2);
  await advance(page, 1 / 60);
}

/** A press: down for two frames, then up for two frames. */
async function press(page: Page, index: number, button: number): Promise<void> {
  await pads(page).button(index, button, 1);
  await waitFrames(page, 2);
  await pads(page).button(index, button, 0);
  await waitFrames(page, 2);
}

async function spawnInAir(page: Page, aircraft: string): Promise<void> {
  await page.evaluate(async (id) => {
    const hook = window.__openSkies;
    if (hook === undefined) {
      throw new Error('hook missing');
    }
    hook.setAircraft(id as never);
    await hook.spawn({ latDeg: 10, lonDeg: -30.03, headingDeg: 90, mode: 'air' });
  }, aircraft);
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
  await advance(page, 0.1);
}

test.describe('game controllers', () => {
  test('a standard controller flies the aircraft: sticks, triggers, every button', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same input code on every screen; run once.');
    const watch = await boot(page);
    const pad = pads(page);
    await spawnInAir(page, 'da62');
    expect((await api(page)).gamepad).toMatchObject({ supported: true, enabled: true, pads: [] });

    await pad.connect(0, XBOX);
    await poll(page);
    expect((await api(page)).gamepad.pads).toEqual([{ index: 0, id: XBOX, name: 'Xbox Wireless Controller', standard: true }]);

    // A resting stick that drifts a little stays inside the dead zone.
    await pad.axis(0, AXIS.leftX, 0.1);
    await pad.axis(0, AXIS.leftY, -0.08);
    await poll(page);
    let state = await api(page);
    expect(state.gamepad.reading).toMatchObject({ pitch: 0, roll: 0 });
    expect(state.controls).toMatchObject({ pitch: 0, roll: 0 });

    // Left stick pulled back: nose up, and the aircraft pitches up.
    await pad.axis(0, AXIS.leftX, 0);
    await pad.axis(0, AXIS.leftY, 0.8);
    await poll(page);
    state = await api(page);
    expect(state.controls.pitch).toBeGreaterThan(0.5);
    const pitchBefore = state.telemetry.pitchDeg;
    await advance(page, 1.5);
    expect((await api(page)).telemetry.pitchDeg - pitchBefore).toBeGreaterThan(3);
    await pad.axis(0, AXIS.leftY, 0);
    await poll(page);
    expect((await api(page)).controls.pitch).toBe(0);

    // Left stick right: roll right.
    await pad.axis(0, AXIS.leftX, 1);
    await poll(page);
    expect((await api(page)).controls.roll).toBeCloseTo(1, 5);
    await pad.axis(0, AXIS.leftX, 0);

    // Triggers: rudder, analogue; both together cancel out.
    await pad.button(0, B.rt, 1);
    await poll(page);
    expect((await api(page)).controls.yaw).toBeCloseTo(1, 5);
    await pad.button(0, B.lt, 1);
    await poll(page);
    expect((await api(page)).controls.yaw).toBe(0);
    await pad.button(0, B.rt, 0);
    await pad.button(0, B.lt, 0.5);
    await poll(page);
    state = await api(page);
    expect(state.controls.yaw).toBeLessThan(-0.4);
    expect(state.controls.yaw).toBeGreaterThan(-0.6);
    await pad.button(0, B.lt, 0);
    await poll(page);
    expect((await api(page)).controls.yaw).toBe(0);

    // Right stick up: the throttle lever moves (0.5 per second at full deflection) and stays.
    await page.evaluate(() => window.__openSkies?.setControls({ throttle: 0.2 }));
    await pad.axis(0, AXIS.rightY, -1);
    await waitFrames(page, 2);
    await advance(page, 1);
    await pad.axis(0, AXIS.rightY, 0);
    await poll(page);
    const throttle = (await api(page)).controls.throttle;
    expect(throttle).toBeGreaterThan(0.65);
    expect(throttle).toBeLessThan(0.75);
    await advance(page, 0.5);
    expect((await api(page)).controls.throttle).toBeCloseTo(throttle, 5);

    // A: gear (an air spawn starts with it up).
    expect((await api(page)).controls.gearDown).toBe(false);
    await press(page, 0, B.a);
    expect((await api(page)).controls.gearDown).toBe(true);
    await press(page, 0, B.a);
    expect((await api(page)).controls.gearDown).toBe(false);

    // D-pad: flaps one notch per press.
    await press(page, 0, B.down);
    expect((await api(page)).controls.flapIndex).toBe(1);
    await press(page, 0, B.up);
    expect((await api(page)).controls.flapIndex).toBe(0);

    // B: wheel brakes while held; a press releases a set parking brake.
    await pad.button(0, B.b, 1);
    await poll(page);
    expect((await api(page)).controls.brake).toBe(1);
    await pad.button(0, B.b, 0);
    await poll(page);
    expect((await api(page)).controls.brake).toBe(0);
    await page.evaluate(() => window.__openSkies?.setControls({ parkingBrake: true }));
    await press(page, 0, B.b);
    expect((await api(page)).controls.parkingBrake).toBe(false);

    // Y: view.
    await press(page, 0, B.y);
    expect((await api(page)).state.view).toBe('cockpit');
    await press(page, 0, B.y);
    expect((await api(page)).state.view).toBe('external');

    // Back / View: the world map.
    await press(page, 0, B.back);
    expect((await api(page)).state.mapOpen).toBe(true);
    await expect(page.getByTestId('world-map')).toBeVisible();
    await press(page, 0, B.back);
    expect((await api(page)).state.mapOpen).toBe(false);

    // Start: pause, and Start again resumes (the pads are read while paused).
    await press(page, 0, B.start);
    expect((await api(page)).state.paused).toBe(true);
    await expect(page.getByTestId('hud-paused')).toBeVisible();
    await press(page, 0, B.start);
    expect((await api(page)).state.paused).toBe(false);

    // X: spoilers, on an airliner.
    await spawnInAir(page, 'a320neo');
    await press(page, 0, B.x);
    expect((await api(page)).controls.spoiler).toBe(1);
    await press(page, 0, B.x);
    expect((await api(page)).controls.spoiler).toBe(0);
    expect((await api(page)).gamepad.lastPressed).toBe('spoilers');

    await expectClean(page, watch);
  });

  test('hot-plug, two controllers at once, an unknown layout, and menus', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same input code on every screen; run once.');
    const watch = await boot(page);
    const pad = pads(page);
    await spawnInAir(page, 'c172s');

    // Plugged in mid-flight: picked up without a reload.
    await pad.connect(0, XBOX);
    await pad.connect(1, STICK, '');
    await poll(page);
    expect((await api(page)).gamepad.pads).toEqual([
      { index: 0, id: XBOX, name: 'Xbox Wireless Controller', standard: true },
      { index: 1, id: STICK, name: 'Logitech Extreme 3D', standard: false },
    ]);

    // Both sticks count; the unknown layout's main stick works, its buttons do nothing.
    await pad.axis(0, AXIS.leftY, 0.5);
    await poll(page);
    const one = (await api(page)).controls.pitch;
    await pad.axis(1, AXIS.leftY, 0.5);
    await poll(page);
    const two = (await api(page)).controls.pitch;
    expect(one).toBeGreaterThan(0.1);
    expect(two).toBeCloseTo(2 * one, 5);
    const flaps = (await api(page)).controls.flapIndex;
    await press(page, 1, B.down);
    await press(page, 1, B.y);
    expect((await api(page)).controls.flapIndex).toBe(flaps);
    expect((await api(page)).state.view).toBe('external');

    // Unplugged while deflected: its share goes; the last one gone centres the stick.
    await pad.disconnect(1);
    await poll(page);
    expect((await api(page)).gamepad.pads).toHaveLength(1);
    expect((await api(page)).controls.pitch).toBeCloseTo(one, 5);
    await pad.disconnect(0);
    await poll(page);
    let state = await api(page);
    expect(state.gamepad.pads).toEqual([]);
    expect(state.controls.pitch).toBe(0);

    // Back again; then a menu: the controller stops flying, the settings screen shows it live.
    await pad.connect(0, XBOX);
    await poll(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-resume')).toBeVisible();
    await pad.axis(0, AXIS.leftY, 1);
    await waitFrames(page, 3);
    state = await api(page);
    expect(state.gamepad.enabled).toBe(false);
    expect(state.gamepad.reading.pitch).toBeCloseTo(1, 5);
    expect(state.controls.pitch).toBe(0);
    // Start inside a menu does nothing (the menu decides about the pause).
    await press(page, 0, B.start);
    expect((await api(page)).state.paused).toBe(true);

    await page.getByTestId('pause-settings').click();
    const dialog = page.getByTestId('settings-dialog');
    await dialog.locator('#settings-tab-controls').click();
    const section = dialog.getByTestId('settings-gamepad');
    await expect(section.getByTestId('gamepad-pad')).toHaveText(/Xbox Wireless Controller.*Standard layout/);
    await expect(section.getByTestId('gamepad-live-pitch')).toHaveAttribute('aria-valuenow', '100');
    // Every meter follows its control: roll (left stick across; the stick's travel is a circle, so
    // it is centred fore and aft first), rudder (triggers), throttle (right stick).
    await pad.axis(0, AXIS.leftY, 0);
    await pad.axis(0, AXIS.leftX, -1);
    await pad.button(0, B.rt, 1);
    await pad.axis(0, AXIS.rightY, -1);
    await expect(section.getByTestId('gamepad-live-roll')).toHaveAttribute('aria-valuenow', '-100');
    await expect(section.getByTestId('gamepad-live-yaw')).toHaveAttribute('aria-valuenow', '100');
    await expect(section.getByTestId('gamepad-live-throttle')).toHaveAttribute('aria-valuenow', '100');
    await pad.button(0, B.rt, 0);
    await pad.button(0, B.lt, 1);
    await expect(section.getByTestId('gamepad-live-yaw')).toHaveAttribute('aria-valuenow', '-100');
    await pad.axis(0, AXIS.leftX, 0);
    await pad.button(0, B.lt, 0);
    await pad.axis(0, AXIS.rightY, 0);
    await pad.axis(0, AXIS.leftY, 1);
    await expect(section.getByTestId('gamepad-live-roll')).toHaveAttribute('aria-valuenow', '0');
    await expect(section.getByTestId('gamepad-live-yaw')).toHaveAttribute('aria-valuenow', '0');
    await expect(section.getByTestId('gamepad-live-throttle')).toHaveAttribute('aria-valuenow', '0');
    // Invert pitch flips the stick too: the meter shows what the aircraft will get.
    await dialog.getByTestId('settings-invert-pitch').click();
    await expect(section.getByTestId('gamepad-live-pitch')).toHaveAttribute('aria-valuenow', '-100');
    await dialog.getByTestId('settings-invert-pitch').click();
    await expect(section.getByTestId('gamepad-live-pitch')).toHaveAttribute('aria-valuenow', '100');
    await pad.button(0, B.a, 1);
    await expect(section.getByTestId('gamepad-live-pressed')).toHaveText('Pressed: gear');
    await pad.button(0, B.a, 0);
    await pad.axis(0, AXIS.leftY, 0);
    await expect(section.getByTestId('gamepad-live-pitch')).toHaveAttribute('aria-valuenow', '0');
    await expect(section).toContainText('Left / right trigger');
    // Holding A while the menu closes must not raise the gear when flying resumes.
    const gearBefore = (await api(page)).controls.gearDown;
    await pad.button(0, B.a, 1);
    await waitFrames(page, 2);
    await page.keyboard.press('Escape');
    await page.getByTestId('pause-resume').click();
    await waitFrames(page, 3);
    await pad.button(0, B.a, 0);
    await poll(page);
    state = await api(page);
    expect(state.gamepad.enabled).toBe(true);
    expect(state.controls.gearDown).toBe(gearBefore);

    // Controls help lists the controller layout.
    await page.keyboard.press('Escape');
    await page.getByTestId('pause-controls-help').click();
    const help = page.getByTestId('help-gamepad');
    await expect(help).toContainText('Rudder left / right');
    await expect(help).toContainText('Left / right trigger');
    await expect(page.getByTestId('help-touch')).toContainText('Stick');

    await expectClean(page, watch);
  });

  test('on a phone, a resting controller does not cancel the on-screen stick', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    const watch = await boot(page);
    const pad = pads(page);
    await spawnInAir(page, 'c172s');
    await pad.connect(0, XBOX);
    await poll(page);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    const box = await page.getByTestId('touch-stick').boundingBox();
    if (box === null) {
      throw new Error('no stick');
    }
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: { x: number; y: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points.map((p) => ({ ...p, id: 1 })) });
    await touch('touchStart', [{ x, y }]);
    for (let i = 1; i <= 4; i += 1) {
      await touch('touchMove', [{ x: x + 12 * i, y }]);
    }
    await poll(page);
    let state = await api(page);
    expect(state.touch.roll).toBeGreaterThan(0.6);
    expect(state.controls.roll).toBeCloseTo(state.touch.roll, 5);
    // The controller adds to it.
    await pad.axis(0, AXIS.leftX, -0.6);
    await poll(page);
    state = await api(page);
    expect(state.controls.roll).toBeCloseTo(state.touch.roll + state.gamepad.reading.roll, 5);
    await pad.axis(0, AXIS.leftX, 0);
    await touch('touchEnd', []);
    await poll(page);
    expect((await api(page)).controls.roll).toBe(0);

    // Invert pitch (Settings > Controls) flips the on-screen stick and the controller alike.
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-settings').click();
    const dialog = page.getByTestId('settings-dialog');
    await dialog.locator('#settings-tab-controls').click();
    await dialog.getByTestId('settings-invert-pitch').click();
    await expect(dialog.getByTestId('settings-invert-pitch')).toHaveAttribute('aria-checked', 'true');
    await dialog.getByTestId('dialog-close').click();
    await expect(dialog).toBeHidden();
    // Finger pulled down: nose up normally, nose down now.
    await touch('touchStart', [{ x, y }]);
    for (let i = 1; i <= 4; i += 1) {
      await touch('touchMove', [{ x, y: y + 8 * i }]);
    }
    await poll(page);
    state = await api(page);
    expect(state.touch.pitch).toBeGreaterThan(0.2);
    expect(state.controls.pitch).toBeCloseTo(-state.touch.pitch, 5);
    // Controller stick pulled back: also nose down now, adding to the finger.
    await pad.axis(0, AXIS.leftY, 0.5);
    await poll(page);
    state = await api(page);
    expect(state.gamepad.reading.pitch).toBeGreaterThan(0.1);
    expect(state.controls.pitch).toBeCloseTo(-Math.min(1, state.touch.pitch + state.gamepad.reading.pitch), 5);
    await pad.axis(0, AXIS.leftY, 0);
    await touch('touchEnd', []);
    await cdp.detach();
    await poll(page);
    expect((await api(page)).controls.pitch).toBe(0);
    await expectClean(page, watch);
  });
});
