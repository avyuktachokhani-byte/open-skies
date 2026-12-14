import { expect, type BrowserContext, type Page } from '@playwright/test';

/** A summer afternoon over the Atlantic: daylight at the fixture world and on the US east coast. */
export const DAYTIME = '2026-06-21T16:00:00Z';
export const BOOT_TIMEOUT_MS = 180_000;

/** Hosts the world must never contact: the proprietary services it used to depend on. */
const FORBIDDEN_HOSTS = [
  /(^|\.)googleapis\.com$/,
  /(^|\.)google\.com$/,
  /(^|\.)gstatic\.com$/,
  /(^|\.)cesium\.com$/,
  /(^|\.)virtualearth\.net$/,
  /(^|\.)bing\.com$/,
  /(^|\.)mapbox\.com$/,
  /(^|\.)arcgis\.com$/,
  /(^|\.)arcgisonline\.com$/,
];

export interface Problems {
  consoleErrors: string[];
  pageErrors: string[];
  badResponses: string[];
}

export interface Watch {
  problems: Problems;
  /** Number of requests per host other than the app's own origin. */
  thirdPartyHosts: Map<string, number>;
  /** URLs requested from hosts on the forbidden list. */
  forbiddenRequests: string[];
}

/** Records everything that counts as "an error happened", and every host contacted, from the first byte of the page. */
export function watchPage(page: Page): Watch {
  const watch: Watch = {
    problems: { consoleErrors: [], pageErrors: [], badResponses: [] },
    thirdPartyHosts: new Map(),
    forbiddenRequests: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') {
      watch.problems.consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    watch.problems.pageErrors.push(error.message);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      watch.problems.badResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('requestfailed', (request) => {
    watch.problems.badResponses.push(`${request.failure()?.errorText ?? 'failed'} ${request.url()}`);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return;
    }
    const own = new URL(page.url() === 'about:blank' ? request.url() : page.url()).host;
    if (url.host !== own) {
      watch.thirdPartyHosts.set(url.hostname, (watch.thirdPartyHosts.get(url.hostname) ?? 0) + 1);
    }
    if (FORBIDDEN_HOSTS.some((pattern) => pattern.test(url.hostname))) {
      watch.forbiddenRequests.push(request.url());
    }
  });
  return watch;
}

export async function waitUntilReady(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__openSkies?.ready === true, undefined, { timeout: BOOT_TIMEOUT_MS });
}

/** Waits until the engine has rendered `count` more frames. */
export async function waitFrames(page: Page, count: number): Promise<void> {
  const start = await page.evaluate(() => window.__openSkies?.frameCount ?? 0);
  await page.waitForFunction((target) => (window.__openSkies?.frameCount ?? 0) >= target, start + count, {
    timeout: 60_000,
  });
}

export interface ImageStats {
  width: number;
  height: number;
  /** Fraction of pixels that are clearly not black. */
  litFraction: number;
  /** Number of distinct colours after quantising each channel to 16 levels. */
  distinctColours: number;
}

/** Decodes a PNG screenshot in a blank page (no dependency on an image library) and measures it. */
export async function measureImage(context: BrowserContext, png: Buffer): Promise<ImageStats> {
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

/** The attribution line is on screen, bottom-left, inside the viewport, and nothing is drawn over it. */
export async function expectCreditsVisible(page: Page): Promise<void> {
  const credits = page.getByTestId('credits');
  await expect(credits).toBeVisible();
  const box = await credits.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  if (box === null || viewport === null) {
    return;
  }
  expect(box.width).toBeGreaterThan(40);
  expect(box.height).toBeGreaterThan(8);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeGreaterThan(viewport.height * 0.8);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  // Every link in the line must be the topmost element at its own centre.
  const covered = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="credits"]');
    if (root === null) {
      return ['credits element missing'];
    }
    const hidden: string[] = [];
    for (const link of root.querySelectorAll('a')) {
      const rect = link.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        continue;
      }
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (top === null || !root.contains(top)) {
        hidden.push(link.textContent ?? '');
      }
    }
    return hidden;
  });
  expect(covered).toEqual([]);
}
