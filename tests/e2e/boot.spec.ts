import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

interface FixturePoint {
  latDeg: number;
  lonDeg: number;
  heightM: number;
}

interface Fixture {
  centre: { latDeg: number; lonDeg: number };
  building: FixturePoint & { sizeM: number };
  hill: FixturePoint & { radiusM: number };
  flat: FixturePoint;
  outside: FixturePoint;
}

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), 'public/e2e/fixture.json'), 'utf8')) as Fixture;

/** A summer afternoon over the Atlantic and the US east coast: daylight at both test locations. */
const DAYTIME = '2026-06-21T16:00:00Z';
const BOOT_TIMEOUT_MS = 180_000;

interface Problems {
  consoleErrors: string[];
  pageErrors: string[];
  badResponses: string[];
}

/** Records everything that counts as "an error happened" from the first byte of the page. */
function watchForProblems(page: Page): Problems {
  const problems: Problems = { consoleErrors: [], pageErrors: [], badResponses: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') {
      problems.consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    problems.pageErrors.push(error.message);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      problems.badResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('requestfailed', (request) => {
    problems.badResponses.push(`${request.failure()?.errorText ?? 'failed'} ${request.url()}`);
  });
  return problems;
}

async function waitUntilReady(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__openSkies?.ready === true, undefined, { timeout: BOOT_TIMEOUT_MS });
}

/** Waits until the engine has rendered `count` more frames. */
async function waitFrames(page: Page, count: number): Promise<void> {
  const start = await page.evaluate(() => window.__openSkies?.frameCount ?? 0);
  await page.waitForFunction((target) => (window.__openSkies?.frameCount ?? 0) >= target, start + count, {
    timeout: 60_000,
  });
}

interface ImageStats {
  width: number;
  height: number;
  /** Fraction of pixels that are clearly not black. */
  litFraction: number;
  /** Number of distinct colours after quantising each channel to 16 levels. */
  distinctColours: number;
}

/** Decodes a PNG screenshot in a blank page (no dependency on an image library) and measures it. */
async function measureImage(context: BrowserContext, png: Buffer): Promise<ImageStats> {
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
      let lit = 0;
      const colours = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (Math.max(r, g, b) > 32) {
          lit += 1;
        }
        colours.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      }
      return {
        width: bitmap.width,
        height: bitmap.height,
        litFraction: lit / (data.length / 4),
        distinctColours: colours.size,
      };
    }, png.toString('base64'));
  } finally {
    await page.close();
  }
}

/** Degrees of longitude for a distance east at a latitude (WGS84). */
function eastMetresToLonDeg(latDeg: number, metres: number): number {
  const lat = (latDeg * Math.PI) / 180;
  const primeVertical = 6378137 / Math.sqrt(1 - 6.69437999014e-3 * Math.sin(lat) ** 2);
  return (metres / (primeVertical * Math.cos(lat))) * (180 / Math.PI);
}

