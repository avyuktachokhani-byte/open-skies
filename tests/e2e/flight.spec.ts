/**
 * Phase 1 flight: the aircraft in the fixture world (no network), flown with real key events
 * while `advance()` runs the simulation deterministically (no dependence on the software-GL
 * frame rate). Every test ends with zero console errors and zero page errors.
 *
 * Fixture layout (src/engine/world/fixture.ts): flat ground at 0 m, runway 09/27 from 1 500 m
 * west to 500 m east of the origin (10 N, 30 W), a 300 m hill to the north-east, a 40 m tall
 * building 800 m east and an arch 2 000 m west whose deck underside is at 60 m.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { FIXTURE, fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, measureImage, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const KNOT = 1852 / 3600;

type TouchType = 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';
const METRES_PER_DEG_LAT = 110_575;
const METRES_PER_DEG_LON = 111_320 * Math.cos((FIXTURE.originLatDeg * Math.PI) / 180);

/** Metres east / north of the fixture origin (good to a metre or two over the fixture's few km). */
function fixtureEastNorth(latDeg: number, lonDeg: number): { east: number; north: number } {
  return {
    east: (lonDeg - FIXTURE.originLonDeg) * METRES_PER_DEG_LON,
    north: (latDeg - FIXTURE.originLatDeg) * METRES_PER_DEG_LAT,
  };
}

async function boot(page: Page): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=fixture');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
  // The tests take the clock: from here on only advance() moves the aircraft.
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

function telemetry(page: Page) {
  return page.evaluate(() => {
    const os = window.__openSkies;
    if (os === undefined) {
      throw new Error('hook missing');
    }
    return os.telemetry;
  });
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

function advance(page: Page, seconds: number): Promise<number> {
  return page.evaluate((s) => window.__openSkies?.advance(s) ?? Promise.resolve(0), seconds);
}

async function spawn(
  page: Page,
  eastM: number,
  northM: number,
  headingDeg: number,
  mode: 'air' | 'ground',
  aglM?: number,
): Promise<void> {
  const point = fixturePointDeg(eastM, northM);
  const result = await page.evaluate(
    (request) => window.__openSkies?.spawn(request),
    { ...point, headingDeg, mode, aglM },
  );
  expect(result?.released).toBe(true);
  expect(result?.mode).toBe(mode);
}

/** Advances in steps until `done` holds for the telemetry and state, or `maxSeconds` have passed. */
async function advanceUntil(
  page: Page,
  maxSeconds: number,
  step: number,
  done: (t: Awaited<ReturnType<typeof telemetry>>, s: Awaited<ReturnType<typeof flightState>>) => boolean,
): Promise<boolean> {
  for (let elapsed = 0; elapsed < maxSeconds; elapsed += step) {
    await advance(page, step);
    if (done(await telemetry(page), await flightState(page))) {
      return true;
    }
  }
  return false;
}

/** Fraction of pixels that differ clearly between two same-sized PNG crops. */
async function pixelDifference(page: Page, a: Buffer, b: Buffer): Promise<number> {
  const scratch = await page.context().newPage();
  try {
    return await scratch.evaluate(
      async ([first, second]) => {
        const decode = async (base64: string) => {
          const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext('2d');
          if (context === null) {
            throw new Error('2D canvas is unavailable');
          }
          context.drawImage(bitmap, 0, 0);
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const x = await decode(first);
        const y = await decode(second);
        let different = 0;
        for (let i = 0; i < x.length; i += 4) {
          const delta = Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]);
          if (delta > 60) {
            different += 1;
          }
        }
        return different / (x.length / 4);
      },
      [a.toString('base64'), b.toString('base64')],
    );
  } finally {
    await scratch.close();
  }
}

/** A one-finger (mobile project) or left-mouse (desktop) drag on the canvas. */
async function drag(page: Page, project: string, x: number, y: number, dx: number, dy: number): Promise<void> {
  const steps = 8;
  if (project === 'mobile') {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: TouchType, points: { x: number; y: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
    await touch('touchStart', [{ x, y }]);
    for (let i = 1; i <= steps; i += 1) {
      await touch('touchMove', [{ x: x + (dx * i) / steps, y: y + (dy * i) / steps }]);
    }
    await touch('touchEnd', []);
    await cdp.detach();
    return;
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps });
  await page.mouse.up();
}

