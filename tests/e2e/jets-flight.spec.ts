/**
 * Fighter flight (JETS.md; design.md 11.4) in the fixture world (no network). Real key and touch
 * events, with advance() running the simulation deterministically (no dependence on the
 * software-rendered frame rate). Where a test has to fly a path (a climb, an approach) a small
 * pilot in the test moves the stick, the bank and the lever from the telemetry every quarter of
 * a second, through the same control inputs a player uses.
 *
 *   - F-16C and Typhoon afterburner take-offs with the keyboard: Shift stops at the MIL detent, a
 *     second press goes through into the afterburner (desktop);
 *   - an afterburner climb and a supersonic run past Mach 1.2 to Mach 1.5, screenshots (both);
 *   - the g limiter at full aft stick in Realistic handling, the over-g warning (both);
 *   - speedbrake and gear on the keyboard, an approach and a landing to a full stop on the
 *     runway with the drag chute (desktop);
 *   - the touch throttle into and out of the afterburner (mobile).
 *
 * Every test ends with zero console errors, zero page errors and no third-party requests.
 */
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, measureImage, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

type OpenSkies = NonNullable<Window['__openSkies']>;
type Telemetry = OpenSkies['telemetry'];
type FlightState = OpenSkies['state'];
type Controls = Parameters<OpenSkies['setControls']>[0];

const KNOT = 1852 / 3600;
const DEG = Math.PI / 180;
const METRES_PER_DEG_LON = 111_320 * Math.cos(FIXTURE.originLatDeg * DEG);
const METRES_PER_DEG_LAT = 110_575;
/** MIL detent of the five fighters' throttle levers (src/sim/aircraft/models). */
const DETENT = 0.77;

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

function telemetry(page: Page): Promise<Telemetry> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.telemetry;
  });
}

function flightState(page: Page): Promise<FlightState> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.state;
  });
}

function advance(page: Page, seconds: number): Promise<number | undefined> {
  return page.evaluate((s) => window.__openSkies?.advance(s), seconds);
}

/** Holds `controls`, runs the simulation for `seconds`, and returns what the aircraft did. */
function step(page: Page, controls: Controls, seconds: number): Promise<{ t: Telemetry; s: FlightState }> {
  return page.evaluate(
    async ([c, sec]) => {
      const api = window.__openSkies;
      if (api === undefined) {
        throw new Error('hook missing');
      }
      api.setControls(c);
      await api.advance(sec);
      return { t: api.telemetry, s: api.state };
    },
    [controls, seconds] as const,
  );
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
  expect(result?.mode).toBe(mode);
  expect((await flightState(page)).aircraft).toBe(id);
}

function eastNorth(t: Telemetry): { east: number; north: number } {
  return {
    east: (t.lonDeg - FIXTURE.originLonDeg) * METRES_PER_DEG_LON,
    north: (t.latDeg - FIXTURE.originLatDeg) * METRES_PER_DEG_LAT,
  };
}

/** Where the aircraft is and what it is doing, for failure messages. */
function situation(t: Telemetry, s: FlightState): string {
  const { east, north } = eastNorth(t);
  return `crashed: ${s.crashed ?? 'no'}; ${east.toFixed(0)} m east, ${north.toFixed(0)} m north, AGL ${(t.aglM ?? Number.NaN).toFixed(1)} m, ${(t.iasMs / KNOT).toFixed(0)} KIAS, VS ${t.verticalSpeedMs.toFixed(1)} m/s, pitch ${t.pitchDeg.toFixed(1)}, bank ${t.rollDeg.toFixed(1)}, AoA ${t.alphaDeg.toFixed(1)}`;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi);
}

/**
 * The test pilot (Assisted handling: the stick commands a pitch rate and the attitude is held on
 * release, the roll stick commands a bank angle). Flies to a vertical speed with the pitch
 * attitude and to a heading with the bank.
 */
function pilot(t: Telemetry, verticalSpeedMs: number, headingDeg: number): { pitch: number; roll: number } {
  const v = Math.max(t.tasMs, 30);
  const pathDeg = Math.asin(clamp(t.verticalSpeedMs / v, -1, 1)) / DEG;
  const targetPathDeg = Math.asin(clamp(verticalSpeedMs / v, -1, 1)) / DEG;
  // Pitch-rate demand (5 deg/s at full stick) towards the attitude that gives the target path.
  const pitch = clamp((0.6 * (targetPathDeg - pathDeg)) / 5, -1, 1);
  const headingError = ((headingDeg - t.headingDeg + 540) % 360) - 180;
  const roll = clamp((1.5 * headingError) / 60, -0.5, 0.5);
  return { pitch, roll };
}

