/**
 * @live: ten minutes of flying in the real open-data world with zero console errors and zero
 * page errors (definition of done). Run with `npm run test:e2e:live`.
 *
 * The default start (3 km south of the Statue of Liberty, 600 m up, heading north over New York
 * harbour), the simulation in real time (the clock is never taken over), and a scripted pilot
 * that uses the real keys and buttons: change to the DA62 from the pause menu (it has
 * retractable gear), climb, turn both ways, change speed, flaps down and up, gear down and up,
 * cockpit view and back, the world map, the Time & weather panel (real local time, a date, a
 * time of day, every weather preset) and one teleport to a landmark. The script repeats until
 * ten minutes of wall-clock time have passed, then the console is checked.
 */
import { expect, test, type Page } from '@playwright/test';
import { waitUntilReady, watchPage } from './helpers';

const FLIGHT_MS = 10 * 60_000;
/** Every third-party host the open world may use (brief: terrain, imagery, buildings). */
const OPEN_DATA_HOSTS = ['s3.amazonaws.com', 'tiles.maps.eox.at', 'tiles.openfreemap.org'];

interface Sample {
  atS: number;
  fps: number;
  altFt: number;
  aglFt: number | null;
  iasKt: number;
  headingDeg: number;
  view: string;
  aircraft: string;
  crashes: number;
  what: string;
}

