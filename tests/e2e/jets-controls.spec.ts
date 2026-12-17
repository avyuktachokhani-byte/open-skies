/**
 * Every control in a jet (the fighter-jet key and button audit), in the fixture world with the
 * simulation moved by advance(). The civil specs (flight, acceptance, gamepad, touch) prove each
 * key and button on the civil types, and jets-flight.spec.ts proves the afterburner gate, the
 * speedbrake key, the gear key, the brakes and the drag chute on the F-16C and the Typhoon.
 * These four tests cover what is left, on the types not flown there:
 *
 *   - F/A-18E, keyboard (desktop): all eight throttle keys through the MIL gate both ways, F / V
 *     through its three flap detents, B, W / S / A / D / Q / E, G, X, [ / ] (Realistic), C, M,
 *     T (a coordinate teleport at the jet's own speed), P, R and F3 / `;
 *   - F-16C, game controller (desktop): B, the right stick through the MIL gate both ways, the
 *     left stick, the triggers, A, the D-pad (ALT FLAPS), X, Y, LB / RB (Realistic), Back, Start;
 *   - Su-27, on-screen controls (phone): PARK, the throttle (its handle reads like the HUD: MIL),
 *     flaps (AUTO only), BRAKE streaming the drag chute on the runway (CHUTE on the HUD), the
 *     stick, the rudder, GEAR, SPD BRK, VIEW and MAP;
 *   - F-35A, the toolbar (both projects): view, map, teleport, time and weather, "Fly with
 *     friends", settings and the pause menu, and Escape on a keyboard. (Chat appears only in a
 *     room: multiplayer.spec.ts.)
 *
 * Every test ends with zero console errors, zero page errors and no third-party requests.
 */
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

type OpenSkies = NonNullable<Window['__openSkies']>;
type Telemetry = OpenSkies['telemetry'];
type FlightState = OpenSkies['state'];
type Controls = OpenSkies['controls'];

const KNOT = 1852 / 3600;
/** MIL detent of the five fighters' throttle levers (src/sim/aircraft/models). */
const DETENT = 0.77;

/** The fake pads the test moves, at window.__jetPads (gamepad.spec.ts has its own at window.__pads). */
interface FakePads {
  connect(index: number, id: string, mapping?: string): void;
  axis(index: number, axis: number, value: number): void;
  button(index: number, button: number, value: number): void;
}
type WithPads = Window & { __jetPads?: FakePads };

const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
/** Standard-layout numbers (https://w3c.github.io/gamepad/#remapping). */
const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13 } as const;
const AXIS = { leftX: 0, leftY: 1, rightY: 3 } as const;

/** The browser's Gamepad API replaced by pads the test moves (as in gamepad.spec.ts). */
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
    Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => pads.slice() });
    const fake: FakePads = {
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
    (window as WithPads).__jetPads = fake;
  });
}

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

function hook(page: Page): Promise<{ t: Telemetry; s: FlightState; c: Controls }> {
  return page.evaluate(() => {
    const api = window.__openSkies;
    if (api === undefined) {
      throw new Error('hook missing');
    }
    return { t: api.telemetry, s: api.state, c: api.controls };
  });
}

const telemetry = async (page: Page) => (await hook(page)).t;
const controls = async (page: Page) => (await hook(page)).c;
const flightState = async (page: Page) => (await hook(page)).s;
const advance = (page: Page, seconds: number) => page.evaluate((s) => window.__openSkies?.advance(s), seconds);

/** Runs the simulation in quarter seconds until `done` holds (at most `maxS`); returns whether it did. */
async function advanceUntil(page: Page, maxS: number, done: (t: Telemetry) => boolean): Promise<boolean> {
  for (let elapsed = 0; elapsed < maxS; elapsed += 0.25) {
    if (done(await telemetry(page))) return true;
    await advance(page, 0.25);
  }
  return done(await telemetry(page));
}

/** Chooses the aircraft and places it in the fixture world, metres east / north of the origin. */
async function place(page: Page, id: string, eastM: number, northM: number, headingDeg: number, mode: 'air' | 'ground', aglM?: number) {
  const point = fixturePointDeg(eastM, northM);
  const result = await page.evaluate(
    async ([type, request]) => {
      const api = window.__openSkies;
      if (api === undefined) {
        throw new Error('hook missing');
      }
      api.setAircraft(type as never);
      return api.spawn(request);
    },
    [id, { ...point, headingDeg, mode, aglM }] as const,
  );
  expect(result?.released).toBe(true);
  expect((await flightState(page)).aircraft).toBe(id);
  await advance(page, 0.1);
}

/** Holds a key for `seconds` of simulated time. */
async function holdKey(page: Page, code: string, seconds: number): Promise<void> {
  await page.keyboard.down(code);
  await advance(page, seconds);
  await page.keyboard.up(code);
}

