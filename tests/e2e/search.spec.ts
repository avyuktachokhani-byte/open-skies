/**
 * Place search, in the offline world. The type-ahead runs in the browser over our own gazetteer
 * (public/data/gazetteer.txt) and never calls the server; Enter (or the Search button) asks
 * GET /api/geocode, which answers coordinates and our own places itself and asks OpenStreetMap
 * Nominatim only for addresses and for queries nothing else matches (server-side, never from
 * the browser). Without the internet the nonsense query still gets its "No places found"
 * message (with a note that address search is unavailable).
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import { geodesicInverse } from '../../src/lib/geo/geodesic';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const NOMINATIM_HOSTS = /nominatim|photon|openstreetmap/i;

interface Traffic {
  geocode: string[];
  nominatim: string[];
}

function watchSearchTraffic(page: Page): Traffic {
  const traffic: Traffic = { geocode: [], nominatim: [] };
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/geocode') {
      traffic.geocode.push(url.searchParams.get('q') ?? '');
    }
    if (NOMINATIM_HOSTS.test(url.hostname)) {
      traffic.nominatim.push(request.url());
    }
  });
  return traffic;
}

async function boot(page: Page, query: string): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  return watch;
}

async function expectClean(page: Page, watch: Watch): Promise<void> {
  expect(watch.problems.consoleErrors).toEqual([]);
  expect(watch.problems.pageErrors).toEqual([]);
  expect(watch.problems.badResponses).toEqual([]);
  expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()]).toEqual([]);
}

/** Presses Enter in the search box and waits for the server's answer. */
async function serverSearch(page: Page, text: string) {
  const input = page.getByTestId('search-input');
  await input.fill(text);
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/geocode');
  await input.press('Enter');
  const response = await answer;
  expect(response.status()).toBe(200);
  return response;
}