async function pressToolbar(page: Page, id: string): Promise<void> {
  const button = page.getByTestId(`toolbar-${id}`);
  if ((await button.count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await button.click();
}

/** Holds a key for `ms` of wall-clock time (the simulation runs in real time meanwhile). */
async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

test.describe('@live ten minutes in the open world', () => {
  test('a 10-minute flight from the default start: every control, no console errors', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Live runs use the desktop project.');
    test.setTimeout(FLIGHT_MS + 15 * 60_000);
    const watch = watchPage(page);
    await page.goto('/?e2e=1&world=open');
    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 180_000 });
    // e2e runs start in still air; this flight has the real wind model on.
    await page.evaluate(() => window.__openSkies?.environment?.setWindEnabled(true));

    const started = Date.now();
    const samples: Sample[] = [];
    let lastFrames = await page.evaluate(() => window.__openSkies?.frameCount ?? 0);
    let lastAt = Date.now();
    const sample = async (what: string) => {
      const now = await page.evaluate(() => {
        const api = window.__openSkies;
        if (api === undefined) {
          throw new Error('hook missing');
        }
        return { t: api.telemetry, s: api.state, frames: api.frameCount };
      });
      const at = Date.now();
      samples.push({
        atS: Math.round((at - started) / 1000),
        fps: Number(((now.frames - lastFrames) / Math.max(0.001, (at - lastAt) / 1000)).toFixed(1)),
        altFt: Math.round(now.t.altMslM * 3.28084),
        aglFt: now.t.aglM === null ? null : Math.round(now.t.aglM * 3.28084),
        iasKt: Math.round(now.t.iasMs * 1.94384),
        headingDeg: Math.round(now.t.headingDeg),
        view: now.s.view,
        aircraft: now.s.aircraft,
        crashes: now.s.crashCount,
        what,
      });
      lastFrames = now.frames;
      lastAt = at;
    };
    await sample('start');
    await page.screenshot({ path: info.outputPath('00-start.png') });

    // The DA62, from the pause menu, keeping the position.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await page.getByTestId('pause-change-aircraft').click();
    await page.getByTestId('aircraft-option-da62').click();
    await page.getByTestId('menu-step-session').click();
    await page.getByTestId('menu-fly').click();
    await expect(page.getByTestId('main-menu')).toBeHidden();
    await page.waitForFunction(
      () => window.__openSkies?.state.aircraft === 'da62' && window.__openSkies.state.spawn === 'ready',
      undefined,
      { timeout: 180_000 },
    );
    await sample('DA62');

    let teleported = false;
    let lap = 0;
    while (Date.now() - started < FLIGHT_MS) {
      lap += 1;
      // Climb: power up, nose up for a few seconds (assisted handling then holds the attitude).
      await hold(page, 'Shift', 2_500);
      await hold(page, 'KeyS', 2_000);
      await page.waitForTimeout(8_000);
      await hold(page, 'KeyW', 1_200);
      await sample(`lap ${lap}: climb`);

      // Turn right, then left (holding the roll key holds the bank).
      const heading = () => page.evaluate(() => window.__openSkies?.telemetry.headingDeg ?? 0);
      const turned = (from: number, to: number) => ((to - from + 540) % 360) - 180;
      const beforeRight = await heading();
      await hold(page, 'KeyD', 10_000);
      await page.waitForTimeout(4_000);
      const afterRight = await heading();
      await sample(`lap ${lap}: right turn`);
      await hold(page, 'KeyA', 10_000);
      await page.waitForTimeout(4_000);
      const afterLeft = await heading();
      await sample(`lap ${lap}: left turn`);
      expect(turned(beforeRight, afterRight), 'right turn').toBeGreaterThan(5);
      expect(turned(afterRight, afterLeft), 'left turn').toBeLessThan(-5);

      // Speed: throttle back, then forward again; a touch of rudder each way.
      await hold(page, 'Control', 1_200);
      await hold(page, 'KeyQ', 1_500);
      await page.waitForTimeout(6_000);
      await hold(page, 'Shift', 1_200);
      await hold(page, 'KeyE', 1_500);
      await sample(`lap ${lap}: speed`);

      // Flaps one notch down and up again; gear down and up again.
      await page.keyboard.press('KeyF');
      await page.waitForTimeout(6_000);
      await page.keyboard.press('KeyV');
      await page.keyboard.press('KeyG');
      await page.waitForTimeout(12_000);
      expect(await page.evaluate(() => window.__openSkies?.telemetry.gearLeverDown)).toBe(true);
      await page.keyboard.press('KeyG');
      await sample(`lap ${lap}: flaps and gear`);
      if (lap === 1) {
        await page.screenshot({ path: info.outputPath('01-flying.png') });
      }

      // Cockpit view for a while, then the chase camera again.
      await page.keyboard.press('KeyC');
      await page.waitForTimeout(8_000);
      expect(await page.evaluate(() => window.__openSkies?.state.view)).toBe('cockpit');
      if (lap === 1) {
        await page.screenshot({ path: info.outputPath('02-cockpit.png') });
      }
      await page.keyboard.press('KeyC');
      await sample(`lap ${lap}: views`);

      // The world map: open with M, look, close with M.
      await page.keyboard.press('KeyM');
      await expect(page.getByTestId('world-map')).toBeVisible();
      await page.waitForTimeout(4_000);
      if (lap === 1) {
        await page.screenshot({ path: info.outputPath('03-map.png') });
      }
      await page.keyboard.press('KeyM');
      await expect(page.getByTestId('world-map')).toBeHidden();

      // Time & weather: real local time, then a summer afternoon, and every preset in turn.
      await pressToolbar(page, 'time-weather');
      const panel = page.getByTestId('environment-panel');
      await expect(panel).toBeVisible();
      const realTime = page.getByTestId('environment-real-time');
      if ((await realTime.getAttribute('aria-checked')) !== 'true') {
        await realTime.click();
      }
      await page.waitForTimeout(3_000);
      await page.getByTestId('environment-date').fill('2026-06-21');
      await page.getByTestId('environment-time').fill(String(lap % 2 === 1 ? 15 * 60 : 18 * 60 + 30));
      const presets = page.getByTestId('environment-weather');
      for (const preset of ['scattered', 'overcast', 'haze', 'clear']) {
        await presets.locator(`[data-value="${preset}"]`).click();
        await page.waitForTimeout(3_000);
      }
      if (lap === 1) {
        await presets.locator('[data-value="scattered"]').click();
        await page.waitForTimeout(3_000);
        await page.screenshot({ path: info.outputPath('04-weather.png') });
        await presets.locator('[data-value="clear"]').click();
      }
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await sample(`lap ${lap}: time and weather`);

      // Once: teleport to a landmark from the teleport dialog (T).
      if (!teleported) {
        teleported = true;
        await page.keyboard.press('KeyT');
        const dialog = page.getByTestId('teleport-dialog');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('tab', { name: 'Landmarks' }).click();
        const card = dialog.getByTestId('landmark-fly-empire-state-building');
        await card.scrollIntoViewIfNeeded();
        await card.click();
        await expect(dialog).toBeHidden();
        await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 180_000 });
        await expect(page.getByTestId('hud-place-name')).toContainText('Empire State Building', { timeout: 120_000 });
        await sample('teleported to the Empire State Building');
        await page.screenshot({ path: info.outputPath('05-teleported.png') });
      }

      // Keep well clear of the ground: if the flight has sunk low, climb again.
      const agl = await page.evaluate(() => window.__openSkies?.telemetry.aglM ?? 0);
      if (agl < 300) {
        await hold(page, 'Shift', 2_500);
        await hold(page, 'KeyS', 2_500);
        await sample(`lap ${lap}: low (${Math.round(agl)} m), climbing`);
      }
    }
    await sample('end');
    await page.screenshot({ path: info.outputPath('06-end.png') });
    const elapsedS = (Date.now() - started) / 1000;
    console.log(`\nTen-minute flight: ${elapsedS.toFixed(0)} s, ${lap} laps`);
    for (const s of samples) {
      console.log(`  ${JSON.stringify(s)}`);
    }
    console.log(`Hosts: ${JSON.stringify([...watch.thirdPartyHosts.entries()])}`);
    console.log(`Failed requests: ${JSON.stringify(watch.problems.badResponses)}`);

    expect(elapsedS).toBeGreaterThanOrEqual(FLIGHT_MS / 1000);
    expect(teleported).toBe(true);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('open');
    expect(watch.problems.consoleErrors).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
    expect(watch.forbiddenRequests).toEqual([]);
    expect([...watch.thirdPartyHosts.keys()].filter((host) => !OPEN_DATA_HOSTS.includes(host))).toEqual([]);
  });
});
