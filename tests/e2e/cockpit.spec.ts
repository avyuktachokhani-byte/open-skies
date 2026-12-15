/**
 * Cockpit view: the three.js overlay drawn over Cesium in first person, on the fixture world (no
 * network). It must exist only once the cockpit is shown, line up exactly with Cesium's camera,
 * show the live flight on its instruments, move its levers and sticks with the controls, follow
 * drag-to-look, and leave nothing behind when the view switches back. Zero console errors.
 */
import { expect, test, type Page } from '@playwright/test';
import { fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const KT_PER_MS = 3600 / 1852;
const FT_PER_M = 1 / 0.3048;
const FPM_PER_MS = 60 / 0.3048;
const TYPES = ['c172s', 'da62', 'a320neo', 'b789', 'a359'] as const;
const REQUIRED = ['attitude', 'airspeed', 'altitude', 'verticalSpeed', 'heading', 'engine', 'flaps', 'gear'];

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
}

async function spawnAirborne(page: Page): Promise<void> {
  const result = await page.evaluate((request) => window.__openSkies?.spawn(request), {
    ...fixturePointDeg(-6000, -6000),
    headingDeg: 90,
    mode: 'air' as const,
    aglM: 900,
  });
  expect(result?.released).toBe(true);
}

function cockpit(page: Page) {
  return page.evaluate(() => {
    const os = window.__openSkies;
    if (os === undefined) {
      throw new Error('hook missing');
    }
    return os.cockpit;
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

/** The overlay camera matches Cesium's: same direction, up, position and frustum. */
async function expectAligned(page: Page): Promise<void> {
  const state = await cockpit(page);
  expect(state.alignment).not.toBeNull();
  expect(state.alignment?.directionErrorDeg ?? 99).toBeLessThan(0.01);
  expect(state.alignment?.upErrorDeg ?? 99).toBeLessThan(0.01);
  expect(state.alignment?.positionErrorM ?? 99).toBeLessThan(0.001);
  expect(state.alignment?.fovyErrorDeg ?? 99).toBeLessThan(0.01);
  expect(state.alignment?.aspectError ?? 99).toBeLessThan(0.001);
}

/** Lets the instruments repaint, then checks they show what the flight model says. */
async function expectReadingsFollowTelemetry(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const [c, t] = await Promise.all([cockpit(page), telemetry(page)]);
        const r = c.readings;
        if (r === null) {
          return 'no readings';
        }
        const off = [
          Math.abs(r.iasKt - t.iasMs * KT_PER_MS) > 1 ? 'ias' : '',
          Math.abs(r.altFt - t.altMslM * FT_PER_M) > 5 ? 'alt' : '',
          Math.abs(r.vsFpm - t.verticalSpeedMs * FPM_PER_MS) > 50 ? 'vs' : '',
          Math.abs(r.pitchDeg - t.pitchDeg) > 0.2 ? 'pitch' : '',
          Math.abs(r.rollDeg - t.rollDeg) > 0.2 ? 'roll' : '',
          Math.abs(((r.headingDeg - t.headingDeg + 540) % 360) - 180) > 0.5 ? 'heading' : '',
          r.flaps.selectedIndex !== t.flapIndex ? 'flaps' : '',
        ].filter(Boolean);
        return off.join(',') || 'ok';
      },
      { timeout: 60_000 },
    )
    .toBe('ok');
}

test.describe('cockpit view', () => {
  test('overlay shown only in the cockpit, aligned, instruments and controls follow the flight', async ({ page }) => {
    const watch = await boot(page);
    const canvas = page.getByTestId('cockpit-canvas');
    // Made lazily: nothing exists before the cockpit is first shown.
    expect((await cockpit(page)).created).toBe(false);
    await expect(canvas).toHaveCount(0);

    await spawnAirborne(page);
    await page.evaluate(() => window.__openSkies?.setAircraft('c172s'));
    await page.evaluate(() => window.__openSkies?.setView('cockpit'));
    await waitFrames(page, 3);
    await expect(canvas).toBeVisible();
    let state = await cockpit(page);
    expect(state.created).toBe(true);
    expect(state.shown).toBe(true);
    expect(state.error).toBeNull();
    expect(state.aircraft).toBe('c172s');
    expect(state.instrumentFit).toContain('six-pack');
    expect(state.drawCalls).toBeGreaterThan(0);
    expect(state.drawCalls).toBeLessThan(40);
    await expectAligned(page);
    await expectReadingsFollowTelemetry(page);

    // A pitch and speed change shows on the instruments.
    const before = (await cockpit(page)).readings;
    await page.evaluate(() => window.__openSkies?.setControls({ pitch: 0.6, throttle: 1 }));
    await page.evaluate(() => window.__openSkies?.advance(3));
    await waitFrames(page, 3);
    await expectReadingsFollowTelemetry(page);
    const after = (await cockpit(page)).readings;
    expect(Math.abs((after?.pitchDeg ?? 0) - (before?.pitchDeg ?? 0))).toBeGreaterThan(2);
    expect(Math.abs((after?.iasKt ?? 0) - (before?.iasKt ?? 0))).toBeGreaterThan(1);
    expect(Math.abs((after?.altFt ?? 0) - (before?.altFt ?? 0))).toBeGreaterThan(5);

    // Yoke, throttle and pedals move with the controls.
    await expect.poll(async () => (await cockpit(page)).parts.yokeL?.[0] ?? 0).toBeCloseTo(0.6 * 0.08, 3);
    await expect.poll(async () => (await cockpit(page)).parts.throttle?.[0] ?? -1).toBeCloseTo(0, 3);
    await page.evaluate(() => window.__openSkies?.setControls({ roll: 1, yaw: 1, throttle: 0 }));
    await expect.poll(async () => (await cockpit(page)).parts.yokeL?.[1] ?? 0).toBeCloseTo((-45 * Math.PI) / 180, 2);
    await expect.poll(async () => (await cockpit(page)).parts.throttle?.[0] ?? 0).toBeCloseTo(0.07, 3);
    await expect.poll(async () => (await cockpit(page)).parts.pilotPedalR?.[0] ?? 0).toBeCloseTo(-0.06, 3);
    await page.evaluate(() => window.__openSkies?.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6 }));

    // Drag to look turns the cockpit camera with Cesium's (the overlay lets the pointer through).
    const viewport = page.viewportSize();
    const cx = (viewport?.width ?? 0) / 2;
    const cy = (viewport?.height ?? 0) / 3;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 200, cy, { steps: 4 });
    await page.mouse.up();
    await waitFrames(page, 2);
    const look = await page.evaluate(() => window.__openSkies?.view.look);
    expect(look?.yawDeg ?? 0).toBeGreaterThan(10);
    await expectAligned(page);

    // C and the view button switch instantly both ways, leaving nothing behind.
    await page.keyboard.press('KeyC');
    expect(await page.evaluate(() => window.__openSkies?.state.view)).toBe('external');
    await expect(canvas).toBeHidden();
    expect((await cockpit(page)).shown).toBe(false);
    await waitFrames(page, 2);
    await expect(canvas).toBeHidden();
    await page.keyboard.press('KeyC');
    await waitFrames(page, 2);
    await expect(canvas).toBeVisible();
    await page.evaluate(() => window.__openSkies?.setView('external'));
    await expect(canvas).toBeHidden();
    state = await cockpit(page);
    expect(state.shown).toBe(false);
    expect(state.pixelRatio).toBeGreaterThan(0);
    await expectClean(page, watch);
  });

  test('every type has its own cockpit with working instruments', async ({ page }) => {
    const watch = await boot(page);
    await spawnAirborne(page);
    await page.evaluate(() => window.__openSkies?.setView('cockpit'));
    for (const id of TYPES) {
      await page.evaluate((type) => window.__openSkies?.setAircraft(type), id);
      await page.evaluate(() => window.__openSkies?.setControls({ pitch: 0.2, throttle: 0.8 }));
      await page.evaluate(() => window.__openSkies?.advance(1));
      await waitFrames(page, 3);
      await expect.poll(async () => (await cockpit(page)).aircraft).toBe(id);
      const state = await cockpit(page);
      expect(state.shown).toBe(true);
      expect(state.error).toBeNull();
      const roles = new Set<string>(state.faces.flatMap((f) => f.roles));
      for (const role of REQUIRED) {
        if (role === 'gear' && id === 'c172s') {
          continue;
        }
        expect(roles.has(role), `${id} ${role}`).toBe(true);
      }
      await expectAligned(page);
      await expectReadingsFollowTelemetry(page);
    }

    // Gear and flaps on a retractable twin: lever, indication in transit, then down and locked.
    await page.evaluate(() => window.__openSkies?.setAircraft('da62'));
    await page.evaluate(() => window.__openSkies?.setControls({ gearDown: false, flapIndex: 0 }));
    await page.evaluate(() => window.__openSkies?.advance(0.5));
    await expect.poll(async () => (await cockpit(page)).readings?.gear.state).toBe('up');
    await page.evaluate(() => window.__openSkies?.setControls({ gearDown: true, flapIndex: 1 }));
    await page.evaluate(() => window.__openSkies?.advance(0.5));
    await expect.poll(async () => (await cockpit(page)).readings?.gear.state).toBe('transit');
    await expect.poll(async () => (await cockpit(page)).readings?.flaps.selectedLabel).toBe('T/O');
    await expect.poll(async () => (await cockpit(page)).parts.gearLever?.[0] ?? 0).toBeCloseTo((25 * Math.PI) / 180, 2);
    await page.evaluate(() => window.__openSkies?.advance(20));
    await expect.poll(async () => (await cockpit(page)).readings?.gear.state).toBe('down');
    await expect.poll(async () => (await cockpit(page)).readings?.flaps.inTransit).toBe(false);
    await expectClean(page, watch);
  });
});
