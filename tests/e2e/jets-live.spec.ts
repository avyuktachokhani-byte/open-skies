/**
 * @live: five minutes in an F-16C over real terrain, with zero console errors (JETS.md acceptance).
 * Run with `npm run test:e2e:live`.
 *
 * The F-16C is chosen in the pause menu, then placed on runway 03L of Nellis Air Force Base,
 * Nevada, with the parking brake set (the runway start that the e2e hook's spawn offers). The
 * simulation runs in real time (the clock is never taken over) in the open-data world. Real keys
 * do what a player does: Shift up to the MIL detent and again into the afterburner, B off the
 * parking brake, S to rotate, G gear up, C to the cockpit and back, the Settings dialog for
 * Realistic handling, S held for a full-aft-stick pull to the 9 g limit, Ctrl out of the
 * afterburner and on to idle, X speedbrake out and in. Between those a test pilot holds the climb,
 * the level-off, the turn and the descent through the stick (setControls), as in
 * jets-flight.spec.ts: up to 28 000 ft, level there in full afterburner past Mach 1.2, rolled to
 * 80 degrees of bank so the 9 g pull is a level turn, then idle and speedbrake down to 20 000 ft
 * and below Mach 0.9, and on, level at Mach 0.85 (the pilot holds the speed with the throttle
 * below MIL), until five minutes have passed since brake release. Then the console is checked.
 * The flight log is written to the test's output folder (flight-log.json).
 *
 * Runway: OurAirports runways.csv (public domain), KLSV 03L/21R: threshold 36.22670 N 115.04700 W,
 * far end 36.24760 N 115.02400 W, 10 120 ft, elevation 1 834 to 1 870 ft.
 */
import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { geodesicDirect, geodesicInverse } from '../../src/lib/geo/geodesic';
import { waitUntilReady, watchPage } from './helpers';

type OpenSkies = NonNullable<Window['__openSkies']>;
type Telemetry = OpenSkies['telemetry'];
type FlightState = OpenSkies['state'];

const FLIGHT_MS = 5 * 60_000;
/** Every third-party host the open world may use (brief: terrain, imagery, buildings). */
const OPEN_DATA_HOSTS = ['s3.amazonaws.com', 'tiles.maps.eox.at', 'tiles.openfreemap.org'];
const KNOT = 1852 / 3600;
const FOOT = 0.3048;
const DEG = Math.PI / 180;
/** MIL detent of the fighters' throttle levers (src/sim/aircraft/models). */
const DETENT = 0.77;
const RUNWAY_03L = { latDeg: 36.2266998, lonDeg: -115.0469971 };
const RUNWAY_21R = { latDeg: 36.2476006, lonDeg: -115.0240021 };
const LEVEL_M = 28_000 * FOOT;
/** Where, and how fast, the flight goes on after the supersonic run. */
const CRUISE_M = 20_000 * FOOT;
const CRUISE_MACH = 0.85;
/** Midday in Nevada (PDT), for the pictures. */
const MIDDAY = '2026-06-21T19:00:00Z';

interface Sample {
  atS: number;
  fps: number;
  altFt: number;
  aglFt: number | null;
  iasKt: number;
  mach: number;
  g: number;
  headingDeg: number;
  throttle: number;
  afterburner: string | undefined;
  view: string;
  handling: string;
  crashes: number;
  what: string;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi);
}

async function read(page: Page): Promise<{ t: Telemetry; s: FlightState; frames: number; throttle: number }> {
  return page.evaluate(() => {
    const api = window.__openSkies;
    if (api === undefined) {
      throw new Error('hook missing');
    }
    return { t: api.telemetry, s: api.state, frames: api.frameCount, throttle: api.controls.throttle };
  });
}

/** Where the aircraft is and what it is doing, for failure messages. */
function situation(t: Telemetry, s: FlightState): string {
  return `crashed: ${s.crashed ?? 'no'}; ${t.latDeg.toFixed(4)}, ${t.lonDeg.toFixed(4)}; ${(t.altMslM / FOOT).toFixed(0)} ft, AGL ${t.aglM === null ? '?' : (t.aglM / FOOT).toFixed(0)} ft, ${(t.iasMs / KNOT).toFixed(0)} KIAS, M ${t.mach.toFixed(2)}, VS ${t.verticalSpeedMs.toFixed(1)} m/s, pitch ${t.pitchDeg.toFixed(1)}, bank ${t.rollDeg.toFixed(1)}`;
}