async function boxesOverlap(page: Page, testIdA: string, testIdB: string): Promise<boolean> {
  const a = await page.getByTestId(testIdA).boundingBox();
  const b = await page.getByTestId(testIdB).boundingBox();
  if (a === null || b === null) {
    return false;
  }
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe('flight in the fixture world', () => {
  test('boots onto the runway: aircraft drawn, HUD up and clear of the attribution, no errors', async ({
    page,
    context,
  }) => {
    const watch = await boot(page);
    const state = await flightState(page);
    expect(state).toMatchObject({
      view: 'external',
      paused: false,
      aircraft: 'c172s',
      crashCount: 0,
      crashed: null,
      onGround: true,
      spawn: 'ready',
      model: 'ready',
    });
    const t = await telemetry(page);
    expect(t.latDeg).toBeCloseTo(10, 4);
    expect(t.lonDeg).toBeCloseTo(-30, 4);
    expect(t.headingDeg).toBeCloseTo(90, 0);
    expect(t.aglM).not.toBeNull();
    expect(t.aglM ?? 99).toBeLessThan(0.5);
    expect(t.parkingBrake).toBe(true);

    // The model's bounding sphere projects inside the picture, at a sensible size.
    await waitFrames(page, 2);
    const view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.aircraftShown).toBe(true);
    const onScreen = view?.aircraftOnScreen;
    expect(onScreen?.insideViewport).toBe(true);
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const shorter = Math.min(viewport?.width ?? 0, viewport?.height ?? 0);
    expect(onScreen?.radiusPx ?? 0).toBeGreaterThan(shorter * 0.15);
    expect(onScreen?.radiusPx ?? 0).toBeLessThan(shorter * 0.9);

    // ...and it really is drawn there: the region changes when the model is hidden.
    const radius = onScreen?.radiusPx ?? 0;
    const clip = {
      x: Math.max(0, (onScreen?.x ?? 0) - radius * 0.8),
      y: Math.max(0, (onScreen?.y ?? 0) - radius * 0.5),
      width: Math.min(radius * 1.6, (viewport?.width ?? 0) - Math.max(0, (onScreen?.x ?? 0) - radius * 0.8)),
      height: Math.min(radius, (viewport?.height ?? 0) - Math.max(0, (onScreen?.y ?? 0) - radius * 0.5)),
    };
    const withAircraft = await page.screenshot({ clip });
    await page.evaluate(() => window.__openSkies?.setAircraftVisible(false));
    await waitFrames(page, 3);
    const withoutAircraft = await page.screenshot({ clip });
    await page.evaluate(() => window.__openSkies?.setAircraftVisible(true));
    await waitFrames(page, 2);
    expect(await pixelDifference(page, withAircraft, withoutAircraft)).toBeGreaterThan(0.08);
    const full = await measureImage(context, await page.screenshot());
    expect(full.distinctColours).toBeGreaterThan(40);

    // HUD v1.
    await expect(page.getByTestId('hud')).toBeVisible();
    await expect(page.getByTestId('hud-ias')).toContainText('0');
    await expect(page.getByTestId('hud-hdg')).toContainText('090');
    await expect(page.getByTestId('hud-agl')).toContainText('AGL 0 ft');
    await expect(page.getByTestId('hud-gear')).toContainText('FIXED');
    await expect(page.getByTestId('hud-brakes')).toContainText('PARK');
    await expect(page.getByTestId('hud-flaps')).toContainText('UP');
    await expect(page.getByTestId('hud-throttle')).toContainText('0%');
    for (const panel of ['hud-speed', 'hud-altitude', 'hud-heading', 'hud-systems']) {
      await expect(page.getByTestId(panel)).toBeInViewport({ ratio: 1 });
      expect(await boxesOverlap(page, panel, 'credits')).toBe(false);
    }
    expect(await boxesOverlap(page, 'hud-speed', 'hud-altitude')).toBe(false);
    expect(await boxesOverlap(page, 'hud-systems', 'hud-speed')).toBe(false);

    await expectClean(page, watch);
  });

  test('keyboard: throttle, flaps, brakes, gear, pause, reset and view switch', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
    const watch = await boot(page);

    // Shift: throttle up while held (0.5 per second); the secondary keys work as well.
    await page.keyboard.down('Shift');
    await advance(page, 1);
    await page.keyboard.up('Shift');
    let t = await telemetry(page);
    expect(t.throttle).toBeGreaterThan(0.45);
    expect(t.throttle).toBeLessThan(0.55);
    await expect(page.getByTestId('hud-throttle')).toContainText('50%');
    await page.keyboard.down('PageDown');
    await advance(page, 0.4);
    await page.keyboard.up('PageDown');
    expect((await telemetry(page)).throttle).toBeCloseTo(0.3, 1);
    await page.keyboard.down('Equal');
    await advance(page, 0.2);
    await page.keyboard.up('Equal');
    expect((await telemetry(page)).throttle).toBeCloseTo(0.4, 1);
    await page.keyboard.down('Control');
    await advance(page, 2);
    await page.keyboard.up('Control');
    expect((await telemetry(page)).throttle).toBe(0);

    // F / V: flaps one detent down, then up again; the HUD shows the placarded label (10°).
    await page.keyboard.press('KeyF');
    await advance(page, 6);
    t = await telemetry(page);
    expect(t.flapIndex).toBe(1);
    expect(t.flapPos).toBeGreaterThan(0.2);
    await expect(page.getByTestId('hud-flaps')).toContainText('10');
    await page.keyboard.press('KeyV');
    await advance(page, 8);
    t = await telemetry(page);
    expect(t.flapIndex).toBe(0);
    expect(t.flapPos).toBeLessThan(0.01);

    // B: a tap releases the parking brake; holding brakes; a double tap sets the parking brake.
    expect((await telemetry(page)).parkingBrake).toBe(true);
    // (The brake lever is immediate; the brakes themselves take a moment to apply and release.)
    const brakeLever = () => page.evaluate(() => window.__openSkies?.controls.brake ?? -1);
    await page.keyboard.press('KeyB');
    expect(await brakeLever()).toBe(0);
    await advance(page, 1);
    t = await telemetry(page);
    expect(t.parkingBrake).toBe(false);
    expect(t.brake).toBe(0);
    await expect(page.getByTestId('hud-brakes')).toContainText('OFF');
    await page.keyboard.down('KeyB');
    await advance(page, 0.05);
    expect(await brakeLever()).toBe(1);
    await advance(page, 0.5);
    expect((await telemetry(page)).brake).toBeGreaterThan(0.9);
    await expect(page.getByTestId('hud-brakes')).toContainText('ON');
    await page.keyboard.up('KeyB');
    await advance(page, 0.05);
    expect(await brakeLever()).toBe(0);
    await advance(page, 1);
    expect((await telemetry(page)).brake).toBe(0);
    // Double tap: set the parking brake. Under software rendering each browser-level key event
    // waits for a slow frame, so two real presses cannot land inside the 350 ms window; the two
    // taps are therefore dispatched together from the page (same listener, same code path).
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) {
        window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyB', key: 'b', bubbles: true }));
      }
    });
    await advance(page, 0.1);
    expect((await telemetry(page)).parkingBrake).toBe(true);
    await expect(page.getByTestId('hud-brakes')).toContainText('PARK');

    // G on the C172S: fixed gear, nothing moves and the HUD says so.
    await page.keyboard.press('KeyG');
    await advance(page, 3);
    expect((await telemetry(page)).gearPos).toBe(1);
    await expect(page.getByTestId('hud-gear')).toContainText('FIXED');

    // G on a retractable type, in the air (airborne spawns start clean, gear up): down, then up.
    await spawn(page, -6000, -6000, 90, 'air', 600);
    await page.evaluate(() => window.__openSkies?.setAircraft('da62'));
    await page.waitForFunction(() => window.__openSkies?.state.model === 'ready', undefined, { timeout: 60_000 });
    t = await telemetry(page);
    expect(t.gearLeverDown).toBe(false);
    expect(t.gearPos).toBe(0);
    await expect(page.getByTestId('hud-gear')).toContainText('UP');
    await page.keyboard.press('KeyG');
    await advance(page, 1);
    await expect(page.getByTestId('hud-gear')).toContainText('TRANSIT');
    await advance(page, 12);
    t = await telemetry(page);
    expect(t.gearLeverDown).toBe(true);
    expect(t.gearPos).toBe(1);
    await expect(page.getByTestId('hud-gear')).toContainText('DOWN');
    await page.keyboard.press('KeyG');
    await advance(page, 12);
    expect((await telemetry(page)).gearPos).toBe(0);
    await expect(page.getByTestId('hud-gear')).toContainText('UP');

    // P: the simulation stops (sim time does not move, not even in real time) and the HUD says so.
    await page.keyboard.press('KeyP');
    expect((await flightState(page)).paused).toBe(true);
    await expect(page.getByTestId('hud-paused')).toBeVisible();
    const pausedAt = await page.evaluate(() => window.__openSkies?.simTime ?? -1);
    expect(await advance(page, 2)).toBe(0);
    await page.evaluate(() => window.__openSkies?.setRealtime(true));
    await waitFrames(page, 5);
    expect(await page.evaluate(() => window.__openSkies?.simTime ?? -1)).toBe(pausedAt);
    await page.keyboard.press('KeyP');
    expect((await flightState(page)).paused).toBe(false);
    await expect(page.getByTestId('hud-paused')).toBeHidden();
    await waitFrames(page, 5);
    expect(await page.evaluate(() => window.__openSkies?.simTime ?? -1)).toBeGreaterThan(pausedAt);
    await page.evaluate(() => window.__openSkies?.setRealtime(false));

    // R: back in the air, 600 m above the ground at the same place and heading.
    await page.keyboard.down('KeyW');
    await advance(page, 4);
    await page.keyboard.up('KeyW');
    const beforeReset = await telemetry(page);
    expect(beforeReset.aglM ?? 0).toBeLessThan(590);
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 30_000 });
    t = await telemetry(page);
    expect(t.aglM ?? 0).toBeGreaterThan(595);
    expect(t.aglM ?? 0).toBeLessThan(605);
    expect(Math.abs(t.latDeg - beforeReset.latDeg) * METRES_PER_DEG_LAT).toBeLessThan(5);
    expect(Math.abs(t.lonDeg - beforeReset.lonDeg) * METRES_PER_DEG_LON).toBeLessThan(5);
    expect(Math.abs(t.headingDeg - beforeReset.headingDeg)).toBeLessThan(1);
    expect(Math.abs(t.pitchDeg)).toBeLessThan(5);

    // C: first person at the pilot's eye, own aircraft hidden; C again: back to the chase camera.
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('cockpit');
    await waitFrames(page, 2);
    let view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.cameraToEyeM ?? 99).toBeLessThan(0.05);
    expect(view?.cameraToAircraftM ?? 99).toBeLessThan(5);
    expect(view?.aircraftShown).toBe(false);
    await page.keyboard.press('KeyC');
    expect((await flightState(page)).view).toBe('external');
    await waitFrames(page, 2);
    view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.cameraToAircraftM ?? 0).toBeGreaterThan(15);
    expect(view?.aircraftShown).toBe(true);

    // M opens the world map; T opens the teleport dialog in its place (one at a time).
    await page.keyboard.press('KeyM');
    expect(await flightState(page)).toMatchObject({ mapOpen: true, teleportOpen: false });
    await page.keyboard.press('KeyT');
    expect(await flightState(page)).toMatchObject({ mapOpen: false, teleportOpen: true });

    await expectClean(page, watch);
  });

  test('take-off: full throttle, rotate with S, climb past 150 m above the ground', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Keyboard flying is a desktop feature.');
    const watch = await boot(page);

    // Line up at the western end of the 2 km runway.
    await spawn(page, FIXTURE.runway.westEndEastM + 100, 0, 90, 'ground');
    let t = await telemetry(page);
    expect(t.onGround).toBe(true);
    expect(t.parkingBrake).toBe(true);

    await page.keyboard.press('KeyB'); // release the parking brake
    await page.keyboard.down('Shift');
    await advance(page, 2.5);
    await page.keyboard.up('Shift');
    t = await telemetry(page);
    expect(t.throttle).toBe(1);
    expect(t.parkingBrake).toBe(false);

    // Ground roll to rotation speed (55 KIAS for the C172S).
    expect(await advanceUntil(page, 45, 1, (now) => now.iasMs > 55 * KNOT)).toBe(true);
    t = await telemetry(page);
    expect(t.onGround).toBe(true);

    // Rotate: hold S (nose up) briefly; assisted handling then holds the attitude.
    await page.keyboard.down('KeyS');
    await advance(page, 0.6);
    await page.keyboard.up('KeyS');
    expect(await advanceUntil(page, 20, 0.5, (now) => !now.onGround && (now.aglM ?? 0) > 3)).toBe(true);
    const liftOff = await telemetry(page);

    expect(await advanceUntil(page, 120, 2, (now, state) => (now.aglM ?? 0) > 150 || state.crashCount > 0)).toBe(true);
    t = await telemetry(page);
    const state = await flightState(page);
    expect(state.crashCount).toBe(0);
    expect(t.aglM ?? 0).toBeGreaterThan(150);
    expect(t.verticalSpeedMs).toBeGreaterThan(0);
    expect(Math.abs(t.headingDeg - 90)).toBeLessThan(10);
    expect(Math.abs(t.rollDeg)).toBeLessThan(10);
    expect(fixtureEastNorth(liftOff.latDeg, liftOff.lonDeg).east).toBeLessThan(FIXTURE.runway.eastEndEastM);

    await expect(page.getByTestId('hud-agl')).not.toContainText('AGL 0 ft');
    await expectClean(page, watch);
  });

  test('collisions: building and hill crash and respawn, the arch can be flown under, taxiing is safe', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same simulation on every screen; run once.');
    const watch = await boot(page);

    // 1. Level at 30 m towards the 40 m building.
    await spawn(page, 2700, 0, 270, 'air', 30);
    expect(await advanceUntil(page, 45, 0.25, (_, state) => state.crashCount === 1)).toBe(true);
    let state = await flightState(page);
    expect(state.crashed).toBe('obstacle');
    const wreck = await telemetry(page);
    const wreckAt = fixtureEastNorth(wreck.latDeg, wreck.lonDeg);
    // Stopped at the building's east face.
    expect(wreckAt.east).toBeGreaterThan(FIXTURE.building.eastM);
    expect(wreckAt.east).toBeLessThan(FIXTURE.building.eastM + FIXTURE.building.sizeEastM / 2 + 15);
    await expect(page.getByTestId('crash-overlay')).toBeVisible();
    await expect(page.getByTestId('crash-overlay')).toHaveAttribute('data-reason', 'obstacle');

    // The overlay stays up briefly (2.5 s), then the aircraft is back in the air above the same spot.
    await advance(page, 1.5);
    expect((await flightState(page)).crashed).toBe('obstacle');
    expect(await advanceUntil(page, 2, 0.1, (_, now) => now.crashed === null)).toBe(true);
    state = await flightState(page);
    expect(state.crashed).toBeNull();
    const respawned = await telemetry(page);
    const respawnedAt = fixtureEastNorth(respawned.latDeg, respawned.lonDeg);
    // (It has flown for at most 0.1 s since.)
    expect(Math.hypot(respawnedAt.east - wreckAt.east, respawnedAt.north - wreckAt.north)).toBeLessThan(10);
    // 600 m above the highest ground of the run-in area, which here is the building's roof.
    expect(respawned.aglM ?? 0).toBeGreaterThan(595);
    expect(respawned.aglM ?? 0).toBeLessThan(600 + FIXTURE.building.heightM + 5);
    expect(Math.abs(respawned.headingDeg - 270)).toBeLessThan(2);
    expect(respawned.onGround).toBe(false);
    await expect(page.getByTestId('crash-overlay')).toBeHidden();
    await advance(page, 5);
    expect((await flightState(page)).crashCount).toBe(1);

    // 2. Level at 50 m into the 300 m hill.
    await spawn(page, FIXTURE.hill.eastM, -2000, 0, 'air', 50);
    expect(await advanceUntil(page, 60, 1, (_, now) => now.crashCount === 2)).toBe(true);
    expect((await flightState(page)).crashed).toBe('terrain');
    const hillCrash = await telemetry(page);
    const hillAt = fixtureEastNorth(hillCrash.latDeg, hillCrash.lonDeg);
    expect(Math.hypot(hillAt.east - FIXTURE.hill.eastM, hillAt.north - FIXTURE.hill.northM)).toBeLessThan(
      FIXTURE.hill.radiusM,
    );
    await advance(page, 3);

    // 3. At 30 m under the arch's 60 m deck, between its pillars: no crash.
    await spawn(page, -300, 0, 270, 'air', 30);
    let highest = 0;
    let lowest = Number.POSITIVE_INFINITY;
    const passed = await advanceUntil(page, 45, 0.5, (now, current) => {
      highest = Math.max(highest, now.altEllipsoidM);
      lowest = Math.min(lowest, now.altEllipsoidM);
      return current.crashCount > 2 || fixtureEastNorth(now.latDeg, now.lonDeg).east < FIXTURE.arch.eastM - 300;
    });
    expect(passed).toBe(true);
    state = await flightState(page);
    expect(state.crashCount).toBe(2);
    expect(state.crashed).toBeNull();
    expect(highest).toBeLessThan(FIXTURE.arch.deckBottomM - 15);
    expect(lowest).toBeGreaterThan(15);

    // 4. Taxiing on the ground plane, with turns: no crash.
    await spawn(page, -800, 0, 90, 'ground');
    await page.evaluate(() => window.__openSkies?.setControls({ parkingBrake: false, throttle: 0.35 }));
    await advance(page, 12);
    await page.evaluate(() => window.__openSkies?.setControls({ yaw: 0.6, throttle: 0.25 }));
    await advance(page, 10);
    await page.evaluate(() => window.__openSkies?.setControls({ yaw: -0.6 }));
    await advance(page, 10);
    await page.evaluate(() => window.__openSkies?.setControls({ yaw: 0, throttle: 0, brake: 1 }));
    await advance(page, 8);
    const taxied = await telemetry(page);
    state = await flightState(page);
    expect(state.crashCount).toBe(2);
    expect(taxied.onGround).toBe(true);
    const taxiAt = fixtureEastNorth(taxied.latDeg, taxied.lonDeg);
    expect(Math.hypot(taxiAt.east + 800, taxiAt.north)).toBeGreaterThan(60);
    expect(taxied.groundSpeedMs).toBeLessThan(0.5);

    await expectClean(page, watch);
  });

  test('AGL follows the surface: over the roof it is the building height less than beside it', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Same simulation on every screen; run once.');
    const watch = await boot(page);

    await spawn(page, FIXTURE.building.eastM, 0, 270, 'air', 100);
    const overRoof = await telemetry(page);
    await advance(page, 0.2);
    const stillOver = await telemetry(page);
    await advance(page, 2.5);
    const beside = await telemetry(page);
    expect(fixtureEastNorth(beside.latDeg, beside.lonDeg).east).toBeLessThan(
      FIXTURE.building.eastM - FIXTURE.building.sizeEastM / 2 - 20,
    );
    expect(overRoof.aglM).not.toBeNull();
    expect(beside.aglM).not.toBeNull();
    // Height gained or lost in between (level flight: a metre or two at most) is taken out.
    const climb = beside.altEllipsoidM - stillOver.altEllipsoidM;
    const difference = (beside.aglM ?? 0) - (stillOver.aglM ?? 0) - climb;
    expect(difference).toBeGreaterThan(FIXTURE.building.heightM - 2);
    expect(difference).toBeLessThan(FIXTURE.building.heightM + 2);
    expect(overRoof.aglM ?? 0).toBeGreaterThan(95);
    expect(overRoof.aglM ?? 0).toBeLessThan(105);

    await expectClean(page, watch);
  });

  test('aircraft swap in flight keeps position, height and heading, trimmed', async ({ page }) => {
    const watch = await boot(page);
    await spawn(page, -5000, 3000, 45, 'air', 800);
    const before = await telemetry(page);
    await page.evaluate(() => window.__openSkies?.setAircraft('a320neo'));
    await page.waitForFunction(
      () => window.__openSkies?.state.aircraft === 'a320neo' && window.__openSkies.state.model === 'ready',
      undefined,
      { timeout: 60_000 },
    );
    const after = await telemetry(page);
    expect(after.aircraftId).toBe('a320neo');
    expect(Math.abs(after.altEllipsoidM - before.altEllipsoidM)).toBeLessThan(15);
    expect(Math.abs(after.headingDeg - before.headingDeg)).toBeLessThan(1);
    await advance(page, 10);
    const settled = await telemetry(page);
    expect((await flightState(page)).crashCount).toBe(0);
    expect(Math.abs(settled.altEllipsoidM - after.altEllipsoidM)).toBeLessThan(30);
    expect(settled.iasMs).toBeGreaterThan(after.stallSpeedMs * 1.2);
    await expect(page.getByTestId('hud-gear')).toContainText(/UP|DOWN/);
    await expect(page.getByTestId('hud-spoilers')).toContainText('RET');
    await waitFrames(page, 2);
    const view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.aircraftShown).toBe(true);
    expect(view?.aircraftOnScreen?.insideViewport).toBe(true);
    // The chase camera backs off for the bigger aircraft.
    expect(view?.cameraToAircraftM ?? 0).toBeGreaterThan(60);
    await expectClean(page, watch);
  });

  test('chase camera: drag orbits, zoom changes the distance, double click / double tap recentres', async ({
    page,
  }, info) => {
    const watch = await boot(page);
    const viewport = page.viewportSize();
    if (viewport === null) {
      throw new Error('no viewport');
    }
    const orbit = async () => (await page.evaluate(() => window.__openSkies?.view.orbit)) ?? { yawDeg: 0, pitchDeg: 0, distanceM: 0 };
    const start = await orbit();
    const cx = viewport.width / 2;
    const cy = viewport.height * 0.35;

    if (info.project.name === 'mobile') {
      const cdp: CDPSession = await page.context().newCDPSession(page);
      const touch = (type: TouchType, points: { x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
      // One finger drag to the right.
      await touch('touchStart', [{ x: cx, y: cy }]);
      for (let i = 1; i <= 6; i += 1) {
        await touch('touchMove', [{ x: cx + i * 20, y: cy }]);
      }
      await touch('touchEnd', []);
      await waitFrames(page, 2);
      const dragged = await orbit();
      expect(dragged.yawDeg).toBeLessThan(start.yawDeg - 20);
      // Pinch out: zoom in.
      await touch('touchStart', [
        { x: cx - 30, y: cy },
        { x: cx + 30, y: cy },
      ]);
      for (let i = 1; i <= 6; i += 1) {
        await touch('touchMove', [
          { x: cx - 30 - i * 15, y: cy },
          { x: cx + 30 + i * 15, y: cy },
        ]);
      }
      await touch('touchEnd', []);
      await waitFrames(page, 10);
      expect((await orbit()).distanceM).toBeLessThan(start.distanceM * 0.8);
      // Double tap: back behind the aircraft. The four touch events are sent together: one at a
      // time, each would wait for a slow software-rendered frame and the taps would be too far
      // apart to count as a double tap.
      await Promise.all([
        touch('touchStart', [{ x: cx, y: cy }]),
        touch('touchEnd', []),
        touch('touchStart', [{ x: cx, y: cy }]),
        touch('touchEnd', []),
      ]);
    } else {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 150, cy + 60, { steps: 6 });
      await page.mouse.up();
      await waitFrames(page, 2);
      const dragged = await orbit();
      expect(dragged.yawDeg).toBeLessThan(start.yawDeg - 20);
      expect(dragged.pitchDeg).toBeGreaterThan(start.pitchDeg + 5);
      await page.mouse.wheel(0, 400);
      await waitFrames(page, 15);
      expect((await orbit()).distanceM).toBeGreaterThan(start.distanceM * 1.3);
      await page.mouse.dblclick(cx, cy);
    }
    await page.waitForFunction(
      (pitch) => {
        const current = window.__openSkies?.view.orbit;
        return current !== undefined && Math.abs(current.yawDeg) < 1 && Math.abs(current.pitchDeg - pitch) < 1;
      },
      start.pitchDeg,
      { timeout: 60_000 },
    );
    // Swung as low as it goes (30 degrees below the aircraft, which stands on the ground), the
    // camera is lifted to stay above the surface.
    await drag(page, info.project.name, cx, viewport.height * 0.85, 0, -viewport.height * 0.6);
    await waitFrames(page, 3);
    const low = await page.evaluate(() => window.__openSkies?.view);
    expect(low?.orbit.pitchDeg ?? 0).toBeLessThan(-25);
    expect(low?.cameraAboveSurfaceM ?? -1).toBeGreaterThan(1);
    await expectClean(page, watch);
  });

  test('first-person view: drag looks around, own aircraft hidden', async ({ page }) => {
    const watch = await boot(page);
    await page.evaluate(() => window.__openSkies?.setView('cockpit'));
    await waitFrames(page, 2);
    let view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.cameraToEyeM ?? 99).toBeLessThan(0.05);
    expect(view?.aircraftShown).toBe(false);
    const viewport = page.viewportSize();
    const cx = (viewport?.width ?? 0) / 2;
    const cy = (viewport?.height ?? 0) / 3;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 200, cy, { steps: 4 });
    await page.mouse.up();
    await waitFrames(page, 2);
    view = await page.evaluate(() => window.__openSkies?.view);
    expect(view?.look.yawDeg ?? 0).toBeGreaterThan(10);
    expect(view?.cameraToEyeM ?? 99).toBeLessThan(0.05);
    expect((await flightState(page)).view).toBe('cockpit');
    await expectClean(page, watch);
  });

  test('warnings sound and show: the stall horn, then terrain ahead of the hill', async ({ page }, info) => {
    const watch = await boot(page);
    const audio = () =>
      page.evaluate(() => {
        const status = window.__openSkies?.environment?.audio;
        if (status === undefined) {
          throw new Error('audio hook missing');
        }
        return status;
      });
    // Sound starts with the player's first touch of the page (browsers forbid autoplay).
    const box = page.viewportSize() ?? { width: 800, height: 600 };
    if (info.project.use.hasTouch === true) {
      await page.touchscreen.tap(box.width / 2, box.height * 0.3);
    } else {
      await page.mouse.click(box.width / 2, box.height * 0.3);
    }
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');
    expect((await audio()).warning).toBeNull();
    await expect(page.locator('[data-testid^="hud-warning-"]')).toHaveCount(0);

    // 1. Stall: 600 m up, engine idle, stick held fully back until the stall warner fires.
    await spawn(page, -6000, -6000, 90, 'air', 600);
    await page.evaluate(() => window.__openSkies?.setControls({ throttle: 0, pitch: 1 }));
    expect(await advanceUntil(page, 40, 0.25, (t) => t.stallWarning || t.stalled)).toBe(true);
    const stalling = await telemetry(page);
    expect(stalling.onGround).toBe(false);
    // The simulation holds still between advance() calls, so the warning stays on.
    await expect.poll(async () => (await audio()).warning, { timeout: 15_000 }).toBe('stall');
    await expect.poll(async () => (await audio()).alert, { timeout: 15_000 }).toBe('reed-horn');
    const stallFlag = page.getByTestId('hud-warning-stall');
    await expect(stallFlag).toBeVisible();
    await expect(stallFlag).toHaveText(stalling.stalled ? 'STALL' : 'STALL WARNING');
    // The warning is audible: the output carries sound.
    await expect.poll(async () => (await audio()).level, { timeout: 15_000 }).toBeGreaterThan(0.002);

    // 2. Terrain: level at 50 m above the flat ground, heading north for the 300 m hill.
    await page.evaluate(() => window.__openSkies?.setControls({ throttle: 0.75, pitch: 0 }));
    await spawn(page, FIXTURE.hill.eastM, -2000, 0, 'air', 50);
    await expect.poll(async () => (await audio()).warning, { timeout: 15_000 }).toBeNull();
    await expect(stallFlag).toBeHidden();
    expect(await advanceUntil(page, 40, 0.25, (t, s) => t.hazard !== null || s.crashed !== null)).toBe(true);
    const ahead = await telemetry(page);
    expect((await flightState(page)).crashed).toBeNull();
    expect(['terrain', 'pull-up']).toContain(ahead.hazard);
    const hazard = ahead.hazard ?? 'terrain';
    await expect.poll(async () => (await audio()).warning, { timeout: 15_000 }).toBe(hazard);
    await expect.poll(async () => (await audio()).alert, { timeout: 15_000 }).toBe(hazard === 'pull-up' ? 'whoop' : 'caution');
    const hazardFlag = page.getByTestId(`hud-warning-${hazard}`);
    await expect(hazardFlag).toBeVisible();
    await expect(hazardFlag).toHaveText(hazard === 'pull-up' ? 'PULL UP' : 'TERRAIN AHEAD');
    await expect(hazardFlag).toHaveAttribute('data-tone', 'danger');
    await expectClean(page, watch);
  });
});

