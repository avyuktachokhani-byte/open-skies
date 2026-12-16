/**
 * World and sound (src/engine/world/sky, src/engine/world/weather, src/engine/audio) in the
 * fixture world (no network): the sun follows the clock and night is dark, every weather preset
 * changes the clouds and the visibility, flying into cloud whites out the view, wind drifts the
 * aircraft, the Time & weather panel drives all of it, and the sound unlocks on the first click,
 * follows the aircraft type and stops when muted or paused. Every test ends with zero console
 * errors and zero page errors.
 *
 * The fixture world is at 10 N, 30 W, on the open sea: local time there is nautical time, UTC - 2 h
 * (the same as mean solar time at 30 W).
 */
import { expect, test, type Page } from '@playwright/test';
import { fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const DATE = '2026-06-21';

async function boot(page: Page, options: { realtime?: boolean } = {}): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto('/?e2e=1&world=fixture');
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
  if (options.realtime !== true) {
    await page.evaluate(() => window.__openSkies?.setRealtime(false));
  }
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
}

function environment(page: Page) {
  return page.evaluate(() => {
    const env = window.__openSkies?.environment;
    if (env === undefined) {
      throw new Error('environment hook missing');
    }
    return { sky: env.sky, weather: env.weather, audio: env.audio };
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

async function setLocalTime(page: Page, minutes: number): Promise<void> {
  await page.evaluate(([date, m]) => window.__openSkies?.environment?.setLocalTime(date, m), [DATE, minutes] as const);
  await waitFrames(page, 3);
}

async function brightness(page: Page) {
  return page.evaluate(() => {
    const result = window.__openSkies?.environment?.measureBrightness();
    if (result === undefined) {
      throw new Error('environment hook missing');
    }
    return result;
  });
}

async function setWeather(page: Page, preset: string): Promise<void> {
  await page.evaluate((id) => window.__openSkies?.environment?.setWeather(id), preset);
  await waitFrames(page, 3);
}

async function spawnAir(page: Page, headingDeg: number, aglM: number): Promise<void> {
  const point = fixturePointDeg(0, -3_000);
  const result = await page.evaluate((request) => window.__openSkies?.spawn(request), {
    ...point,
    headingDeg,
    mode: 'air' as const,
    aglM,
  });
  expect(result?.released).toBe(true);
}

function advance(page: Page, seconds: number): Promise<number> {
  return page.evaluate((s) => window.__openSkies?.advance(s) ?? Promise.resolve(0), seconds);
}

/** A toolbar button: on the bar on a wide screen, under "More" on a phone. */
async function pressToolbar(page: Page, testId: string): Promise<void> {
  const more = page.getByTestId('toolbar-more');
  if ((await page.getByTestId(testId).count()) === 0 && (await more.count()) > 0) {
    await more.click();
  }
  await page.getByTestId(testId).click();
}

/** Fixture ground height (flat sea-level patch) and the Earth radius there, metres. */
const FIXTURE_GROUND_M = 0;
const EARTH_RADIUS_M = 6_378_000;

/** Pins the camera over the fixture and returns the picture's vertical profile after a few frames. */
async function skyProfileAt(page: Page, heightM: number, pitchDeg: number) {
  const point = fixturePointDeg(0, -6_000);
  // Looking south: on this date at 14:00 the Moon stands 31 degrees up in the east, and its
  // disc would read as an edge in the sky.
  await page.evaluate((view) => window.__openSkies?.camera.pin(view), { ...point, heightM, headingDeg: 180, pitchDeg });
  await waitFrames(page, 4);
  return page.evaluate(() => {
    const result = window.__openSkies?.environment?.skyProfile();
    if (result === undefined) {
      throw new Error('environment hook missing');
    }
    return result;
  });
}

/**
 * Smoothness of the sky between two elevations, measured on a 0.1 degree grid: the largest
 * change of the luminance gradient between neighbouring half-degree windows (levels per degree).
 * A band edge (a rule that switches haze off at some view angle) shows up as a kink.
 */
function skyKink(profile: { luminance: number[]; elevationDeg: number[] }, fromDeg: number, toDeg: number): number {
  const points = profile.elevationDeg
    .map((elevation, row) => ({ elevation, luminance: profile.luminance[row] }))
    .filter((p) => p.elevation >= fromDeg && p.elevation <= toDeg)
    .sort((a, b) => a.elevation - b.elevation);
  const at = (elevation: number): number => {
    let i = 1;
    while (i < points.length - 1 && points[i].elevation < elevation) {
      i += 1;
    }
    const a = points[i - 1];
    const b = points[i];
    const t = b.elevation === a.elevation ? 0 : (elevation - a.elevation) / (b.elevation - a.elevation);
    return a.luminance + (b.luminance - a.luminance) * Math.min(Math.max(t, 0), 1);
  };
  const lo = points[0].elevation;
  const hi = points[points.length - 1].elevation;
  let worst = 0;
  for (let e = lo; e + 1 <= hi; e += 0.1) {
    const below = (at(e + 0.5) - at(e)) / 0.5;
    const above = (at(e + 1) - at(e + 0.5)) / 0.5;
    worst = Math.max(worst, Math.abs(above - below));
  }
  return worst;
}

/** Mean luminance of the rows whose view ray lies between two elevations. */
function bandLuminance(profile: { luminance: number[]; elevationDeg: number[] }, fromDeg: number, toDeg: number): number {
  const rows = profile.elevationDeg.flatMap((elevation, row) => (elevation >= fromDeg && elevation <= toDeg ? [profile.luminance[row]] : []));
  expect(rows.length).toBeGreaterThan(0);
  return rows.reduce((sum, value) => sum + value, 0) / rows.length;
}

/** Signed smallest difference a - b between two bearings, degrees. */
function bearingDiff(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180;
}

test.describe('environment', () => {
  test('time of day: the sun follows the clock, night is dark but readable', async ({ page }) => {
    const watch = await boot(page);

    await setLocalTime(page, 12 * 60);
    const noon = await environment(page);
    expect(noon.sky.realTime).toBe(false);
    expect(noon.sky.localDate).toBe(DATE);
    expect(noon.sky.localMinutes).toBeGreaterThanOrEqual(12 * 60);
    expect(noon.sky.localMinutes).toBeLessThan(12 * 60 + 2);
    // Midsummer noon at 10 N: the sun stands 90 - (23.44 - 10) = 76.6 degrees high, due south.
    expect(noon.sky.sunElevationDeg).toBeGreaterThan(75.5);
    expect(noon.sky.sunElevationDeg).toBeLessThan(77.5);
    // Where the renderer lights the scene from agrees with the ephemeris to half a degree.
    const fixture = fixturePointDeg(0, 0);
    for (const minutes of [7 * 60, 12 * 60, 17 * 60]) {
      await setLocalTime(page, minutes);
      const { sky } = await environment(page);
      const rendered = await page.evaluate(
        ([lat, lon]) => window.__openSkies?.environment?.rendererSun(lat, lon),
        [fixture.latDeg, fixture.lonDeg] as const,
      );
      expect(Math.abs((rendered?.elevationDeg ?? 99) - sky.sunElevationDeg)).toBeLessThan(0.5);
    }

    await setLocalTime(page, 12 * 60);
    const day = await brightness(page);
    await setLocalTime(page, 23 * 60);
    const night = await brightness(page);
    const dark = await environment(page);
    expect(dark.sky.sunElevationDeg).toBeLessThan(-30);
    expect(day.mean).toBeGreaterThan(0.25);
    expect(night.mean).toBeLessThan(day.mean * 0.35);
    // Dark, not black: the ground and the horizon stay readable.
    expect(night.mean).toBeGreaterThan(0.005);
    expect(dark.sky.grade[2]).toBeGreaterThan(dark.sky.grade[0]);
    // No shadows without a sun.
    expect(dark.sky.shadows).toBe(false);

    await expectClean(page, watch);
  });

  test('weather presets change the clouds and the visibility; cloud whites out the view', async ({ page }) => {
    const watch = await boot(page);
    await setLocalTime(page, 14 * 60);

    await setWeather(page, 'clear');
    const clear = await environment(page);
    expect(clear.weather.preset).toBe('clear');
    expect(clear.weather.layers).toEqual([]);
    expect(clear.weather.visibilityM).toBeGreaterThan(40_000);

    await setWeather(page, 'scattered');
    const scattered = await environment(page);
    expect(scattered.weather.layers).toHaveLength(1);
    const cumulus = scattered.weather.layers[0];
    expect(cumulus.kind).toBe('cumulus');
    expect(cumulus.drawn).toBeGreaterThan(5);
    // Fair-weather cumulus: bases around 4 000 ft above the ground.
    expect(cumulus.baseM - scattered.weather.groundRefM).toBeGreaterThan(900);
    expect(cumulus.baseM - scattered.weather.groundRefM).toBeLessThan(1_600);
    expect(scattered.weather.visibilityM).toBeLessThan(clear.weather.visibilityM);

    await setWeather(page, 'overcast');
    const overcast = await environment(page);
    expect(overcast.weather.layers).toHaveLength(1);
    expect(overcast.weather.layers[0].kind).toBe('stratus');
    expect(overcast.weather.layers[0].coverage).toBe(1);
    expect(overcast.weather.sunlight).toBeLessThan(0.5);
    // No sharp shadows under a cloud deck.
    expect(overcast.sky.shadows).toBe(false);

    await setWeather(page, 'haze');
    const haze = await environment(page);
    expect(haze.weather.layers).toEqual([]);
    expect(haze.weather.visibilityM).toBeLessThan(6_000);
    expect(haze.sky.hazeExtinction).toBeGreaterThan(clear.sky.hazeExtinction * 5);

    // Into the overcast deck: the camera is in cloud and sees a few tens of metres.
    await setWeather(page, 'overcast');
    const outside = await brightness(page);
    const deck = overcast.weather.layers[0];
    await spawnAir(page, 90, (deck.baseM + deck.topM) / 2 - overcast.weather.groundRefM);
    await waitFrames(page, 4);
    const inside = await environment(page);
    expect(inside.weather.cameraInSlab).toBe(true);
    expect(inside.weather.cameraInCloud).toBe(true);
    expect(inside.weather.visibilityM).toBeLessThan(150);
    const whiteOut = await brightness(page);
    // A uniform grey-white field: sky and ground look the same.
    expect(Math.abs(whiteOut.top - whiteOut.bottom)).toBeLessThan(0.08);
    expect(Math.abs(outside.top - outside.bottom)).toBeGreaterThan(Math.abs(whiteOut.top - whiteOut.bottom));

    await expectClean(page, watch);
  });

  test('the sky has no edges: haze is continuous with view elevation, camera height and the horizon', async ({ page }) => {
    const watch = await boot(page);
    await setLocalTime(page, 14 * 60);
    for (const preset of ['clear', 'haze']) {
      await setWeather(page, preset);
      // Looking up from the ground, from 1 km, 3 km and 9 km: the sky from a few degrees up is a
      // smooth gradient (the old pass drew a hard-edged dark band above a pale one here).
      for (const heightM of [20, 1_000, 3_000, 9_000]) {
        const profile = await skyProfileAt(page, heightM, 15);
        const top = Math.max(...profile.elevationDeg);
        expect(skyKink(profile, 4, top), `${preset} at ${heightM} m`).toBeLessThan(4.5);
      }
    }
    // Looking at the horizon from above the haze: the haze on the most distant ground meets the
    // sky just above it without an edge (the old pass hazed the ground fully and the sky not at all).
    await setWeather(page, 'clear');
    for (const heightM of [3_000, 9_000]) {
      const profile = await skyProfileAt(page, heightM, 0);
      const horizonDeg = -Math.acos((EARTH_RADIUS_M + FIXTURE_GROUND_M) / (EARTH_RADIUS_M + profile.cameraHeightM)) * (180 / Math.PI);
      const sky = bandLuminance(profile, horizonDeg + 0.15, horizonDeg + 0.3);
      const ground = bandLuminance(profile, horizonDeg - 0.3, horizonDeg - 0.15);
      expect(Math.abs(sky - ground), `horizon at ${heightM} m`).toBeLessThan(8);
    }
    await page.evaluate(() => window.__openSkies?.camera.unpin());
    await expectClean(page, watch);
  });

  test('wind drifts the aircraft: track differs from heading, ground speed from airspeed', async ({ page }) => {
    const watch = await boot(page);
    await setWeather(page, 'clear');

    // Still air (the tests' default): the aircraft goes where it points.
    await spawnAir(page, 300, 600);
    await advance(page, 6);
    const still = await telemetry(page);
    expect(Math.abs(bearingDiff(still.trackDeg, still.headingDeg))).toBeLessThan(0.5);
    expect(Math.abs(still.groundSpeedMs - still.tasMs)).toBeLessThan(0.5);

    // The clear preset's westerly: about 12 kt at 2 000 ft, 30 degrees off the nose from the left.
    await page.evaluate(() => window.__openSkies?.environment?.setWindEnabled(true));
    await spawnAir(page, 300, 600);
    await advance(page, 12);
    const windy = await telemetry(page);
    const env = await environment(page);
    expect(env.weather.windEnabled).toBe(true);
    expect(env.weather.wind.speedMs).toBeGreaterThan(4);
    expect(Math.abs(bearingDiff(env.weather.wind.fromDeg, 270))).toBeLessThan(25);
    // The flight model flies in the same air mass the weather reports.
    expect(env.weather.modelWindNED).toEqual(env.weather.wind.windNED);
    // Blown to the right of the heading (downwind), slowed by the headwind.
    expect(bearingDiff(windy.trackDeg, windy.headingDeg)).toBeGreaterThan(1.5);
    expect(windy.tasMs - windy.groundSpeedMs).toBeGreaterThan(3);

    // The panel's readout shows it.
    await pressToolbar(page, 'toolbar-time-weather');
    await expect(page.getByTestId('environment-conditions')).toContainText(/Wind\s*\d{3}° at \d+ kt/);

    await expectClean(page, watch);
  });

  test('Time & weather panel: real local time, date, time of day and presets', async ({ page }) => {
    const watch = await boot(page);
    const panel = page.getByTestId('environment-panel');

    await pressToolbar(page, 'toolbar-time-weather');
    await expect(panel).toBeVisible();
    // Local time is the civil time of the zone below; on the open sea that is the nautical zone.
    await expect(page.getByTestId('environment-time-basis')).toContainText(/^\d\d:\d\d local \(nautical zone, UTC−2\)$/);
    await expect(page.getByTestId('environment-time-note')).toContainText('nautical time');
    const zone = await environment(page);
    expect(zone.sky.timeZone).toBe('Etc/GMT+2');
    expect(zone.sky.timeZoneKind).toBe('nautical');
    expect(zone.sky.utcOffsetMinutes).toBe(-120);

    // Real local time: the world clock jumps to now.
    const realTime = page.getByTestId('environment-real-time');
    await expect(realTime).toHaveAttribute('aria-checked', 'false');
    await realTime.click();
    await expect(realTime).toHaveAttribute('aria-checked', 'true');
    const drift = await page.evaluate(() => Math.abs((window.__openSkies?.environment?.sky.timeMs ?? 0) - Date.now()));
    expect(drift).toBeLessThan(5_000);

    // A date and a time of day: real time switches off.
    await page.getByTestId('environment-date').fill('2026-12-21');
    await page.getByTestId('environment-time').fill('390');
    await expect(realTime).toHaveAttribute('aria-checked', 'false');
    await waitFrames(page, 2);
    const chosen = await environment(page);
    expect(chosen.sky.localDate).toBe('2026-12-21');
    expect(Math.abs(chosen.sky.localMinutes - 390)).toBeLessThan(1);
    expect(chosen.sky.iso.startsWith('2026-12-21T08:30')).toBe(true);
    await expect(page.getByTestId('environment-time-basis')).toContainText('06:30 local (nautical zone, UTC−2)');
    // Midwinter at 10 N the sun rises at about 06:16 solar time: a quarter of an hour later it
    // is a few degrees up.
    expect(chosen.sky.sunElevationDeg).toBeGreaterThan(1);
    expect(chosen.sky.sunElevationDeg).toBeLessThan(6);

    // Weather presets from the panel.
    const presets = page.getByTestId('environment-weather');
    for (const id of ['haze', 'overcast', 'scattered', 'clear']) {
      await presets.locator(`[data-value="${id}"]`).click();
      await expect(presets.locator(`[data-value="${id}"]`)).toHaveAttribute('aria-checked', 'true');
      expect((await environment(page)).weather.preset).toBe(id);
    }

    // Escape closes the panel (and does not open the pause menu).
    await presets.locator('[data-value="clear"]').focus();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => window.__openSkies?.state.paused)).toBe(false);

    await expectClean(page, watch);
  });

  test('sound: unlocks on the first click, follows the type, silent when muted or paused', async ({ page }, testInfo) => {
    const watch = await boot(page, { realtime: true });
    const audio = () => environment(page).then((state) => state.audio);

    // Nothing before the player has touched the page (no autoplay warnings).
    expect((await audio()).unlocked).toBe(false);
    expect((await audio()).state).toBe('none');

    const box = page.viewportSize() ?? { width: 800, height: 600 };
    if (testInfo.project.use.hasTouch === true) {
      await page.touchscreen.tap(box.width / 2, box.height * 0.3);
    } else {
      await page.mouse.click(box.width / 2, box.height * 0.3);
    }
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');
    const running = await audio();
    expect(running.unlocked).toBe(true);
    expect(running.voices).toEqual(['engine:piston', 'wind', 'rolling']);
    // The idling engine is audible.
    await expect.poll(async () => (await audio()).level, { timeout: 15_000 }).toBeGreaterThan(0.002);

    // Another type, another engine.
    await page.evaluate(() => window.__openSkies?.setAircraft('a320neo'));
    await expect.poll(async () => (await audio()).voices[0], { timeout: 15_000 }).toBe('engine:turbofan');

    // Paused (the pause menu): silent.
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await audio()).audible, { timeout: 15_000 }).toBe(false);
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('suspended');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');

    // Muted in the settings: silent, and the context is suspended.
    await pressToolbar(page, 'toolbar-settings');
    const dialog = page.getByTestId('settings-dialog');
    await dialog.locator('#settings-tab-audio').click();
    await dialog.getByTestId('settings-audio-muted').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('suspended');
    const muted = await audio();
    expect(muted.muted).toBe(true);
    expect(muted.audible).toBe(false);
    expect(muted.level).toBe(0);
    expect(muted.gate).toBeLessThan(0.01);

    // Unmuted: back.
    await pressToolbar(page, 'toolbar-settings');
    await dialog.locator('#settings-tab-audio').click();
    await dialog.getByTestId('settings-audio-muted').click();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await audio()).state, { timeout: 15_000 }).toBe('running');
    await expect.poll(async () => (await audio()).level, { timeout: 15_000 }).toBeGreaterThan(0.002);

    await expectClean(page, watch);
  });
});
