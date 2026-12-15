/**
 * Graceful failure, with the real failing thing rather than a stand-in where that is possible:
 *
 *  - WebGL unavailable: a browser started with 3D graphics switched off (--disable-3d-apis);
 *  - Redis missing: the real room server in its deployed configuration without a database
 *    (VERCEL=1, no REDIS_URL / KV_URL), so the refusal comes from the server's own code path;
 *    multiplayer says so plainly and solo flight carries on;
 *  - lost connection: two players in a room on a room server backed by a real Redis; the server
 *    process is killed mid-session, the banner appears after two seconds, the server is started
 *    again and both players are back in the same seats without doing anything.
 *
 * (Scenery hosts unreachable: boot.spec.ts "failover". Search with no results: search.spec.ts.)
 *
 * The room servers here are private to each test (their own ports, their own Redis). The page
 * reaches them because an init script points the game's WebSocket (NEXT_PUBLIC_WS_URL, the
 * shared test server) at the test's server instead; Next's own hot-reload socket is left alone.
 * These tests start local processes, so they do not run against a deployment
 * (PLAYWRIGHT_BASE_URL).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fixturePointDeg } from '../../src/engine/world/fixture';
import { DAYTIME, waitUntilReady, watchPage, type Watch } from './helpers';

const START = fixturePointDeg(-6000, -3000);

/** What the browser itself prints when a WebSocket cannot connect; page code cannot silence it. */
const REFUSED_SOCKET = /^WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/api\/ws' failed/;

interface Recorded {
  /** [event, Date.now()] for the game's sockets ('open' / 'close') and the reconnect banner. */
  log: [string, number][];
}

declare global {
  interface Window {
    __acceptance?: Recorded;
  }
}

/* ------------------------------------------------------------------------------------------ *
 * Local processes
 * ------------------------------------------------------------------------------------------ */

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address !== null ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

async function until(what: string, timeoutMs: number, check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`timed out waiting for ${what}`);
}

class LocalProcess {
  private readonly stderr: string[] = [];
  private readonly exited: Promise<void>;

  constructor(
    readonly name: string,
    private readonly child: ChildProcess,
  ) {
    child.stderr?.on('data', (chunk: Buffer) => this.stderr.push(chunk.toString()));
    this.exited = new Promise((resolve) => child.once('exit', () => resolve()));
  }

  get errorOutput(): string {
    return this.stderr.join('');
  }

  /** Ends the process at once, the way a crashed or recycled server instance goes. */
  async kill(): Promise<void> {
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.kill('SIGKILL');
    }
    await this.exited;
  }
}

/** Environment for a child process: the test runner's, minus anything that picks a room store. */
function childEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.REDIS_URL;
  delete env.KV_URL;
  delete env.VERCEL;
  return { ...env, ...extra };
}

async function startRedis(port: number): Promise<LocalProcess> {
  const child = spawn('redis-server', ['--port', String(port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const redis = new LocalProcess('redis', child);
  await until('redis', 30_000, () => redisPing(port));
  return redis;
}

function redisPing(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.setTimeout(1_000);
    socket.once('connect', () => socket.write('PING\r\n'));
    socket.once('data', (data) => {
      resolve(data.toString().startsWith('+PONG'));
      socket.destroy();
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      resolve(false);
      socket.destroy();
    });
  });
}

/** The repository's standalone room server (scripts/dev-ws-server.ts), the RoomHub the Vercel route runs. */
async function startRoomServer(port: number, env: Record<string, string>): Promise<LocalProcess> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/dev-ws-server.ts'], {
    cwd: process.cwd(),
    env: childEnv({ OPEN_SKIES_WS_PORT: String(port), OPEN_SKIES_WS_HOST: '127.0.0.1', ...env }),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const server = new LocalProcess('room server', child);
  await until(`room server on ${port}`, 60_000, async () => (await fetch(`http://127.0.0.1:${port}/healthz`)).status === 200);
  return server;
}