test.describe('@live flight over real terrain', () => {
  test('spawns above the Matterhorn with real ground data and crashes into its slopes', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'Live runs use the desktop project.');
    const watch = watchPage(page);
    await page.goto('/?e2e=1');
    await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
    await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await page.evaluate(() => window.__openSkies?.setRealtime(false));

    const matterhorn = { latDeg: 45.9763, lonDeg: 7.6586 };
    const result = await page.evaluate(
      (point) => window.__openSkies?.spawn({ ...point, headingDeg: 0, mode: 'air', aglM: 600 }),
      matterhorn,
    );
    expect(result?.released).toBe(true);
    expect(result?.estimated).toBe(false);
    const state = await flightState(page);
    expect(state.spawnEstimated).toBe(false);

    // 600 m above the highest ground of the run-in area: the summit (about 4 350 m in the 30 m data).
    const t = await telemetry(page);
    expect(t.altMslM).toBeGreaterThan(4_850);
    expect(t.altMslM).toBeLessThan(5_200);
    expect(t.aglM).not.toBeNull();
    expect(t.aglM ?? 0).toBeGreaterThan(590);
    const below = await page.evaluate(
      (point) => window.__openSkies?.ground.sampleHeight(point.latDeg, point.lonDeg) ?? null,
      { latDeg: t.latDeg, lonDeg: t.lonDeg },
    );
    expect(below).not.toBeNull();
    // A ray from the aircraft at the summit hits real terrain.
    const hit = await page.evaluate(
      (point) => window.__openSkies?.ground.raycast(point.latDeg, point.lonDeg, point.heightM, 0, -90, 2_000) ?? null,
      { latDeg: t.latDeg, lonDeg: t.lonDeg, heightM: t.altEllipsoidM },
    );
    expect(hit?.source).toBe('terrain');
    expect(Math.abs((hit?.distanceM ?? 0) - (t.altEllipsoidM - (below ?? 0)))).toBeLessThan(2);

    // Nose down (W held): the real slopes stop the aircraft, then it respawns above them.
    await page.keyboard.down('KeyW');
    const crashed = await advanceUntil(page, 90, 1, (_, now) => now.crashCount > 0);
    await page.keyboard.up('KeyW');
    expect(crashed).toBe(true);
    expect((await flightState(page)).crashed).toBe('terrain');
    expect(await advanceUntil(page, 5, 0.5, (_, now) => now.crashed === null && now.spawn === 'ready')).toBe(true);
    const respawned = await telemetry(page);
    expect(respawned.aglM ?? 0).toBeGreaterThan(590);

    expect(watch.problems.consoleErrors).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(watch.forbiddenRequests).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  });
});