test.describe('boot', () => {
  test('boots to a rendered globe in offline mode, explains the missing keys, and logs no errors', async ({
    page,
    context,
  }) => {
    const problems = watchForProblems(page);
    await page.goto('/?e2e=1&world=offline');

    // The loading screen is up, with a progress bar, before the world is ready.
    await expect(page.getByTestId('loading-overlay')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Loading progress' })).toBeAttached();

    await waitUntilReady(page);
    expect(await page.evaluate(() => window.__openSkies?.worldMode)).toBe('offline');
    await expect(page.getByTestId('loading-overlay')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('loading-overlay')).toBeHidden();

    // One engine, one canvas (React StrictMode mounts twice in development; the first must be gone).
    await expect(page.locator('canvas')).toHaveCount(1);

    // The banner says, in words, that photorealistic scenery is off and what the player is seeing instead.
    const banner = page.getByTestId('scenery-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Photorealistic scenery is off');
    await expect(banner).toContainText('offline globe');

    // Data attribution is on screen, bottom-left, and nothing is drawn over it.
    const credits = page.getByTestId('credits');
    await expect(credits).toBeVisible();
    const creditsBox = await credits.boundingBox();
    const viewport = page.viewportSize();
    expect(creditsBox).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (creditsBox !== null && viewport !== null) {
      expect(creditsBox.x).toBeLessThan(viewport.width / 4);
      expect(creditsBox.y + creditsBox.height).toBeGreaterThan(viewport.height * 0.85);
      expect(creditsBox.y + creditsBox.height).toBeLessThanOrEqual(viewport.height + 1);
      const uncovered = await page.evaluate(
        ({ x, y }) => {
          const top = document.elementFromPoint(x, y);
          return top !== null && top.closest('[data-testid="credits"]') !== null;
        },
        { x: creditsBox.x + creditsBox.width / 2, y: creditsBox.y + creditsBox.height / 2 },
      );
      expect(uncovered).toBe(true);
    }

    // The simulation clock runs and frames keep coming.
    const before = await page.evaluate(() => ({
      frames: window.__openSkies?.frameCount ?? 0,
      simTime: window.__openSkies?.simTime ?? 0,
    }));
    await waitFrames(page, 5);
    const after = await page.evaluate(() => ({
      frames: window.__openSkies?.frameCount ?? 0,
      simTime: window.__openSkies?.simTime ?? 0,
    }));
    expect(after.frames).toBeGreaterThan(before.frames);
    expect(after.simTime).toBeGreaterThan(before.simTime);

    // Daylight, then look at the actual pixels: a real picture, not a black or single-colour canvas.
    await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
    await waitFrames(page, 4);
    const stats = await measureImage(context, await page.screenshot());
    expect(stats.litFraction).toBeGreaterThan(0.6);
    expect(stats.distinctColours).toBeGreaterThan(40);

    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
    expect(problems).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });

  test('the scenery notice can be put away, stays away after a reload, and can be brought back', async ({ page }) => {
    const problems = watchForProblems(page);
    await page.goto('/?e2e=1&world=offline');
    await waitUntilReady(page);

    await expect(page.getByTestId('scenery-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Hide scenery notice' }).click();
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);
    const chip = page.getByTestId('scenery-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('offline globe');

    await page.reload();
    await waitUntilReady(page);
    await expect(page.getByTestId('scenery-chip')).toBeVisible();
    await expect(page.getByTestId('scenery-banner')).toHaveCount(0);

    await page.getByTestId('scenery-chip').click();
    await expect(page.getByTestId('scenery-banner')).toBeVisible();
    expect(problems).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });

  test('says so in plain language when the browser has no WebGL', async ({ page }) => {
    const problems = watchForProblems(page);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(
        this: HTMLCanvasElement,
        kind: string,
        ...rest: unknown[]
      ) {
        if (kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') {
          return null;
        }
        return Reflect.apply(original, this, [kind, ...rest]) as RenderingContext | null;
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.goto('/?e2e=1');

    const message = page.getByTestId('webgl-unavailable');
    await expect(message).toBeVisible({ timeout: 60_000 });
    await expect(message).toContainText('3D graphics are not available');
    await expect(message).toContainText('hardware acceleration');
    await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();

    // The engine never started: no canvas, no loading screen stuck forever, no crash.
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.getByTestId('loading-overlay')).toHaveCount(0);
    expect(await page.evaluate(() => window.__openSkies)).toBeUndefined();
    expect(problems).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });

  test('recovers from a lost graphics context: explains it, and "Try again" restarts the world', async ({ page }) => {
    const problems = watchForProblems(page);
    await page.goto('/?e2e=1&world=offline');
    await waitUntilReady(page);

    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
      const extension = gl?.getExtension('WEBGL_lose_context');
      if (!extension) {
        throw new Error('WEBGL_lose_context is unavailable');
      }
      extension.loseContext();
    });

    const fatal = page.getByTestId('fatal-error');
    await expect(fatal).toBeVisible();
    await expect(fatal).toContainText('The browser took the 3D graphics away from this page');
    // A real fault is logged once, as the cause and not as a renderer stack trace.
    expect(problems.pageErrors).toEqual([]);
    expect(problems.consoleErrors).toHaveLength(1);
    expect(problems.consoleErrors[0]).toContain('The browser took the 3D graphics away from this page');

    await page.getByRole('button', { name: 'Try again' }).click();
    await waitUntilReady(page);
    await expect(page.getByTestId('fatal-error')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(1);
    await waitFrames(page, 3);
    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
    expect(problems.consoleErrors).toHaveLength(1);
    expect(problems.badResponses).toEqual([]);
  });

  test('does not expose the test hook or honour test switches without ?e2e=1', async ({ page }) => {
    await page.goto('/?e2eTileset=1&world=google');
    await expect(page.getByTestId('loading-overlay')).toHaveAttribute('data-ready', 'true', { timeout: BOOT_TIMEOUT_MS });
    expect(await page.evaluate(() => typeof window.__openSkies)).toBe('undefined');
    const requested = await page.evaluate(() =>
      performance.getEntriesByType('resource').some((entry) => entry.name.includes('/e2e/')),
    );
    expect(requested).toBe(false);
  });
});