/**
 * The test pilot (Assisted handling: the stick commands a pitch rate and the attitude is held on
 * release, the roll stick commands a bank angle). Flies to a vertical speed with the pitch and to
 * a heading with the bank (as in jets-flight.spec.ts).
 */
function pilot(t: Telemetry, verticalSpeedMs: number, headingDeg: number): { pitch: number; roll: number } {
  const v = Math.max(t.tasMs, 30);
  const pathDeg = Math.asin(clamp(t.verticalSpeedMs / v, -1, 1)) / DEG;
  const targetPathDeg = Math.asin(clamp(verticalSpeedMs / v, -1, 1)) / DEG;
  const pitch = clamp((0.6 * (targetPathDeg - pathDeg)) / 5, -1, 1);
  const headingError = ((headingDeg - t.headingDeg + 540) % 360) - 180;
  const roll = clamp((1.5 * headingError) / 60, -0.5, 0.5);
  return { pitch, roll };
}

async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/**
 * Holds a throttle key until the lever has stopped moving (at the detent or an end stop): how
 * much simulated time a second of holding gives depends on the software-rendered frame rate.
 */
async function strokeThrottle(page: Page, key: 'Shift' | 'Control'): Promise<number> {
  await page.keyboard.down(key);
  let lever = (await read(page)).throttle;
  for (let i = 0; i < 60; i += 1) {
    await page.waitForTimeout(1_000);
    const now = (await read(page)).throttle;
    if (Math.abs(now - lever) < 1e-9) break;
    lever = now;
  }
  await page.keyboard.up(key);
  // Frames with the key up end the stroke.
  await page.waitForTimeout(1_500);
  return (await read(page)).throttle;
}