test.describe('fighter jets in the fixture world', () => {
  for (const id of ['f16c', 'typhoon'] as const) {
    test(`${id}: afterburner take-off with the keyboard, Shift stops at MIL and a second press lights the afterburner`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
      const watch = await boot(page);
      await place(page, id, FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
      let t = await telemetry(page);
      expect(t.onGround).toBe(true);
      expect(t.leverDetent).toBeCloseTo(DETENT, 6);

      expect(t.parkingBrake).toBe(true);

      // On the parking brake, Shift held for 3 s (1.5 s would do at 0.5 per second): the lever
      // stops at the detent and the engine spools up towards MIL, no afterburner.
      await page.keyboard.down('Shift');
      await advance(page, 3);
      await page.keyboard.up('Shift');
      t = await telemetry(page);
      expect(t.throttle).toBeCloseTo(DETENT, 6);
      await expect(page.getByTestId('hud-throttle-value')).toHaveText('MIL');
      expect(t.afterburner).toBe('off');
      expect(t.powerLevel ?? 0).toBeGreaterThan(20);
      expect(t.powerLevel ?? 0).toBeLessThanOrEqual(50.5);

      // A moment with the key up ends the stroke (the simulation only moves in advance()).
      await advance(page, 0.1);
      // Brakes off, Shift again: through the detent into the afterburner, which lights after its delay.
      await page.keyboard.press('KeyB');
      await page.keyboard.down('Shift');
      await advance(page, 0.6);
      await page.keyboard.up('Shift');
      t = await telemetry(page);
      expect(t.throttle).toBe(1);
      expect(t.parkingBrake).toBe(false);
      await expect(page.getByTestId('hud-throttle-value')).toHaveText('AB 100%');
      let lit = false;
      for (let i = 0; i < 20 && !lit; i += 1) {
        await advance(page, 0.25);
        lit = (await telemetry(page)).afterburner === 'lit';
      }
      expect(lit).toBe(true);
      await expect(page.getByTestId('hud-ab')).toHaveAttribute('data-state', 'lit');

      // Ground roll to the rotation speed, then hold S until the wheels leave the runway.
      const start = eastNorth(t).east;
      const rotateKt = id === 'f16c' ? 140 : 130;
      let rolled = 0;
      while ((await telemetry(page)).iasMs < rotateKt * KNOT && rolled < 40) {
        await advance(page, 0.25);
        rolled += 0.25;
      }
      expect(rolled).toBeLessThan(25);
      await page.keyboard.down('KeyS');
      let airborne = false;
      for (let i = 0; i < 40 && !airborne; i += 1) {
        await advance(page, 0.25);
        t = await telemetry(page);
        airborne = !t.onGround && (t.aglM ?? 0) > 2;
      }
      await page.keyboard.up('KeyS');
      expect(airborne).toBe(true);
      const liftOff = eastNorth(t);
      const groundRun = liftOff.east - start;
      info.annotations.push({ type: 'brake release to 2 m above the runway', description: `${groundRun.toFixed(0)} m, ${(t.iasMs / KNOT).toFixed(0)} KIAS` });
      // Published: F-16C about 1 750 ft with afterburner at combat weight; Typhoon about 700 m
      // (design.md 8); the fixture runway is 2 000 m.
      expect(groundRun).toBeGreaterThan(150);
      expect(groundRun).toBeLessThan(900);
      expect(liftOff.east).toBeLessThan(FIXTURE.runway.eastEndEastM);

      // Gear up and climb away, wings level on the runway heading.
      await page.keyboard.press('KeyG');
      let climbed = false;
      for (let i = 0; i < 40 && !climbed; i += 1) {
        const now = await step(page, { roll: pilot(t, 0, 90).roll }, 0.5);
        t = now.t;
        expect(now.s.crashCount, situation(t, now.s)).toBe(0);
        climbed = (t.aglM ?? 0) > 300;
      }
      expect(climbed).toBe(true);
      expect(t.verticalSpeedMs).toBeGreaterThan(10);
      expect(t.gearLeverDown).toBe(false);
      await expect(page.getByTestId('hud-gear')).not.toContainText('DOWN');
      await expect(page.getByTestId('hud-mach')).toBeVisible();
      await expect(page.getByTestId('hud-g')).toContainText('G');
      await expectClean(page, watch);
    });
  }

  test('f16c: climb to 30 000 ft, then a supersonic run in afterburner past Mach 1.2 to Mach 1.5', async ({ page, context }, info) => {
    const watch = await boot(page);
    await place(page, 'f16c', -8000, 0, 90, 'air', 3000);
    let { t } = await step(page, { throttle: DETENT, pitch: 0, roll: 0 }, 0.1);
    const targetM = 9150;
    // A MIL climb at about Mach 0.88 (more speed, steeper), levelling off at 30 000 ft.
    let climbS = 0;
    for (; climbS < 300 && Math.abs(t.altMslM - targetM) > 60; climbS += 0.25) {
      const climb = clamp(80 + 2000 * (t.mach - 0.88), 0, 300);
      const vs = Math.min(climb, clamp(0.1 * (targetM - t.altMslM), -40, 300));
      const now = await step(page, { ...pilot(t, vs, 90), throttle: DETENT }, 0.25);
      t = now.t;
      expect(now.s.crashCount, situation(t, now.s)).toBe(0);
    }
    expect(Math.abs(t.altMslM - targetM)).toBeLessThan(60);
    expect(t.mach).toBeLessThan(1);
    expect(t.afterburner).toBe('off');
    info.annotations.push({ type: 'MIL climb 3 000 m to 9 150 m', description: `${climbS} s, level at Mach ${t.mach.toFixed(2)}` });

    // Level at 30 000 ft in full afterburner: through Mach 1 to 1.2...
    let elapsed = 0;
    for (; elapsed < 300 && t.mach < 1.2; elapsed += 0.25) {
      t = (await step(page, { ...pilot(t, clamp(0.1 * (targetM - t.altMslM), -20, 20), 90), throttle: 1 }, 0.25)).t;
    }
    expect(t.mach).toBeGreaterThanOrEqual(1.2);
    await expect(page.getByTestId('hud-mach')).toContainText('M 1.2');
    const to12 = elapsed;
    // ...and on to 1.5.
    for (; elapsed < 600 && t.mach < 1.5; elapsed += 0.25) {
      t = (await step(page, { ...pilot(t, clamp(0.1 * (targetM - t.altMslM), -20, 20), 90), throttle: 1 }, 0.25)).t;
    }
    expect(t.mach).toBeGreaterThanOrEqual(1.5);
    info.annotations.push({ type: 'afterburner level acceleration at 30 000 ft', description: `to Mach 1.2 in ${to12} s, to Mach 1.5 in ${elapsed} s` });
    expect(Math.abs(t.altMslM - targetM)).toBeLessThan(150);
    expect(t.crashed).toBeNull();
    for (const value of Object.values(t)) {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    }
    await expect(page.getByTestId('hud-mach')).toContainText('M 1.5');
    await expect(page.getByTestId('hud-ab')).toHaveAttribute('data-state', 'lit');

    // Pictures at Mach 1.5: the chase view and the cockpit.
    await waitFrames(page, 3);
    const chase = await page.screenshot({ path: info.outputPath('f16c-mach1.5-chase.png') });
    expect((await measureImage(context, chase)).distinctColours).toBeGreaterThan(40);
    await page.evaluate(() => window.__openSkies?.setView('cockpit'));
    await waitFrames(page, 5);
    const cockpit = await page.screenshot({ path: info.outputPath('f16c-mach1.5-cockpit.png') });
    expect((await measureImage(context, cockpit)).distinctColours).toBeGreaterThan(40);
    await page.evaluate(() => window.__openSkies?.setView('external'));
    await expectClean(page, watch);
  });

  test('f16c: the g limiter at full aft stick in Realistic handling holds 9 g, with the over-g warning', async ({ page }, info) => {
    const watch = await boot(page);
    // Realistic handling, chosen in the settings like a player does.
    const press = (locator: Locator) => (info.project.name === 'mobile' ? locator.tap() : locator.click());
    const dialog = page.getByTestId('settings-dialog');
    if ((await page.getByTestId('toolbar-settings').count()) === 0) {
      await press(page.getByTestId('toolbar-more'));
    }
    await press(page.getByTestId('toolbar-settings'));
    await expect(dialog).toBeVisible();
    await press(dialog.locator('#settings-tab-controls'));
    await press(dialog.getByTestId('settings-handling').locator('[data-value="realistic"]'));
    await expect.poll(async () => (await flightState(page)).handlingMode).toBe('realistic');
    await press(dialog.getByTestId('dialog-close'));
    await expect(dialog).toHaveCount(0);

    // 15 000 ft, full afterburner to over 400 KIAS, then the stick fully back for 4 s.
    await place(page, 'f16c', -8000, 0, 90, 'air', 4600);
    let { t } = await step(page, { throttle: 1, pitch: 0, roll: 0 }, 10);
    expect(t.iasMs / KNOT).toBeGreaterThan(400);
    let maxG = 0;
    let limiter = false;
    let warned = false;
    for (let i = 0; i < 40; i += 1) {
      const now = await step(page, { pitch: 1 }, 0.1);
      t = now.t;
      expect(now.s.crashed, situation(t, now.s)).toBeNull();
      maxG = Math.max(maxG, t.gLoad);
      limiter ||= t.limiterActive === true;
      if (i === 15) {
        await expect(page.getByTestId('hud-g')).toContainText(/^(8\.[6-9]|9\.[0-2]) G$/);
        warned = (await page.getByTestId('hud-warning-over-g').count()) === 1;
      }
    }
    info.annotations.push({ type: 'g limiter', description: `peak ${maxG.toFixed(2)} g` });
    // Published 9 g (TP-1538); the design's tolerance is +-0.2 g.
    expect(maxG).toBeGreaterThan(8.8);
    expect(maxG).toBeLessThan(9.2);
    expect(limiter).toBe(true);
    expect(warned).toBe(true);
    await expect(page.getByTestId('hud-warning-over-g')).toHaveText(/OVER G/);

    // Stick released: back to 1 g, the warning goes.
    t = (await step(page, { pitch: 0 }, 3)).t;
    expect(t.gLoad).toBeLessThan(3);
    await expect(page.getByTestId('hud-warning-over-g')).toHaveCount(0);
    await expectClean(page, watch);
  });

  test('typhoon: speedbrake and gear on the keyboard, approach and landing to a full stop with the drag chute', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
    const watch = await boot(page);
    // From the east, over the 40 m building 800 m east of the origin, onto runway 27.
    await place(page, 'typhoon', 14_000, 0, 270, 'air', 300);
    let { t } = await step(page, { throttle: 0, pitch: 0, roll: 0 }, 0.1);

    // Speedbrake out (X) and gear down (G): the HUD says so, and the jet slows down faster.
    const before = (await step(page, pilot(t, 0, 270), 2)).t;
    const dragClean = (t.iasMs - before.iasMs) / 2;
    await page.keyboard.press('KeyX');
    await expect(page.getByTestId('hud-spoilers')).toContainText('SPD BRK');
    t = (await step(page, pilot(before, 0, 270), 2)).t;
    const dragBrake = (before.iasMs - t.iasMs) / 2;
    expect(t.spoilerLever).toBeGreaterThan(0.9);
    await expect(page.getByTestId('hud-spoilers')).toContainText('EXT');
    expect(dragBrake).toBeGreaterThan(dragClean + 1);
    await page.keyboard.press('KeyG');
    t = (await step(page, pilot(t, 0, 270), 1)).t;
    expect(t.gearLeverDown).toBe(true);
    await expect(page.getByTestId('hud-gear')).toContainText(/DOWN|TRANSIT/);

    // Approach: 3 degrees to an aim point 800 m past the eastern threshold (the path crosses the
    // building at about 60 m), 140 kt, flare from 12 m.
    const aimEast = FIXTURE.runway.eastEndEastM - 800;
    const approachKt = 140;
    let touchdown: { east: number; north: number } | null = null;
    for (let elapsed = 0; elapsed < 400 && touchdown === null; elapsed += 0.25) {
      const position = eastNorth(t);
      const glideM = Math.min(300, Math.max(0, (position.east - aimEast) * Math.tan(3 * DEG)));
      const agl = t.aglM ?? t.altMslM;
      const descentMs = t.tasMs * Math.tan(3 * DEG);
      const vs = agl < 12 ? -1.2 : clamp(-descentMs + 0.15 * (glideM - agl), -2 * descentMs, 3);
      const fast = t.iasMs / KNOT - approachKt;
      const throttle = clamp(0.45 - 0.04 * fast, 0, DETENT - 0.01);
      const now = await step(page, { ...pilot(t, vs, 270), throttle }, 0.25);
      t = now.t;
      expect(now.s.crashCount, situation(t, now.s)).toBe(0);
      if (t.onGround) touchdown = eastNorth(t);
    }
    expect(touchdown).not.toBeNull();
    if (touchdown === null) return;
    expect(touchdown.east).toBeLessThan(FIXTURE.runway.eastEndEastM);
    expect(touchdown.east).toBeGreaterThan(FIXTURE.runway.westEndEastM + 600);
    expect(Math.abs(touchdown.north)).toBeLessThan(FIXTURE.runway.widthM / 2);
    expect(t.iasMs / KNOT).toBeLessThan(165);

    // On the runway: idle, stick forward of neutral, brakes held (the chute streams on the first press).
    t = (await step(page, { throttle: 0, pitch: 0, roll: 0 }, 0.5)).t;
    await page.keyboard.down('KeyB');
    t = (await step(page, { throttle: 0 }, 1)).t;
    expect(t.dragChute).toBe('deployed');
    let stopped = false;
    for (let elapsed = 0; elapsed < 90 && !stopped; elapsed += 0.5) {
      const now = await step(page, { throttle: 0 }, 0.5);
      t = now.t;
      expect(now.s.crashCount, situation(t, now.s)).toBe(0);
      stopped = t.groundSpeedMs < 0.5;
    }
    await page.keyboard.up('KeyB');
    expect(stopped).toBe(true);
    const stop = eastNorth(t);
    info.annotations.push({ type: 'landing', description: `touchdown ${touchdown.east.toFixed(0)} m east, stopped ${stop.east.toFixed(0)} m east (roll ${(touchdown.east - stop.east).toFixed(0)} m)` });
    expect(stop.east).toBeGreaterThan(FIXTURE.runway.westEndEastM);
    expect(Math.abs(stop.north)).toBeLessThan(FIXTURE.runway.widthM / 2);
    // Below 30 kt the chute is let go.
    expect(t.dragChute).toBe('jettisoned');
    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });

  test('touch throttle: into the afterburner and out of it, one stroke at a time through the MIL gate', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    const watch = await boot(page);
    await place(page, 'f16c', -8000, 0, 90, 'air', 3000);
    await advance(page, 0.1);
    const slider = page.getByTestId('touch-throttle');
    await expect(slider).toBeVisible();
    // A fighter's spoiler button is its speedbrake.
    await expect(page.getByTestId('touch-spoilers')).toContainText('SPD BRK');
    const box = await slider.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const x = box.x + box.width / 2;
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y === undefined ? [] : [{ id: 1, x, y, radiusX: 4, radiusY: 4, force: 1 }],
      });
    /** One finger from the bottom (or top) of the track to well past the other end, then lifted. */
    const stroke = async (from: 'bottom' | 'top') => {
      const y0 = from === 'bottom' ? box.y + box.height - 2 : box.y + 2;
      const y1 = from === 'bottom' ? box.y - box.height : box.y + 2 * box.height;
      await touch('touchStart', y0);
      for (let i = 1; i <= 8; i += 1) await touch('touchMove', y0 + ((y1 - y0) * i) / 8);
      await waitFrames(page, 2);
      await touch('touchEnd');
    };
    const lever = async () => (await page.evaluate(() => window.__openSkies?.controls.throttle)) ?? Number.NaN;

    // Up from below the detent: it stops at MIL.
    await stroke('bottom');
    expect(await lever()).toBeCloseTo(DETENT, 6);
    await expect(slider).toHaveAttribute('aria-valuetext', 'military power');
    await advance(page, 4);
    expect((await telemetry(page)).afterburner).toBe('off');

    // A second stroke, taking the handle at MIL, goes through: full afterburner, lit after its delay.
    const handle = await slider.locator(':scope > div[aria-hidden="true"]').last().boundingBox();
    expect(handle).not.toBeNull();
    if (handle === null) return;
    const handleY = handle.y + handle.height / 2;
    /** One finger on the handle, moved a whole track length up (or down), then lifted. */
    const fromHandle = async (direction: -1 | 1) => {
      await touch('touchStart', handleY);
      for (let i = 1; i <= 8; i += 1) await touch('touchMove', handleY + (direction * box.height * i) / 8);
      await waitFrames(page, 2);
      await touch('touchEnd');
    };
    await fromHandle(-1);
    expect(await lever()).toBe(1);
    await expect(slider).toHaveAttribute('aria-valuetext', 'afterburner 100 percent');
    await advance(page, 2);
    expect((await telemetry(page)).afterburner).toBe('lit');
    await expect(page.getByTestId('hud-ab')).toHaveAttribute('data-state', 'lit');
    await expect(page.getByTestId('hud-throttle-value')).toHaveText('AB 100%');

    // Down from the afterburner: it stops at MIL and the afterburner goes out...
    await stroke('top');
    expect(await lever()).toBeCloseTo(DETENT, 6);
    await expect(slider).toHaveAttribute('aria-valuetext', 'military power');
    await advance(page, 0.5);
    expect((await telemetry(page)).afterburner).toBe('off');
    await expect(page.getByTestId('hud-ab')).toHaveCount(0);
    // ...and the next stroke, from MIL, goes on down to idle.
    await fromHandle(1);
    expect(await lever()).toBe(0);
    await expect(slider).toHaveAttribute('aria-valuetext', '0 percent military power');
    await cdp.detach();
    expect((await flightState(page)).crashCount).toBe(0);
    await expectClean(page, watch);
  });
});