test.describe('place search', () => {
  test('main menu: type-ahead is local, Enter asks the server; coordinates, a city and nonsense', async ({ page }) => {
    const watch = await boot(page, 'e2e=1&world=offline&menu=1');
    const traffic = watchSearchTraffic(page);
    await page.getByTestId('menu-next').click();
    const search = page.getByTestId('main-menu').getByTestId('search');
    await expect(search).toBeVisible();
    const input = search.getByTestId('search-input');
    const options = search.getByTestId('search-option');

    // Type-ahead, one key at a time: Paris first, from the browser's own gazetteer.
    await input.pressSequentially('pari', { delay: 60 });
    await expect(options.first()).toContainText('Paris', { timeout: 60_000 });
    await expect(options.first()).toHaveAttribute('data-kind', 'city');
    await expect(search.getByTestId('search-credits')).toContainText('GeoNames');
    await input.fill('');
    await input.pressSequentially('lhr', { delay: 60 });
    await expect(options.first()).toContainText('Heathrow');
    await input.fill('');
    await input.pressSequentially('golden gate', { delay: 40 });
    await expect(options.first()).toContainText('Golden Gate Bridge');
    expect(traffic.geocode).toEqual([]);

    // The clear button empties the box, closes the list and keeps the focus for typing again.
    const clear = search.getByTestId('search-clear');
    await clear.click();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(options).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    await expect(search.getByTestId('search-submit')).toBeDisabled();
    await expect(page.getByTestId('main-menu')).toBeVisible();

    // Coordinates: understood while typing, and by the server.
    await input.fill('48.8584, 2.2945');
    await expect(options.first()).toHaveAttribute('data-kind', 'coordinates');
    await expect(options.first()).toContainText('48.8584° N, 2.2945° E');
    expect(traffic.geocode).toEqual([]);
    const coordinates = await serverSearch(page, '48°51′30″N 2°17′40″E');
    expect(coordinates.headers()['cache-control']).toContain('public');
    const coordinateBody = (await coordinates.json()) as { results: { kind: string; latDeg: number; lonDeg: number }[] };
    expect(coordinateBody.results[0]).toMatchObject({ kind: 'coordinates' });
    expect(coordinateBody.results[0].latDeg).toBeCloseTo(48.8583, 3);
    expect(coordinateBody.results[0].lonDeg).toBeCloseTo(2.2944, 3);
    await expect(options.first()).toHaveAttribute('data-kind', 'coordinates');
    await options.first().click();
    await expect(page.getByTestId('menu-summary')).toContainText('48.8583° N, 2.2944° E');
    await expect(page.getByTestId('menu-next')).toBeEnabled();

    // A city, from the server's larger gazetteer, then chosen as the start location.
    await serverSearch(page, 'Lyon');
    await expect(options.first()).toContainText('Lyon');
    await expect(options.first()).toContainText('France');
    await expect(options.first()).toHaveAttribute('data-kind', 'city');
    await options.first().click();
    await expect(page.getByTestId('menu-summary')).toContainText('Lyon');
    await expect(input).toHaveValue('Lyon');
    const lyon = (await page.evaluate(() => fetch('/api/geocode?q=Lyon').then((r) => r.json()))) as { results: { latDeg: number; lonDeg: number }[] };

    // Nonsense: nothing in the type-ahead, and the server says so.
    await input.fill('qxzvbnmwplk');
    await expect(search.getByTestId('search-status')).toContainText('No match yet');
    await serverSearch(page, 'qxzvbnmwplk');
    await expect(search.getByTestId('search-status')).toContainText('No places found for “qxzvbnmwplk”.');
    await expect(options).toHaveCount(0);

    // Escape in the box clears it and leaves the menu open.
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    // The server was asked exactly once per Enter (and once by this test); Nominatim never by the browser.
    expect(traffic.geocode).toEqual(['48°51′30″N 2°17′40″E', 'Lyon', 'Lyon', 'qxzvbnmwplk']);
    expect(traffic.nominatim).toEqual([]);

    // Fly from the menu: 3 km out from Lyon, 600 m up, heading for it.
    await page.getByTestId('menu-next').click();
    await page.getByTestId('menu-fly').click();
    await expect(page.getByTestId('main-menu')).toBeHidden();
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
    const t = await page.evaluate(() => window.__openSkies?.telemetry);
    const toLyon = geodesicInverse(t?.latDeg ?? 0, t?.lonDeg ?? 0, lyon.results[0].latDeg, lyon.results[0].lonDeg);
    expect(toLyon.distanceM).toBeGreaterThan(2_900);
    expect(toLyon.distanceM).toBeLessThan(3_100);
    expect(t?.aglM ?? 0).toBeGreaterThan(540);
    expect(t?.aglM ?? 0).toBeLessThan(700);
    expect(Math.abs((((t?.headingDeg ?? 0) - toLyon.initialBearingDeg + 540) % 360) - 180)).toBeLessThan(2);
    await expectClean(page, watch);
  });

  test('in flight: the teleport dialog searches and flies 3 km out, 600 m up, heading for the place', async ({ page }) => {
    const watch = await boot(page, 'e2e=1&world=offline');
    const traffic = watchSearchTraffic(page);
    await page.keyboard.press('t');
    const dialog = page.getByTestId('teleport-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('search-input')).toBeFocused();
    expect((await page.evaluate(() => window.__openSkies?.state))?.paused).toBe(true);

    await dialog.getByTestId('search-input').pressSequentially('zuri', { delay: 60 });
    await expect(dialog.getByTestId('search-option').first()).toContainText('Zürich', { timeout: 60_000 });
    expect(traffic.geocode).toEqual([]);
    await dialog.getByTestId('search-input').press('ArrowDown');
    await dialog.getByTestId('search-input').press('Enter');
    await expect(dialog).toBeHidden();
    await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });

    const t = await page.evaluate(() => window.__openSkies?.telemetry);
    expect(t).toBeDefined();
    const zurich = { latDeg: 47.36667, lonDeg: 8.55 };
    const toTarget = geodesicInverse(t?.latDeg ?? 0, t?.lonDeg ?? 0, zurich.latDeg, zurich.lonDeg);
    expect(toTarget.distanceM).toBeGreaterThan(2_900);
    expect(toTarget.distanceM).toBeLessThan(3_100);
    expect(t?.aglM ?? 0).toBeGreaterThan(560);
    expect(t?.aglM ?? 0).toBeLessThan(700);
    expect(Math.abs((((t?.headingDeg ?? 0) - toTarget.initialBearingDeg + 540) % 360) - 180)).toBeLessThan(2);
    expect((await page.evaluate(() => window.__openSkies?.state))?.paused).toBe(false);
    await expect(page.getByTestId('hud-place-name')).toContainText('Zürich', { timeout: 30_000 });
    expect(traffic.geocode).toEqual([]);
    expect(traffic.nominatim).toEqual([]);
    await expectClean(page, watch);
  });
});