async function setHandling(page: Page, mode: 'realistic' | 'assisted'): Promise<void> {
  const dialog = page.getByTestId('settings-dialog');
  if ((await page.getByTestId('toolbar-settings').count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await page.getByTestId('toolbar-settings').click();
  await expect(dialog).toBeVisible();
  await dialog.locator('#settings-tab-controls').click();
  await dialog.getByTestId('settings-handling').locator(`[data-value="${mode}"]`).click();
  await expect.poll(async () => (await read(page)).s.handlingMode).toBe(mode);
  await dialog.getByTestId('dialog-close').click();
  await expect(dialog).toHaveCount(0);
}

test.describe('@live an F-16C over real terrain', () => {
  test('five minutes from a runway: afterburner take-off, supersonic at altitude, views, the 9 g limit, back subsonic, no console errors', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Live runs use the desktop project.');
    test.setTimeout(FLIGHT_MS + 30 * 60_000);
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 180_000 });
    await page.evaluate((iso) => window.__openSkies?.setTime(iso), MIDDAY);

    const samples: Sample[] = [];
    let started = Date.now();
    let last = await read(page);
    let lastAt = Date.now();
    const sample = async (what: string) => {
      const now = await read(page);
      const at = Date.now();
      samples.push({
        atS: Math.round((at - started) / 1000),
        fps: Number(((now.frames - last.frames) / Math.max(0.001, (at - lastAt) / 1000)).toFixed(1)),
        altFt: Math.round(now.t.altMslM / FOOT),
        aglFt: now.t.aglM === null ? null : Math.round(now.t.aglM / FOOT),
        iasKt: Math.round(now.t.iasMs / KNOT),
        mach: Number(now.t.mach.toFixed(3)),
        g: Number(now.t.gLoad.toFixed(2)),
        headingDeg: Math.round(now.t.headingDeg),
        throttle: Number(now.throttle.toFixed(3)),
        afterburner: now.t.afterburner,
        view: now.s.view,
        handling: now.s.handlingMode,
        crashes: now.s.crashCount,
        what,
      });
      last = now;
      lastAt = at;
      return now;
    };
    const setStick = (pitch: number, roll: number) => page.evaluate(([p, r]) => window.__openSkies?.setControls({ pitch: p, roll: r }), [pitch, roll] as const);
    const setThrottle = (lever: number) => page.evaluate((l) => window.__openSkies?.setControls({ throttle: l }), lever);
    /**
     * Flies with the test pilot until `done`, at most `maxMs` of wall-clock time; the pilot
     * reads the telemetry about four times a second. Fails at once on a crash.
     */
    const fly = async (
      what: string,
      maxMs: number,
      target: (t: Telemetry) => { vs: number; heading: number; throttle?: number },
      done: (t: Telemetry) => boolean,
    ): Promise<Telemetry> => {
      const until = Date.now() + maxMs;
      let nextSample = Date.now();
      for (;;) {
        const now = await read(page);
        expect(now.s.crashCount, `${what}: ${situation(now.t, now.s)}`).toBe(0);
        if (done(now.t)) {
          await sample(what);
          return now.t;
        }
        expect(Date.now(), `${what} took too long: ${situation(now.t, now.s)}`).toBeLessThan(until);
        const aim = target(now.t);
        const stick = pilot(now.t, aim.vs, aim.heading);
        await setStick(stick.pitch, stick.roll);
        if (aim.throttle !== undefined) {
          await setThrottle(aim.throttle);
        }
        if (Date.now() >= nextSample) {
          await sample(`${what} (in progress)`);
          nextSample = Date.now() + 15_000;
        }
        await page.waitForTimeout(250);
      }
    };

    // The F-16C from the pause menu, like a player.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await page.getByTestId('pause-change-aircraft').click();
    await page.getByTestId('aircraft-option-f16c').click();
    await page.getByTestId('menu-step-session').click();
    await page.getByTestId('menu-fly').click();
    await expect(page.getByTestId('main-menu')).toBeHidden();
    await page.waitForFunction(() => window.__openSkies?.state.aircraft === 'f16c' && window.__openSkies.state.spawn === 'ready', undefined, {
      timeout: 180_000,
    });

    // On runway 03L at Nellis, 150 m past the threshold, parking brake set.
    const runway = geodesicInverse(RUNWAY_03L.latDeg, RUNWAY_03L.lonDeg, RUNWAY_21R.latDeg, RUNWAY_21R.lonDeg);
    const heading = runway.initialBearingDeg;
    const start = geodesicDirect(RUNWAY_03L.latDeg, RUNWAY_03L.lonDeg, heading, 150);
    const placed = await page.evaluate(
      (request) => window.__openSkies?.spawn(request),
      { latDeg: start.latDeg, lonDeg: start.lonDeg, headingDeg: heading, mode: 'ground' as const },
    );
    expect(placed?.released).toBe(true);
    expect(placed?.mode).toBe('ground');
    let t = (await read(page)).t;
    expect(t.onGround).toBe(true);
    expect(t.parkingBrake).toBe(true);
    // The real ground: the runway is at 1 834 to 1 870 ft (OurAirports).
    expect(t.altMslM / FOOT).toBeGreaterThan(1_650);
    expect(t.altMslM / FOOT).toBeLessThan(2_050);
    const sceneryLoaded = await page.evaluate(() => window.__openSkies?.waitForScenery(60_000));
    info.annotations.push({ type: 'scenery at Nellis', description: sceneryLoaded === true ? 'loaded' : 'still loading after 60 s' });
    started = Date.now();
    await sample('on runway 03L, parking brake set');
    await page.screenshot({ path: info.outputPath('00-runway.png') });

    // Shift: the lever stops at the MIL detent; the engine spools up, no afterburner.
    expect(await strokeThrottle(page, 'Shift')).toBeCloseTo(DETENT, 6);
    await expect(page.getByTestId('hud-throttle-value')).toHaveText('MIL');
    // B off the parking brake, Shift again: through the detent into full afterburner.
    await page.keyboard.press('KeyB');
    const brakesOff = Date.now();
    started = brakesOff;
    expect(await strokeThrottle(page, 'Shift')).toBe(1);
    await expect.poll(async () => (await read(page)).t.afterburner, { timeout: 30_000 }).toBe('lit');
    await expect(page.getByTestId('hud-ab')).toHaveAttribute('data-state', 'lit');
    await sample('brakes off, full afterburner');

    // Ground roll on the runway heading to 150 KIAS, then S until the wheels leave the runway.
    await setStick(0, 0);
    t = await fly('ground roll', 120_000, () => ({ vs: 0, heading }), (now) => now.iasMs >= 150 * KNOT);
    const rollM = geodesicInverse(start.latDeg, start.lonDeg, t.latDeg, t.lonDeg);
    info.annotations.push({ type: 'ground roll to 150 KIAS', description: `${rollM.distanceM.toFixed(0)} m` });
    const offCentre = rollM.distanceM * Math.sin((((rollM.initialBearingDeg - heading + 540) % 360) - 180) * DEG);
    expect(Math.abs(offCentre)).toBeLessThan(30);
    await page.keyboard.down('KeyS');
    for (let i = 0; i < 120; i += 1) {
      t = (await read(page)).t;
      if (t.pitchDeg >= 10 || (!t.onGround && (t.aglM ?? 0) > 3)) break;
      await page.waitForTimeout(150);
    }
    await page.keyboard.up('KeyS');
    t = await fly('lift-off', 60_000, () => ({ vs: 15, heading }), (now) => !now.onGround && (now.aglM ?? 0) > 30);
    await page.keyboard.press('KeyG');
    await expect.poll(async () => (await read(page)).t.gearLeverDown).toBe(false);
    await sample('airborne, gear up');
    await page.screenshot({ path: info.outputPath('01-airborne.png') });

    // Climb in full afterburner to 28 000 ft, keeping the speed up, and level off.
    t = await fly(
      'afterburner climb',
      8 * 60_000,
      (now) => ({ vs: clamp(0.1 * (LEVEL_M - now.altMslM), -30, clamp((now.iasMs / KNOT - 330) * 1.2, 5, 150)), heading }),
      (now) => now.altMslM > LEVEL_M - 120,
    );
    await page.screenshot({ path: info.outputPath('02-climb.png') });

    // Level at 28 000 ft in full afterburner, through Mach 1 to Mach 1.2.
    t = await fly('level supersonic acceleration', 6 * 60_000, (now) => ({ vs: clamp(0.1 * (LEVEL_M - now.altMslM), -25, 25), heading }), (now) => now.mach >= 1.2);
    await expect(page.getByTestId('hud-mach')).toHaveText(/^M 1\.[2-9]\d$/);
    expect((await read(page)).t.afterburner).toBe('lit');
    const supersonic = { mach: t.mach, altFt: t.altMslM / FOOT };
    await page.screenshot({ path: info.outputPath('03-supersonic-chase.png') });

    // C: the F-16's cockpit at Mach 1.2, and C back to the chase camera.
    await setStick(0, 0);
    await page.keyboard.press('KeyC');
    expect((await read(page)).s.view).toBe('cockpit');
    await expect.poll(() => page.evaluate(() => window.__openSkies?.cockpit.aircraft ?? null)).toBe('f16c');
    await page.waitForTimeout(3_000);
    await sample('cockpit view');
    await page.screenshot({ path: info.outputPath('04-supersonic-cockpit.png') });
    await page.keyboard.press('KeyC');
    expect((await read(page)).s.view).toBe('external');

    // Realistic handling, rolled to 80 degrees of bank (the stick commands a roll rate there), so
    // that the pull is a level turn and not a zoom climb.
    await setHandling(page, 'realistic');
    for (let i = 0; i < 80; i += 1) {
      t = (await read(page)).t;
      if (Math.abs(t.rollDeg) >= 75) break;
      await setStick(0, 0.12);
      await page.waitForTimeout(100);
    }
    await setStick(0, 0);
    t = (await read(page)).t;
    expect(Math.abs(t.rollDeg), situation(t, (await read(page)).s)).toBeGreaterThanOrEqual(75);
    // S held: full aft stick, the g limiter holds 9 g, OVER G on the HUD.
    const pullAt = { mach: t.mach, altFt: t.altMslM / FOOT, bankDeg: t.rollDeg, headingDeg: t.headingDeg };
    let maxG = 0;
    let limiter = false;
    let warned = false;
    await page.keyboard.down('KeyS');
    const pullUntil = Date.now() + 3_000;
    while (Date.now() < pullUntil) {
      const now = await read(page);
      expect(now.s.crashCount, situation(now.t, now.s)).toBe(0);
      maxG = Math.max(maxG, now.t.gLoad);
      limiter ||= now.t.limiterActive === true;
      warned ||= (await page.getByTestId('hud-warning-over-g').count()) === 1;
    }
    await page.screenshot({ path: info.outputPath('05-nine-g.png') });
    await page.keyboard.up('KeyS');
    const turnedDeg = Math.abs((((await read(page)).t.headingDeg - pullAt.headingDeg + 540) % 360) - 180);
    await sample('full aft stick in an 80 degree bank (Realistic)');
    info.annotations.push({
      type: 'g pull',
      description: `at Mach ${pullAt.mach.toFixed(2)}, ${pullAt.altFt.toFixed(0)} ft, bank ${pullAt.bankDeg.toFixed(0)}: peak sampled ${maxG.toFixed(2)} g, limiter ${limiter}, OVER G shown ${warned}, turned ${turnedDeg.toFixed(0)} deg`,
    });
    expect(maxG).toBeGreaterThan(8.5);
    expect(maxG).toBeLessThan(9.3);
    expect(limiter).toBe(true);
    expect(warned).toBe(true);
    expect(turnedDeg).toBeGreaterThan(10);
    // Wings back towards level (still Realistic), then Assisted handling again.
    for (let i = 0; i < 80; i += 1) {
      t = (await read(page)).t;
      if (Math.abs(t.rollDeg) <= 20) break;
      await setStick(0, -0.12 * Math.sign(t.rollDeg));
      await page.waitForTimeout(100);
    }
    await setStick(0, 0);
    expect((await read(page)).t.gLoad).toBeLessThan(3);
    await setHandling(page, 'assisted');

    // Back below Mach 0.9: Ctrl stops at MIL, Ctrl again to idle, X speedbrake out, descend.
    expect(await strokeThrottle(page, 'Control')).toBeCloseTo(DETENT, 6);
    expect(await strokeThrottle(page, 'Control')).toBe(0);
    await page.keyboard.press('KeyX');
    await expect(page.getByTestId('hud-spoilers')).toContainText('SPD BRK');
    t = await fly(
      'idle, speedbrake, descent',
      6 * 60_000,
      (now) => ({ vs: clamp(0.1 * (CRUISE_M - now.altMslM), -60, 0), heading }),
      (now) => now.mach < 0.9 && now.afterburner === 'off' && now.altMslM < CRUISE_M + 1_000 * FOOT,
    );
    await expect(page.getByTestId('hud-mach')).toHaveText(/^M 0\.\d\d$/);
    const subsonic = { mach: t.mach, altFt: t.altMslM / FOOT };
    expect(subsonic.altFt).toBeLessThan(pullAt.altFt);
    await page.screenshot({ path: info.outputPath('06-subsonic.png') });
    await page.keyboard.press('KeyX');
    await expect(page.getByTestId('hud-spoilers')).toContainText('RET');
    // Part throttle, below MIL, for the cruise.
    await hold(page, 'Shift', 1_300);
    const cruiseLever = (await read(page)).throttle;
    expect(cruiseLever).toBeGreaterThan(0.3);
    expect(cruiseLever).toBeLessThanOrEqual(DETENT);

    // On, level at 20 000 ft and Mach 0.85, until five minutes have passed since brake release:
    // the pilot holds the speed with the throttle, below MIL.
    let lever = cruiseLever;
    t = await fly(
      'flying on',
      Math.max(FLIGHT_MS - (Date.now() - brakesOff), 0) + 60_000,
      (now) => {
        lever = clamp(lever + 0.1 * (CRUISE_MACH - now.mach), 0.2, DETENT - 0.02);
        return { vs: clamp(0.1 * (CRUISE_M - now.altMslM), -20, 20), heading, throttle: lever };
      },
      () => Date.now() - brakesOff >= FLIGHT_MS,
    );
    await page.screenshot({ path: info.outputPath('07-end.png') });
    const elapsedS = (Date.now() - brakesOff) / 1000;
    const end = { altFt: t.altMslM / FOOT, iasKt: t.iasMs / KNOT, mach: t.mach, lever, afterburner: t.afterburner };
    await writeFile(
      info.outputPath('flight-log.json'),
      `${JSON.stringify({ elapsedS, supersonic, pullAt, maxG, turnedDeg, subsonic, cruiseLever, end, samples, hosts: [...watch.thirdPartyHosts.entries()], failedRequests: watch.problems.badResponses }, null, 1)}\n`,
    );
    // Still flying: level near 20 000 ft, near Mach 0.85, the afterburner out.
    expect(Math.abs(t.altMslM - CRUISE_M) / FOOT, situation(t, (await read(page)).s)).toBeLessThan(1_500);
    expect(t.mach).toBeGreaterThan(0.75);
    expect(t.mach).toBeLessThan(0.95);
    expect(t.afterburner).toBe('off');
    info.annotations.push({ type: 'flight', description: `${elapsedS.toFixed(0)} s from brake release; Mach ${supersonic.mach.toFixed(2)} at ${supersonic.altFt.toFixed(0)} ft; ends at ${(t.altMslM / FOOT).toFixed(0)} ft, M ${t.mach.toFixed(2)}` });

    expect(elapsedS).toBeGreaterThanOrEqual(FLIGHT_MS / 1000);
    expect((await read(page)).s.crashCount).toBe(0);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    expect(watch.problems.consoleErrors).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
    expect(watch.forbiddenRequests).toEqual([]);
    expect([...watch.thirdPartyHosts.keys()].filter((host) => !OPEN_DATA_HOSTS.includes(host))).toEqual([]);
  });
});