/** Handling mode through the Settings dialog, as a player chooses it. */
async function setHandling(page: Page, mode: 'realistic' | 'assisted', touch: boolean): Promise<void> {
  const press = (locator: Locator) => (touch ? locator.tap() : locator.click());
  const dialog = page.getByTestId('settings-dialog');
  if ((await page.getByTestId('toolbar-settings').count()) === 0) {
    await press(page.getByTestId('toolbar-more'));
  }
  await press(page.getByTestId('toolbar-settings'));
  await expect(dialog).toBeVisible();
  await press(dialog.locator('#settings-tab-controls'));
  await press(dialog.getByTestId('settings-handling').locator(`[data-value="${mode}"]`));
  await expect.poll(async () => (await flightState(page)).handlingMode).toBe(mode);
  await press(dialog.getByTestId('dialog-close'));
  await expect(dialog).toHaveCount(0);
}

const turned = (from: number, to: number) => ((to - from + 540) % 360) - 180;

test.describe('every control in a jet', () => {
  test('F/A-18E on the keyboard: throttle keys through the MIL gate, flaps, brakes, stick, rudder, gear, speedbrake, trim, views, map, teleport, pause, reset, debug', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
    test.setTimeout(480_000);
    const watch = await boot(page);
    await place(page, 'fa18e', FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
    let t = await telemetry(page);
    expect(t.onGround).toBe(true);
    expect(t.parkingBrake).toBe(true);
    expect(t.leverDetent).toBeCloseTo(DETENT, 6);
    const lever = async () => (await controls(page)).throttle;

    // Throttle keys (0.5 of the lever per second). Shift from idle stops at the MIL detent...
    await holdKey(page, 'Shift', 3);
    expect(await lever()).toBeCloseTo(DETENT, 6);
    await expect(page.getByTestId('hud-throttle-value')).toHaveText('MIL');
    // ...a new stroke (a step with the keys up ends one) goes through: PageUp into the afterburner...
    await advance(page, 0.1);
    await holdKey(page, 'PageUp', 0.3);
    expect(await lever()).toBeCloseTo(DETENT + 0.15, 2);
    await expect(page.getByTestId('hud-throttle-value')).toHaveText(/^AB \d+%$/);
    expect(await advanceUntil(page, 3, (now) => now.afterburner === 'lit')).toBe(true);
    // ...Minus down from the afterburner stops at MIL again, and the afterburner goes out...
    await advance(page, 0.1);
    await holdKey(page, 'Minus', 2);
    expect(await lever()).toBeCloseTo(DETENT, 6);
    expect(await advanceUntil(page, 2, (now) => now.afterburner === 'off')).toBe(true);
    // ...and below the detent PageDown, Equal and Ctrl move the lever freely.
    await advance(page, 0.1);
    await holdKey(page, 'PageDown', 0.4);
    expect(await lever()).toBeCloseTo(DETENT - 0.2, 2);
    await holdKey(page, 'Equal', 0.2);
    expect(await lever()).toBeCloseTo(DETENT - 0.1, 2);
    await holdKey(page, 'Control', 2);
    expect(await lever()).toBe(0);
    await expect(page.getByTestId('hud-throttle-value')).toHaveText('0%');
    // The right-hand Shift and Ctrl keys do the same.
    await advance(page, 0.1);
    await holdKey(page, 'ShiftRight', 0.4);
    expect(await lever()).toBeCloseTo(0.2, 2);
    await holdKey(page, 'ControlRight', 1);
    expect(await lever()).toBe(0);

    // F / V: the Super Hornet's three flap positions, AUTO, HALF and FULL, and back.
    for (const [key, index, label] of [
      ['KeyF', 1, 'HALF'],
      ['KeyF', 2, 'FULL'],
      ['KeyV', 1, 'HALF'],
      ['KeyV', 0, 'AUTO'],
    ] as const) {
      await page.keyboard.press(key);
      expect((await controls(page)).flapIndex).toBe(index);
      expect(await advanceUntil(page, 15, (now) => Math.abs(now.flapPos - [0, 30 / 45, 1][index]) < 0.01)).toBe(true);
      await expect(page.getByTestId('hud-flaps')).toHaveText(new RegExp(`${label}$`));
    }

    // B: a tap releases the parking brake, held it brakes, a double tap sets the parking brake.
    await page.keyboard.press('KeyB');
    await advance(page, 0.5);
    t = await telemetry(page);
    expect(t.parkingBrake).toBe(false);
    await expect(page.getByTestId('hud-brakes')).toContainText('OFF');
    await page.keyboard.down('KeyB');
    await advance(page, 0.6);
    expect((await controls(page)).brake).toBe(1);
    expect((await telemetry(page)).brake).toBeGreaterThan(0.9);
    await expect(page.getByTestId('hud-brakes')).toContainText('ON');
    await page.keyboard.up('KeyB');
    await advance(page, 1);
    expect((await telemetry(page)).brake).toBe(0);
    // Two taps inside the 350 ms window (dispatched together; see flight.spec.ts).
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) {
        window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyB', key: 'b', bubbles: true }));
      }
    });
    await advance(page, 0.1);
    expect((await telemetry(page)).parkingBrake).toBe(true);
    await expect(page.getByTestId('hud-brakes')).toContainText('PARK');

    // In the air, Assisted handling: W / S pitch, A / D roll, Q / E rudder.
    await place(page, 'fa18e', -8000, 0, 90, 'air', 1500);
    const keyEffect = async (code: string, seconds: number) => {
      const before = await telemetry(page);
      await page.keyboard.down(code);
      await advance(page, seconds);
      const held = await controls(page);
      const after = await telemetry(page);
      await page.keyboard.up(code);
      return { before, held, after };
    };
    const settle = async () => {
      await advance(page, 6);
      expect(Math.abs((await telemetry(page)).rollDeg)).toBeLessThan(5);
    };
    let r = await keyEffect('KeyW', 1.5);
    expect(r.held.pitch).toBeLessThan(-0.5);
    expect(r.after.pitchDeg - r.before.pitchDeg).toBeLessThan(-2);
    await advance(page, 0.5);
    expect((await controls(page)).pitch).toBe(0);
    r = await keyEffect('KeyS', 2);
    expect(r.held.pitch).toBeGreaterThan(0.5);
    expect(r.after.pitchDeg - r.before.pitchDeg).toBeGreaterThan(2);
    await settle();
    r = await keyEffect('KeyA', 1.5);
    expect(r.held.roll).toBeLessThan(-0.5);
    expect(r.after.rollDeg - r.before.rollDeg).toBeLessThan(-8);
    await settle();
    r = await keyEffect('KeyD', 1.5);
    expect(r.held.roll).toBeGreaterThan(0.5);
    expect(r.after.rollDeg - r.before.rollDeg).toBeGreaterThan(8);
    await settle();
    r = await keyEffect('KeyQ', 2);
    expect(r.held.yaw).toBeLessThan(-0.5);
    expect(turned(r.before.headingDeg, r.after.headingDeg)).toBeLessThan(-1);
    await settle();
    r = await keyEffect('KeyE', 2);
    expect(r.held.yaw).toBeGreaterThan(0.5);
    expect(turned(r.before.headingDeg, r.after.headingDeg)).toBeGreaterThan(1);
    await settle();

    // G: gear down through TRANSIT, and up again.
    expect((await telemetry(page)).gearLeverDown).toBe(false);
    await page.keyboard.press('KeyG');
    await advance(page, 0.5);
    await expect(page.getByTestId('hud-gear')).toContainText('TRANSIT');
    expect(await advanceUntil(page, 20, (now) => now.gearPos === 1)).toBe(true);
    await expect(page.getByTestId('hud-gear')).toContainText('DOWN');
    await page.keyboard.press('KeyG');
    expect(await advanceUntil(page, 20, (now) => now.gearPos === 0)).toBe(true);
    await expect(page.getByTestId('hud-gear')).toContainText('UP');

    // X: the speedbrake out and in.
    await page.keyboard.press('KeyX');
    expect((await controls(page)).spoiler).toBe(1);
    expect(await advanceUntil(page, 5, (now) => now.spoilerPos > 0.9)).toBe(true);
    await expect(page.getByTestId('hud-spoilers')).toContainText(/SPD BRK\s*EXT/);
    await page.keyboard.press('KeyX');
    expect((await controls(page)).spoiler).toBe(0);
    expect(await advanceUntil(page, 5, (now) => now.spoilerPos < 0.02)).toBe(true);
    await expect(page.getByTestId('hud-spoilers')).toContainText('RET');

    // [ / ]: in Realistic handling the trim switch biases the fly-by-wire g command.
    await setHandling(page, 'realistic', false);
    await place(page, 'fa18e', -8000, 0, 90, 'air', 1500);
    await advance(page, 2);
    const handsOff = (await telemetry(page)).gLoad;
    expect(Math.abs(handsOff - 1)).toBeLessThan(0.15);
    await holdKey(page, 'BracketRight', 1);
    await advance(page, 1);
    const trimmedUp = (await telemetry(page)).gLoad;
    expect(trimmedUp).toBeGreaterThan(handsOff + 0.25);
    await holdKey(page, 'BracketLeft', 2);
    await advance(page, 1);
    const trimmedDown = (await telemetry(page)).gLoad;
    expect(trimmedDown).toBeLessThan(handsOff - 0.25);
    info.annotations.push({ type: 'trim (Realistic)', description: `hands off ${handsOff.toFixed(2)} g, nose-up trim ${trimmedUp.toFixed(2)} g, nose-down trim ${trimmedDown.toFixed(2)} g` });
    await setHandling(page, 'assisted', false);
    await place(page, 'fa18e', -8000, 0, 90, 'air', 1500);

    // C: the Super Hornet's own cockpit at the pilot's eye; C again: the chase camera.
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('cockpit');
    await expect.poll(() => page.evaluate(() => window.__openSkies?.cockpit.aircraft ?? null)).toBe('fa18e');
    await waitFrames(page, 2);
    let view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.cameraToEyeM ?? 99).toBeLessThan(0.05);
    expect(view?.aircraftShown).toBe(false);
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('external');
    await waitFrames(page, 2);
    view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.aircraftShown).toBe(true);
    expect(view?.cameraToAircraftM ?? 0).toBeGreaterThan(15);

    // M: the world map, open and closed.
    await page.keyboard.press('KeyM');
    await expect(page.getByTestId('world-map')).toBeVisible();
    expect((await flightState(page)).mapOpen).toBe(true);
    await page.keyboard.press('KeyM');
    await expect(page.getByTestId('world-map')).toBeHidden();

    // T: teleport to coordinates; the jet arrives 3 km out, 600 m up, at its own cruise-safe speed.
    await page.keyboard.press('KeyT');
    const dialog = page.getByTestId('teleport-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('search-input')).toBeFocused();
    await dialog.getByTestId('search-input').fill('10.05, -29.95');
    await expect(dialog.getByTestId('search-option').first()).toHaveAttribute('data-kind', 'coordinates');
    await dialog.getByTestId('search-input').press('ArrowDown');
    await dialog.getByTestId('search-input').press('Enter');
    await expect(dialog).toBeHidden();
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
    await advance(page, 0.1);
    t = await telemetry(page);
    expect((await flightState(page)).aircraft).toBe('fa18e');
    expect(t.onGround).toBe(false);
    expect(t.aglM ?? 0).toBeGreaterThan(560);
    expect(t.aglM ?? 0).toBeLessThan(700);
    const arrivalKt = t.iasMs / KNOT;
    info.annotations.push({ type: 'teleport arrival', description: `${arrivalKt.toFixed(0)} KIAS, Mach ${t.mach.toFixed(2)}, ${(t.aglM ?? 0).toFixed(0)} m above the ground` });
    // design.md 11: min(350 KCAS, 0.8 Vmax, Mach 0.85), at least 1.4 x the minimum speed.
    expect(arrivalKt).toBeGreaterThan(250);
    expect(arrivalKt).toBeLessThan(360);
    await advance(page, 5);
    t = await telemetry(page);
    expect(t.stalled).toBe(false);
    expect(t.iasMs / KNOT).toBeGreaterThan(230);

    // P: pause (the simulation does not move) and resume.
    await page.keyboard.press('KeyP');
    expect((await flightState(page)).paused).toBe(true);
    await expect(page.getByTestId('hud-paused')).toBeVisible();
    expect(await advance(page, 1)).toBe(0);
    await page.keyboard.press('KeyP');
    expect((await flightState(page)).paused).toBe(false);
    await expect(page.getByTestId('hud-paused')).toBeHidden();

    // R: after a dive, back in the air 600 m above the ground at the same place, at flying speed.
    await holdKey(page, 'KeyW', 4);
    const beforeReset = await telemetry(page);
    expect(beforeReset.aglM ?? 0).toBeLessThan(590);
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 30_000 });
    t = await telemetry(page);
    expect(t.aglM ?? 0).toBeGreaterThan(595);
    expect(t.aglM ?? 0).toBeLessThan(605);
    expect(Math.abs(turned(beforeReset.headingDeg, t.headingDeg))).toBeLessThan(1);
    expect(t.iasMs / KNOT).toBeGreaterThan(250);
    expect((await flightState(page)).aircraft).toBe('fa18e');

    // F3 and `: the debug readout, on and off.
    await page.keyboard.press('F3');
    await expect(page.getByTestId('debug-readout')).toBeVisible();
    await page.keyboard.press('Backquote');
    await expect(page.getByTestId('debug-readout')).toHaveCount(0);

    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });

  test('F-16C with a game controller: brakes, the right stick through the MIL gate, sticks, triggers, every button', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same input code on every screen; run once.');
    test.setTimeout(420_000);
    await installFakePads(page);
    const watch = await boot(page);
    const pad = {
      connect: () => page.evaluate((id) => (window as WithPads).__jetPads?.connect(0, id), XBOX),
      axis: (axis: number, value: number) => page.evaluate(([a, v]) => (window as WithPads).__jetPads?.axis(0, a, v), [axis, value] as const),
      button: (button: number, value: number) =>
        page.evaluate(([b, v]) => (window as WithPads).__jetPads?.button(0, b, v), [button, value] as const),
    };
    /** The engine reads the pads once per rendered frame: two frames, then one physics step. */
    const poll = async () => {
      await waitFrames(page, 2);
      await advance(page, 1 / 60);
    };
    const press = async (button: number) => {
      await pad.button(button, 1);
      await waitFrames(page, 2);
      await pad.button(button, 0);
      await waitFrames(page, 2);
    };
    /** Right stick held at `value` (up is negative) for `seconds` of simulated time, then centred. */
    const throttleStick = async (value: number, seconds: number) => {
      await pad.axis(AXIS.rightY, value);
      await waitFrames(page, 2);
      await advance(page, seconds);
      await pad.axis(AXIS.rightY, 0);
      await poll();
    };

    await place(page, 'f16c', FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
    await pad.connect();
    await poll();
    expect((await page.evaluate(() => window.__openSkies?.gamepad.pads.length)) ?? 0).toBe(1);

    // B on the runway: a press releases the parking brake; held, it brakes.
    expect((await controls(page)).parkingBrake).toBe(true);
    await press(PAD.b);
    expect((await controls(page)).parkingBrake).toBe(false);
    await pad.button(PAD.b, 1);
    await poll();
    expect((await controls(page)).brake).toBe(1);
    await pad.button(PAD.b, 0);
    await poll();
    expect((await controls(page)).brake).toBe(0);

    // In the air. Right stick up from idle: the lever stops at the MIL detent...
    await place(page, 'f16c', -8000, 0, 90, 'air', 3000);
    await page.evaluate(() => window.__openSkies?.setControls({ throttle: 0 }));
    await throttleStick(-1, 3);
    expect((await controls(page)).throttle).toBeCloseTo(DETENT, 6);
    expect((await telemetry(page)).afterburner).toBe('off');
    // ...pushed up again, it goes through into the afterburner, which lights...
    await throttleStick(-1, 1);
    expect((await controls(page)).throttle).toBe(1);
    expect(await advanceUntil(page, 3, (now) => now.afterburner === 'lit')).toBe(true);
    await expect(page.getByTestId('hud-ab')).toHaveAttribute('data-state', 'lit');
    // ...down from the afterburner it stops at MIL, and the next push goes on to idle.
    await throttleStick(1, 2);
    expect((await controls(page)).throttle).toBeCloseTo(DETENT, 6);
    expect(await advanceUntil(page, 2, (now) => now.afterburner === 'off')).toBe(true);
    await throttleStick(1, 2);
    expect((await controls(page)).throttle).toBe(0);
    await page.evaluate((detent) => window.__openSkies?.setControls({ throttle: detent }), DETENT);

    // Left stick back: nose up; left stick right: roll right.
    let before = await telemetry(page);
    await pad.axis(AXIS.leftY, 0.8);
    await poll();
    expect((await controls(page)).pitch).toBeGreaterThan(0.5);
    await advance(page, 1.5);
    expect((await telemetry(page)).pitchDeg - before.pitchDeg).toBeGreaterThan(3);
    await pad.axis(AXIS.leftY, 0);
    await poll();
    before = await telemetry(page);
    await pad.axis(AXIS.leftX, 1);
    await poll();
    expect((await controls(page)).roll).toBeCloseTo(1, 5);
    await advance(page, 1);
    expect((await telemetry(page)).rollDeg - before.rollDeg).toBeGreaterThan(8);
    await pad.axis(AXIS.leftX, 0);
    await poll();
    await advance(page, 6);

    // Triggers: rudder right, then left; the nose follows.
    for (const [trigger, sign] of [
      [PAD.rt, 1],
      [PAD.lt, -1],
    ] as const) {
      before = await telemetry(page);
      await pad.button(trigger, 1);
      await poll();
      expect((await controls(page)).yaw * sign).toBeGreaterThan(0.9);
      await advance(page, 2);
      expect(turned(before.headingDeg, (await telemetry(page)).headingDeg) * sign).toBeGreaterThan(1);
      await pad.button(trigger, 0);
      await poll();
      expect((await controls(page)).yaw).toBe(0);
      await advance(page, 6);
    }

    // A: gear down and up. D-pad: the F-16's ALT FLAPS and back to AUTO.
    await press(PAD.a);
    expect((await controls(page)).gearDown).toBe(true);
    await press(PAD.a);
    expect((await controls(page)).gearDown).toBe(false);
    await press(PAD.down);
    expect((await controls(page)).flapIndex).toBe(1);
    await advance(page, 0.5);
    await expect(page.getByTestId('hud-flaps')).toContainText('ALT FLAPS');
    await press(PAD.up);
    expect((await controls(page)).flapIndex).toBe(0);

    // X: the speedbrake.
    await press(PAD.x);
    expect((await controls(page)).spoiler).toBe(1);
    await advance(page, 2);
    await expect(page.getByTestId('hud-spoilers')).toContainText(/SPD BRK\s*EXT/);
    await press(PAD.x);
    expect((await controls(page)).spoiler).toBe(0);

    // Y: the F-16's cockpit and back.
    await press(PAD.y);
    expect((await flightState(page)).view).toBe('cockpit');
    await expect.poll(() => page.evaluate(() => window.__openSkies?.cockpit.aircraft ?? null)).toBe('f16c');
    await press(PAD.y);
    expect((await flightState(page)).view).toBe('external');

    // Back: the world map. Start: pause and resume.
    await press(PAD.back);
    expect((await flightState(page)).mapOpen).toBe(true);
    await press(PAD.back);
    expect((await flightState(page)).mapOpen).toBe(false);
    await press(PAD.start);
    expect((await flightState(page)).paused).toBe(true);
    await press(PAD.start);
    expect((await flightState(page)).paused).toBe(false);

    // LB / RB: pitch trim, Realistic handling (it biases the g command).
    await setHandling(page, 'realistic', false);
    await place(page, 'f16c', -8000, 0, 90, 'air', 3000);
    await advance(page, 2);
    const handsOff = (await telemetry(page)).gLoad;
    await pad.button(PAD.rb, 1);
    await poll();
    await advance(page, 1);
    await pad.button(PAD.rb, 0);
    await poll();
    await advance(page, 1);
    const trimmedUp = (await telemetry(page)).gLoad;
    expect(trimmedUp).toBeGreaterThan(handsOff + 0.25);
    await pad.button(PAD.lb, 1);
    await poll();
    await advance(page, 2);
    await pad.button(PAD.lb, 0);
    await poll();
    await advance(page, 1);
    const trimmedDown = (await telemetry(page)).gLoad;
    expect(trimmedDown).toBeLessThan(handsOff - 0.25);
    info.annotations.push({ type: 'trim (Realistic, LB / RB)', description: `hands off ${handsOff.toFixed(2)} g, RB ${trimmedUp.toFixed(2)} g, LB ${trimmedDown.toFixed(2)} g` });
    await setHandling(page, 'assisted', false);

    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });

  test('Su-27 on the touch controls: PARK, throttle, flaps, brakes and the drag chute, stick, rudder, gear, speedbrake, view, map', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    test.setTimeout(420_000);
    const watch = await boot(page);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const fingers = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { id: number; x: number; y: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ ...p, radiusX: 4, radiusY: 4, force: 1 })) });
    const centre = async (locator: Locator) => {
      const box = await locator.boundingBox();
      if (box === null) throw new Error('element has no box');
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
    };
    const tap = async (locator: Locator) => {
      const { x, y } = await centre(locator);
      await fingers('touchStart', [{ id: 7, x, y }]);
      await fingers('touchEnd', []);
    };

    await place(page, 'su27', FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
    await waitFrames(page, 2);

    // PARK: set on the runway; a tap releases it.
    await expect(page.getByTestId('touch-parking-brake')).toHaveAttribute('aria-pressed', 'true');
    await tap(page.getByTestId('touch-parking-brake'));
    expect((await controls(page)).parkingBrake).toBe(false);

    // Flaps: the Su-27's flaps are automatic, so the buttons say AUTO and do nothing.
    await expect(page.getByTestId('touch-flaps-down')).toHaveAttribute('aria-label', 'Flaps down one notch (now AUTO)');
    await expect(page.getByTestId('touch-flaps-down')).toHaveAttribute('aria-disabled', 'true');
    await tap(page.getByTestId('touch-flaps-down'));
    expect((await controls(page)).flapIndex).toBe(0);

    // Throttle: one stroke up from idle stops at MIL; the jet rolls.
    const slider = page.getByTestId('touch-throttle');
    const track = (await centre(slider)).box;
    const x = track.x + track.width / 2;
    await fingers('touchStart', [{ id: 1, x, y: track.y + track.height - 2 }]);
    for (let i = 1; i <= 8; i += 1) await fingers('touchMove', [{ id: 1, x, y: track.y + track.height - 2 - (2 * track.height * i) / 8 }]);
    await waitFrames(page, 2);
    await fingers('touchEnd', []);
    expect((await controls(page)).throttle).toBeCloseTo(DETENT, 6);
    await expect(slider).toHaveAttribute('aria-valuetext', 'military power');
    // The handle reads on the HUD's scale: MIL at the detent.
    await expect(slider.locator(':scope > div[aria-hidden="true"]').last()).toHaveText('MIL');
    // (The HUD reads the telemetry, which the next physics step brings up to date.)
    await advance(page, 0.05);
    await expect(page.getByTestId('hud-throttle-value')).toHaveText('MIL');
    expect(await advanceUntil(page, 40, (now) => now.iasMs > 100 * KNOT)).toBe(true);
    // Lever to idle with a second stroke from the handle at MIL.
    const handle = await slider.locator(':scope > div[aria-hidden="true"]').last().boundingBox();
    expect(handle).not.toBeNull();
    if (handle === null) return;
    const handleY = handle.y + handle.height / 2;
    await fingers('touchStart', [{ id: 1, x, y: handleY }]);
    for (let i = 1; i <= 8; i += 1) await fingers('touchMove', [{ id: 1, x, y: handleY + (track.height * i) / 8 }]);
    await waitFrames(page, 2);
    await fingers('touchEnd', []);
    expect((await controls(page)).throttle).toBe(0);

    // BRAKE held on the runway at speed: full brakes, and the Su-27's drag chute streams; it is let go below 30 kt.
    const brakes = await centre(page.getByTestId('touch-brakes'));
    await fingers('touchStart', [{ id: 2, x: brakes.x, y: brakes.y }]);
    await advance(page, 0.5);
    expect((await controls(page)).brake).toBe(1);
    let t = await telemetry(page);
    expect(t.dragChute).toBe('deployed');
    await expect(page.getByTestId('hud-chute')).toHaveText('CHUTE');
    expect(await advanceUntil(page, 60, (now) => now.groundSpeedMs < 0.5)).toBe(true);
    t = await telemetry(page);
    expect(t.dragChute).toBe('jettisoned');
    await expect(page.getByTestId('hud-chute')).toHaveCount(0);
    await fingers('touchEnd', []);
    await advance(page, 0.1);
    expect((await controls(page)).brake).toBe(0);
    expect((await flightState(page)).crashCount).toBe(0);

    // In the air: the stick pulled back raises the nose, pushed right rolls right.
    await place(page, 'su27', -8000, 0, 90, 'air', 1500);
    const stick = await centre(page.getByTestId('touch-stick'));
    let before = await telemetry(page);
    const touchStick = () => page.evaluate(() => window.__openSkies?.touch ?? null);
    await fingers('touchStart', [{ id: 3, x: stick.x, y: stick.y }]);
    for (let i = 1; i <= 5; i += 1) await fingers('touchMove', [{ id: 3, x: stick.x, y: stick.y + 9 * i }]);
    // Pointer moves are delivered with the next animation frame.
    await waitFrames(page, 2);
    expect((await touchStick())?.pitch ?? 0).toBeGreaterThan(0.6);
    await advance(page, 1.5);
    expect((await controls(page)).pitch).toBeGreaterThan(0.6);
    expect((await telemetry(page)).pitchDeg - before.pitchDeg).toBeGreaterThan(2);
    for (let i = 1; i <= 5; i += 1) await fingers('touchMove', [{ id: 3, x: stick.x + 9 * i, y: stick.y + 45 - 9 * i }]);
    await waitFrames(page, 2);
    expect((await touchStick())?.roll ?? 0).toBeGreaterThan(0.6);
    before = await telemetry(page);
    await advance(page, 1);
    expect((await controls(page)).roll).toBeGreaterThan(0.6);
    expect((await telemetry(page)).rollDeg - before.rollDeg).toBeGreaterThan(8);
    await fingers('touchEnd', []);
    await advance(page, 0.05);
    expect((await controls(page)).pitch).toBe(0);
    await advance(page, 6);

    // Rudder buttons: held, the rudder ramps in and the nose swings; let go, it centres.
    for (const [id, sign] of [
      ['touch-rudder-right', 1],
      ['touch-rudder-left', -1],
    ] as const) {
      const button = await centre(page.getByTestId(id));
      before = await telemetry(page);
      await fingers('touchStart', [{ id: 4, x: button.x, y: button.y }]);
      await advance(page, 2);
      expect((await controls(page)).yaw * sign).toBeGreaterThan(0.6);
      expect(turned(before.headingDeg, (await telemetry(page)).headingDeg) * sign).toBeGreaterThan(1);
      await fingers('touchEnd', []);
      await advance(page, 0.6);
      expect((await controls(page)).yaw).toBe(0);
      await advance(page, 6);
    }

    // GEAR: down and up.
    await expect(page.getByTestId('touch-gear')).toContainText('UP');
    await tap(page.getByTestId('touch-gear'));
    expect((await controls(page)).gearDown).toBe(true);
    await expect(page.getByTestId('touch-gear')).toContainText('DOWN');
    await tap(page.getByTestId('touch-gear'));
    expect((await controls(page)).gearDown).toBe(false);

    // SPD BRK: out and in, and the button says so.
    const speedbrake = page.getByTestId('touch-spoilers');
    await expect(speedbrake).toContainText('SPD BRK');
    await tap(speedbrake);
    expect((await controls(page)).spoiler).toBe(1);
    await expect(speedbrake).toHaveAttribute('aria-label', 'Speedbrake (now out)');
    await advance(page, 2);
    await expect(page.getByTestId('hud-spoilers')).toContainText(/SPD BRK\s*EXT/);
    await tap(speedbrake);
    expect((await controls(page)).spoiler).toBe(0);
    await expect(speedbrake).toHaveAttribute('aria-label', 'Speedbrake (now in)');

    // VIEW: the Su-27's cockpit and back.
    await tap(page.getByTestId('touch-view'));
    await expect.poll(async () => (await flightState(page)).view).toBe('cockpit');
    await expect.poll(() => page.evaluate(() => window.__openSkies?.cockpit.aircraft ?? null)).toBe('su27');
    await tap(page.getByTestId('touch-view'));
    await expect.poll(async () => (await flightState(page)).view).toBe('external');

    // MAP: opens the world map; closing it brings the controls back.
    await tap(page.getByTestId('touch-map'));
    await expect(page.getByTestId('world-map')).toBeVisible();
    await page.getByTestId('world-map-close').tap();
    await expect(page.getByTestId('touch-controls')).toBeVisible();

    await cdp.detach();
    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });

  test('F-35A: every toolbar button and Escape, in flight', async ({ page }, info) => {
    test.setTimeout(300_000);
    const mobile = info.project.name === 'mobile';
    const press = (locator: Locator) => (mobile ? locator.tap() : locator.click());
    /** On phones the tools that do not fit sit under "More". */
    const toolbar = async (testId: string) => {
      if ((await page.getByTestId(testId).count()) === 0) {
        await press(page.getByTestId('toolbar-more'));
      }
      await press(page.getByTestId(testId));
    };
    /** Flies a simulated second and checks the F-35A is still flying east, uncrashed. */
    const stillFlying = async () => {
      const before = await telemetry(page);
      await advance(page, 1);
      const after = await telemetry(page);
      expect(after.lonDeg).toBeGreaterThan(before.lonDeg);
      expect((await flightState(page)).crashCount).toBe(0);
      expect((await flightState(page)).aircraft).toBe('f35a');
    };
    const watch = await boot(page);
    await place(page, 'f35a', -6000, -6000, 90, 'air', 600);
    await advance(page, 1);

    // View: the F-35A's own cockpit, and back to the chase camera.
    await toolbar('toolbar-view');
    await expect.poll(async () => (await flightState(page)).view).toBe('cockpit');
    await expect.poll(() => page.evaluate(() => window.__openSkies?.cockpit.aircraft ?? null)).toBe('f35a');
    await toolbar('toolbar-view');
    await expect.poll(async () => (await flightState(page)).view).toBe('external');
    await stillFlying();

    // World map, open and closed.
    await toolbar('toolbar-map');
    await expect(page.getByTestId('world-map')).toBeVisible();
    await press(page.getByTestId('world-map-close'));
    await expect(page.getByTestId('world-map')).toBeHidden();
    await stillFlying();

    // Teleport dialog, open and closed.
    const teleport = page.getByTestId('teleport-dialog');
    await toolbar('toolbar-teleport');
    await expect(teleport).toBeVisible();
    await press(teleport.getByTestId('dialog-close'));
    await expect(teleport).toBeHidden();
    await stillFlying();

    // Time & weather panel, open and closed.
    const environment = page.getByTestId('environment-panel');
    await toolbar('toolbar-time-weather');
    await expect(environment).toBeVisible();
    await press(environment.getByRole('button', { name: 'Close time and weather' }));
    await expect(environment).toBeHidden();
    await stillFlying();

    // Fly with friends: the room step, the flight held, and given back.
    const menu = page.getByTestId('main-menu');
    await toolbar('toolbar-rooms');
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('data-step', 'session');
    expect((await flightState(page)).paused).toBe(true);
    await press(page.getByTestId('menu-close'));
    await expect(menu).toBeHidden();
    await expect.poll(async () => (await flightState(page)).paused).toBe(false);
    await stillFlying();

    // Settings, open and closed.
    const settings = page.getByTestId('settings-dialog');
    await toolbar('toolbar-settings');
    await expect(settings).toBeVisible();
    await press(settings.getByTestId('dialog-close'));
    await expect(settings).toBeHidden();
    await stillFlying();

    // The pause menu from the toolbar, Resume; on a keyboard also Escape both ways.
    const pause = page.getByTestId('pause-menu');
    await toolbar('toolbar-menu');
    await expect(pause).toBeVisible();
    expect((await flightState(page)).paused).toBe(true);
    await press(page.getByTestId('pause-resume'));
    await expect(pause).toBeHidden();
    await expect.poll(async () => (await flightState(page)).paused).toBe(false);
    if (!mobile) {
      await page.keyboard.press('Escape');
      await expect(pause).toBeVisible();
      expect((await flightState(page)).paused).toBe(true);
      await page.keyboard.press('Escape');
      await expect(pause).toBeHidden();
      await expect.poll(async () => (await flightState(page)).paused).toBe(false);
    }
    await stillFlying();
    await expectClean(page, watch);
  });
});