async function health(port: number): Promise<Record<string, unknown>> {
  return (await (await fetch(`http://127.0.0.1:${port}/healthz`)).json()) as Record<string, unknown>;
}

/* ------------------------------------------------------------------------------------------ *
 * Pages
 * ------------------------------------------------------------------------------------------ */

/**
 * A browser context like the project's, whose game socket goes to the room server on `port`,
 * and which records socket opens and closes with their times.
 */
async function newContext(browser: Browser, port: number): Promise<BrowserContext> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
  });
  await context.addInitScript((target) => {
    const record: Recorded = { log: [] };
    window.__acceptance = record;
    const Native = window.WebSocket;
    class ToTestServer extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        const original = new URL(String(url), window.location.href);
        const game = !original.pathname.startsWith('/_next');
        super(game ? `ws://127.0.0.1:${target}/api/ws` : original.href, protocols);
        if (game) {
          this.addEventListener('open', () => record.log.push(['open', Date.now()]));
          this.addEventListener('close', () => record.log.push(['close', Date.now()]));
        }
      }
    }
    window.WebSocket = ToTestServer;
  }, port);
  return context;
}

async function boot(page: Page, query = ''): Promise<void> {
  await page.goto(`/?e2e=1&world=fixture${query}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
}

async function spawnInAir(page: Page): Promise<void> {
  await page.evaluate((start) => window.__openSkies?.spawn({ ...start, headingDeg: 270, mode: 'air', aglM: 400 }), START);
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
}

/** A toolbar button: on the bar on a wide screen, perhaps under "More" on a phone. */
async function pressToolbar(page: Page, id: string): Promise<void> {
  const button = page.getByTestId(`toolbar-${id}`);
  if ((await button.count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await button.click();
}

/** Records, with the time, each appearance and disappearance of the reconnect banner. */
async function watchBanner(page: Page): Promise<void> {
  await page.evaluate(() => {
    const record = window.__acceptance;
    if (record === undefined) {
      throw new Error('init script missing');
    }
    let shown = false;
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="mp-connection-banner"]') !== null;
      if (now !== shown) {
        shown = now;
        record.log.push([now ? 'banner-on' : 'banner-off', Date.now()]);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

function recorded(page: Page): Promise<[string, number][]> {
  return page.evaluate(() => window.__acceptance?.log ?? []);
}

function expectClean(watch: Watch, who: string, allowed: RegExp[] = []): void {
  const unexpected = watch.problems.consoleErrors.filter((text) => !allowed.some((pattern) => pattern.test(text)));
  expect(unexpected, `${who}: console errors`).toEqual([]);
  expect(watch.problems.pageErrors, `${who}: page errors`).toEqual([]);
  expect([...watch.thirdPartyHosts.keys()].filter((host) => host !== '127.0.0.1'), `${who}: other hosts`).toEqual([]);
}

test.skip(process.env.PLAYWRIGHT_BASE_URL !== undefined, 'Starts local servers; not for a deployment.');

test.describe('graceful failure', () => {
  test('WebGL unavailable: a plain explanation instead of the game, and no errors', async ({ playwright }, info) => {
    const use = info.project.use;
    // A real browser with 3D graphics switched off, as on a machine where WebGL is blocked.
    const browser = await playwright.chromium.launch({ args: ['--disable-3d-apis'] });
    try {
      const context = await browser.newContext({
        baseURL: use.baseURL,
        viewport: use.viewport,
        deviceScaleFactor: use.deviceScaleFactor,
        isMobile: use.isMobile,
        hasTouch: use.hasTouch,
      });
      const page = await context.newPage();
      const watch = watchPage(page);
      await page.goto('/?e2e=1&world=fixture');
      expect(
        await page.evaluate(() => document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl')),
      ).toBeNull();

      const card = page.getByTestId('webgl-unavailable');
      await expect(card).toBeVisible({ timeout: 60_000 });
      await expect(card).toHaveAttribute('role', 'alert');
      await expect(card.getByRole('heading', { level: 1 })).toHaveText('3D graphics are not available');
      await expect(card).toContainText('hardware acceleration');
      await expect(card).toContainText('try another browser or another device');
      expect((await card.innerText()).toLowerCase()).not.toMatch(/key|token|google|cesium|undefined|null/);
      // The whole card fits on the screen (phones included) and nothing else is drawn.
      const box = await card.getByRole('button', { name: 'Check again' }).boundingBox();
      expect(box).not.toBeNull();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual((use.viewport?.height ?? 0) + 1);
      expect(await page.locator('canvas').count()).toBe(0);
      await page.screenshot({ path: info.outputPath('webgl-unavailable.png') });

      // "Check again" looks again and, with WebGL still off, keeps the explanation up.
      await card.getByRole('button', { name: 'Check again' }).click();
      await expect(card).toBeVisible();
      await page.waitForTimeout(1_000);
      await expect(card).toBeVisible();
      expect(await page.locator('canvas').count()).toBe(0);

      expectClean(watch, 'page');
      expect(watch.problems.badResponses).toEqual([]);
    } finally {
      await browser.close();
    }
  });

  test('Redis missing: multiplayer says it is unavailable, solo flight carries on', async ({ browser }) => {
    test.setTimeout(360_000);
    const port = await freePort();
    // The deployed configuration without a database: VERCEL set, no REDIS_URL / KV_URL.
    const server = await startRoomServer(port, { VERCEL: '1' });
    const context = await newContext(browser, port);
    try {
      expect(await health(port)).toMatchObject({ ok: false, code: 'no-redis' });
      const page = await context.newPage();
      const watch = watchPage(page);
      // The rooms list comes from the same server (in a deployment both live on one origin).
      await page.route('**/api/rooms', (route) => route.continue({ url: `http://127.0.0.1:${port}/api/rooms` }));
      await boot(page);
      await spawnInAir(page);

      await pressToolbar(page, 'rooms');
      await expect(page.getByTestId('main-menu')).toHaveAttribute('data-step', 'session');
      await page.getByTestId('room-nickname').fill('Solo');
      const error = page.getByTestId('room-error');

      // Create: the server refuses, and the player is told in plain words.
      await page.getByRole('tab', { name: 'Create' }).click();
      await page.getByTestId('room-create').click();
      await expect(error).toHaveAttribute('data-code', 'no-redis', { timeout: 30_000 });
      await expect(error).toHaveText(/Multiplayer isn't available on this server\./);
      await error.getByRole('button', { name: 'OK' }).click();
      await expect(error).toHaveCount(0);

      // Join by code: the same.
      await page.getByRole('tab', { name: 'Join' }).click();
      await page.getByTestId('room-code').fill('ABC234');
      await page.getByTestId('room-join').click();
      await expect(error).toHaveAttribute('data-code', 'no-redis', { timeout: 30_000 });
      await expect(error).toHaveText(/Multiplayer isn't available on this server\./);
      await error.getByRole('button', { name: 'OK' }).click();

      // The public list: the same sentence, not a spinner or an empty list.
      await page.getByRole('tab', { name: 'Public rooms' }).click();
      await expect(page.getByTestId('rooms-error')).toHaveText("Multiplayer isn't available on this server.", { timeout: 30_000 });
      await page.screenshot({ path: test.info().outputPath('no-redis.png') });

      // Back to the flight: solo, flying, no connection banner, nothing left half-connected.
      await page.getByTestId('menu-close').click();
      await expect(page.getByTestId('main-menu')).toHaveCount(0);
      await expect(page.getByTestId('hud')).toBeVisible();
      await expect(page.getByTestId('mp-connection-banner')).toHaveCount(0);
      expect(await page.evaluate(() => window.__openSkies?.multiplayer?.status)).not.toBe('online');
      expect(await page.evaluate(() => window.__openSkies?.multiplayer?.room ?? null)).toBeNull();
      const state = await page.evaluate(() => window.__openSkies?.state);
      expect(state?.paused).toBe(false);
      await page.evaluate(() => window.__openSkies?.setRealtime(false));
      const before = await page.evaluate(() => window.__openSkies?.telemetry);
      await page.evaluate(() => window.__openSkies?.advance(10));
      const after = await page.evaluate(() => window.__openSkies?.telemetry);
      const movedM = Math.hypot(
        ((after?.latDeg ?? 0) - (before?.latDeg ?? 0)) * 110_575,
        ((after?.lonDeg ?? 0) - (before?.lonDeg ?? 0)) * 111_320 * Math.cos((START.latDeg * Math.PI) / 180),
      );
      expect(movedM).toBeGreaterThan(300);
      expect(after?.onGround).toBe(false);
      expect(await page.evaluate(() => window.__openSkies?.state.crashCount)).toBe(0);
      expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
      // The browser prints its own line for the 503 answer of the rooms list; nothing else.
      expectClean(watch, 'page', [/^Failed to load resource: the server responded with a status of 503/]);
      expect(watch.problems.badResponses.every((line) => line.startsWith('503 ') && line.endsWith('/api/rooms'))).toBe(true);
    } finally {
      await context.close();
      await server.kill();
    }
  });

  test('lost connection: the room server dies, the banner shows after 2 s, both players are back by themselves', async ({
    browser,
  }) => {
    test.setTimeout(900_000);
    const redisPort = await freePort();
    const port = await freePort();
    const redis = await startRedis(redisPort);
    const roomServerEnv = { REDIS_URL: `redis://127.0.0.1:${redisPort}` };
    let server = await startRoomServer(port, roomServerEnv);
    const contexts: BrowserContext[] = [];
    try {
      expect(await health(port)).toMatchObject({ ok: true, store: 'redis' });
      const alice = await (async () => {
        const context = await newContext(browser, port);
        contexts.push(context);
        const page = await context.newPage();
        return { page, watch: watchPage(page) };
      })();
      const bob = await (async () => {
        const context = await newContext(browser, port);
        contexts.push(context);
        const page = await context.newPage();
        return { page, watch: watchPage(page) };
      })();
      const a = alice.page;
      const b = bob.page;

      // Alice creates a room in flight; Bob opens her link and joins.
      await boot(a);
      await spawnInAir(a);
      await pressToolbar(a, 'rooms');
      await a.getByTestId('room-nickname').fill('Alice');
      await a.getByRole('tab', { name: 'Create' }).click();
      await a.getByTestId('room-create').click();
      await expect(a.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
      const code = (await a.getByTestId('room-code-display').textContent())?.trim() ?? '';
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      await a.getByTestId('room-fly').click();
      await expect(a.getByTestId('main-menu')).toHaveCount(0);

      await boot(b, `&room=${code}`);
      await expect(b.getByTestId('room-code')).toHaveValue(code, { timeout: 30_000 });
      await b.getByTestId('room-nickname').fill('Bob');
      await b.getByTestId('room-join').click();
      await expect(b.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
      await b.getByTestId('room-fly-to-friend').click();
      await expect(b.getByTestId('main-menu')).toHaveCount(0);

      const ids: Record<'a' | 'b', string> = { a: '', b: '' };
      for (const [key, page] of [
        ['a', a],
        ['b', b],
      ] as const) {
        await page.waitForFunction(() => window.__openSkies?.multiplayer?.remotes.length === 1, undefined, { timeout: 60_000 });
        ids[key] = (await page.evaluate(() => window.__openSkies?.multiplayer?.room?.you)) ?? '';
        expect(ids[key]).not.toBe('');
        await watchBanner(page);
      }
      expect(await health(port)).toMatchObject({ connections: 2 });

      // The server process dies (SIGKILL: no goodbye, no migrate advisory).
      await server.kill();
      const killedAt = Date.now();
      for (const page of [a, b]) {
        const banner = page.getByTestId('mp-connection-banner');
        await expect(banner).toBeVisible({ timeout: 30_000 });
        await expect(banner).toHaveText(/Connection to the room lost\. Reconnecting…|Cannot reach the multiplayer server\. Still trying…/);
      }
      for (const page of [a, b]) {
        const log = await recorded(page);
        const closedAt = log.filter(([event, at]) => event === 'close' && at >= killedAt - 1_000).map(([, at]) => at)[0];
        const bannerAt = log.find(([event]) => event === 'banner-on')?.[1];
        expect(closedAt, JSON.stringify(log)).toBeDefined();
        expect(bannerAt, JSON.stringify(log)).toBeDefined();
        const delayMs = (bannerAt ?? 0) - (closedAt ?? 0);
        // Two seconds by design; the upper bound allows for a slow software-rendered frame.
        expect(delayMs, JSON.stringify(log)).toBeGreaterThanOrEqual(1_900);
        expect(delayMs, JSON.stringify(log)).toBeLessThan(5_000);
        // Still in the room as far as the player can tell: nothing says otherwise.
        await expect(page.getByText('You are no longer in the room')).toHaveCount(0);
      }
      await a.screenshot({ path: test.info().outputPath('connection-lost-a.png') });

      // A few seconds later the server is back (same Redis, as another instance would be).
      while (Date.now() - killedAt < 6_000) {
        await a.waitForTimeout(250);
      }
      server = await startRoomServer(port, roomServerEnv);
      const restartedAt = Date.now();
      for (const [key, page] of [
        ['a', a],
        ['b', b],
      ] as const) {
        await page.waitForFunction(() => window.__openSkies?.multiplayer?.status === 'online', undefined, { timeout: 60_000 });
        await expect(page.getByTestId('mp-connection-banner')).toHaveCount(0, { timeout: 30_000 });
        // The same room and the same seat: resumed, not rejoined.
        const room = await page.evaluate(() => window.__openSkies?.multiplayer?.room);
        expect(room?.code).toBe(code);
        expect(room?.you).toBe(ids[key]);
        await page.waitForFunction(() => window.__openSkies?.multiplayer?.remotes.length === 1, undefined, { timeout: 60_000 });
        const other = key === 'a' ? ids.b : ids.a;
        expect(await page.evaluate(() => window.__openSkies?.multiplayer?.remotes.map((r) => r.id))).toEqual([other]);
        const roster = await page.evaluate(() => window.__openSkies?.multiplayer?.rosterLog ?? []);
        expect(roster.filter((entry) => entry.startsWith('left:')), JSON.stringify(roster)).toEqual([]);
        await expect(page.getByText('You are no longer in the room')).toHaveCount(0);
        await expect(page.getByText(/left the room/)).toHaveCount(0);
      }
      console.log(`back online ${((Date.now() - restartedAt) / 1000).toFixed(1)} s after the restart`);
      expect(await health(port)).toMatchObject({ ok: true, connections: 2 });

      // States flow again: Bob sees Alice move.
      const first = (await b.evaluate(() => window.__openSkies?.multiplayer?.remotes[0])) ?? null;
      await b.waitForFunction(
        (from) => {
          const now = window.__openSkies?.multiplayer?.remotes[0];
          return now !== undefined && from !== null && Math.abs(now.latDeg - from.latDeg) + Math.abs(now.lonDeg - from.lonDeg) > 2e-4;
        },
        first === null ? null : { latDeg: first.latDeg, lonDeg: first.lonDeg },
        { timeout: 60_000 },
      );

      for (const [who, player] of [
        ['Alice', alice],
        ['Bob', bob],
      ] as const) {
        expect(await player.page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
        // While the server was down each reconnect attempt was refused; the browser logs that itself.
        expectClean(player.watch, who, [REFUSED_SOCKET]);
      }
    } finally {
      for (const context of contexts) {
        await context.close();
      }
      await server.kill();
      await redis.kill();
    }
  });
});