test.describe('ground queries against the generated collision fixture', () => {
  test('heights, downward rays and ground planes match the fixture geometry', async ({ page }) => {
    const problems = watchForProblems(page);
    // Fixed low quality keeps software-rendered CI fast; it goes through the real settings storage.
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'open-skies.settings',
        JSON.stringify({ version: 1, settings: { graphicsQuality: 'low', sceneryBannerDismissed: true } }),
      );
    });
    await page.goto('/?e2e=1&world=offline&e2eTileset=1');
    await waitUntilReady(page);

    // Ground queries only see scenery that is on screen: look at the whole patch from the south.
    await page.evaluate(
      ({ view, iso }) => {
        window.__openSkies?.setTime(iso);
        window.__openSkies?.camera.pin(view);
      },
      {
        iso: DAYTIME,
        view: {
          latDeg: fixture.centre.latDeg - 0.05,
          lonDeg: fixture.centre.lonDeg,
          heightM: 2500,
          headingDeg: 0,
          pitchDeg: -22,
        },
      },
    );
    await page.waitForFunction(
      ({ latDeg, lonDeg }) => (window.__openSkies?.ground.sampleHeight(latDeg, lonDeg) ?? 0) > 1,
      { latDeg: fixture.building.latDeg, lonDeg: fixture.building.lonDeg },
      { timeout: 120_000 },
    );

    const hillside = {
      latDeg: fixture.hill.latDeg,
      lonDeg: fixture.hill.lonDeg - eastMetresToLonDeg(fixture.hill.latDeg, fixture.hill.radiusM / 2),
    };

    const result = await page.evaluate(
      ({ points, slope }) => {
        const ground = window.__openSkies?.ground;
        if (ground === undefined) {
          throw new Error('test hook missing');
        }
        const at = (point: { latDeg: number; lonDeg: number }) => ({
          height: ground.sampleHeight(point.latDeg, point.lonDeg),
          rayFrom500: ground.raycastDown(point.latDeg, point.lonDeg, 500),
        });
        return {
          building: at(points.building),
          hill: at(points.hill),
          flat: at(points.flat),
          outside: at(points.outside),
          roofPlane: ground.plane(points.building.latDeg, points.building.lonDeg, 5),
          flatPlane: ground.plane(points.flat.latDeg, points.flat.lonDeg, 5),
          hillsidePlane: ground.plane(slope.latDeg, slope.lonDeg, 5),
          hillsideHeight: ground.sampleHeight(slope.latDeg, slope.lonDeg),
          rayBelowRoof: ground.raycastDown(points.building.latDeg, points.building.lonDeg, 30),
        };
      },
      { points: fixture, slope: hillside },
    );

    // sampleHeight: 60 m roof, 300 m summit, 0 m on the flat part of the patch and on the bare globe.
    expect(result.building.height).toBeCloseTo(fixture.building.heightM, 1);
    expect(Math.abs((result.hill.height ?? Number.NaN) - fixture.hill.heightM)).toBeLessThan(1);
    expect(result.flat.height).toBeCloseTo(0, 1);
    expect(result.outside.height).toBeCloseTo(0, 3);

    // A ray straight down from 500 m hits after (500 - surface height) metres.
    expect(result.building.rayFrom500).toBeCloseTo(500 - fixture.building.heightM, 1);
    expect(Math.abs((result.hill.rayFrom500 ?? Number.NaN) - (500 - fixture.hill.heightM))).toBeLessThan(1);
    expect(result.flat.rayFrom500).toBeCloseTo(500, 1);
    expect(result.outside.rayFrom500).toBeCloseTo(500, 1);

    // Surfaces are one-sided: a ray that starts inside the building misses the roof and lands on the ground.
    expect(result.rayBelowRoof).toBeCloseTo(30, 1);

    // Ground planes: level on the roof and on the flat, steep and facing west half way up the hill.
    expect(result.roofPlane?.heightM).toBeCloseTo(fixture.building.heightM, 1);
    expect(Math.abs(result.roofPlane?.slopeNorth ?? Number.NaN)).toBeLessThan(0.01);
    expect(Math.abs(result.roofPlane?.slopeEast ?? Number.NaN)).toBeLessThan(0.01);
    expect(result.flatPlane?.heightM).toBeCloseTo(0, 1);
    expect(Math.abs(result.flatPlane?.slopeEast ?? Number.NaN)).toBeLessThan(0.01);

    // The hill is a cosine bump: half way out, height is half the summit and the slope is
    // (summit / 2) * pi / radius, rising towards the summit (east of the sample point).
    const expectedSlope = ((fixture.hill.heightM / 2) * Math.PI) / fixture.hill.radiusM;
    expect(Math.abs((result.hillsideHeight ?? Number.NaN) - fixture.hill.heightM / 2)).toBeLessThan(3);
    expect(Math.abs((result.hillsidePlane?.heightM ?? Number.NaN) - (result.hillsideHeight ?? 0))).toBeLessThan(1);
    expect(Math.abs((result.hillsidePlane?.slopeEast ?? Number.NaN) - expectedSlope)).toBeLessThan(0.1);
    expect(Math.abs(result.hillsidePlane?.slopeNorth ?? Number.NaN)).toBeLessThan(0.1);

    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
    expect(problems).toEqual({ consoleErrors: [], pageErrors: [], badResponses: [] });
  });
});
