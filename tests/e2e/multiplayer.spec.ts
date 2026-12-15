/**
 * Multiplayer, end to end, with two players (two browser contexts) in one room on the local
 * WebSocket dev server that playwright.config.ts starts with its test hooks: A creates a room,
 * B opens A's share link, sees the room in the public list and joins by code; each sees the
 * other in the player list and sees the other's aircraft move (on screen, with its name tag, and
 * on the world map); chat both ways without the keys flying the aircraft; the host's "Everyone
 * go to…" moves B; "Fly to" puts B behind A; A's change of aircraft reaches B; a dropped connection (the server terminates B's
 * socket) is resumed without either player noticing; A leaves and B sees it and becomes host.
 * A second test checks the messages for a bad nickname or code and for each refusal.
 *
 * The Next dev server must have NEXT_PUBLIC_WS_URL pointing at that WebSocket server (the
 * config sets it when it starts the server itself).
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fixturePointDeg } from '../../src/engine/world/fixture';
import { geodesicInverse } from '../../src/lib/geo/geodesic';
import { CloseCode, encodeServer, type ErrorCode } from '../../src/shared/protocol';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

const FIXTURE_URL = '/?e2e=1&world=fixture';
/** Open air over the fixture world, away from its hill, building and arch. */
const START = fixturePointDeg(-6000, -3000);
/** Where the host sends everyone. */
const GOTO_TARGET = fixturePointDeg(-4000, 4000);

interface Player {
  name: string;
  context: BrowserContext;
  page: Page;
  watch: Watch;
}

async function newPlayer(browser: Browser, name: string): Promise<Player> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  return { name, context, page, watch: watchPage(page) };
}

async function boot(page: Page, query = ''): Promise<void> {
  await page.goto(`${FIXTURE_URL}${query}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
}

async function waitSpawned(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
}

/** A toolbar button: on the bar on a wide screen, maybe under "More" on a phone. */
async function pressToolbar(page: Page, id: string): Promise<void> {
  const button = page.getByTestId(`toolbar-${id}`);
  if ((await button.count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await button.click();
}

function remotes(page: Page) {
  return page.evaluate(() => window.__openSkies?.multiplayer?.remotes ?? []);
}

async function playerId(page: Page): Promise<string> {
  const id = await page.evaluate(() => window.__openSkies?.multiplayer?.room?.you ?? null);
  expect(id).not.toBeNull();
  return id ?? '';
}

function angleBetween(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/** Fraction of pixels that clearly differ (a channel by more than 24 of 255) between two PNGs of the same size, decoded in a blank page. */
async function imageDifference(context: BrowserContext, first: Buffer, second: Buffer): Promise<number> {
  const page = await context.newPage();
  try {
    return await page.evaluate(
      async ([a, b]) => {
        const pixels = async (base64: string) => {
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
          return context2d.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const [pa, pb] = await Promise.all([pixels(a), pixels(b)]);
        let changed = 0;
        for (let i = 0; i < pa.length; i += 4) {
          if (Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2])) > 24) {
            changed += 1;
          }
        }
        return changed / (pa.length / 4);
      },
      [first.toString('base64'), second.toString('base64')] as const,
    );
  } finally {
    await page.close();
  }
}

async function expectClean(player: Player): Promise<void> {
  expect(player.watch.problems.consoleErrors, `${player.name}: console errors`).toEqual([]);
  expect(player.watch.problems.pageErrors, `${player.name}: page errors`).toEqual([]);
  expect(player.watch.problems.badResponses, `${player.name}: failed requests`).toEqual([]);
  expect(await player.page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  expect([...player.watch.thirdPartyHosts.keys()], `${player.name}: other hosts`).toEqual([]);
}

test.describe('multiplayer', () => {
  test('two players: create, share, join, see each other, chat, go to, fly to, reconnect, leave', async ({ browser }) => {
    test.setTimeout(900_000);
    const alice = await newPlayer(browser, 'Alice');
    const bob = await newPlayer(browser, 'Bob');
    const a = alice.page;
    const b = bob.page;
    try {
      let code = '';
      let shareLink = '';

      await test.step('A creates a public room from the toolbar, keeping her place in the air', async () => {
        await boot(a);
        await a.evaluate((start) => window.__openSkies?.spawn({ ...start, headingDeg: 270, mode: 'air', aglM: 400 }), START);
        await waitSpawned(a);
        await pressToolbar(a, 'rooms');
        await expect(a.getByTestId('main-menu')).toHaveAttribute('data-step', 'session');
        await expect(a.getByTestId('session-option-room')).toHaveAttribute('aria-checked', 'true');
        // No nickname yet: Create says why instead of connecting.
        await a.getByTestId('room-nickname').fill('');
        await a.getByTestId('room-create').click();
        await expect(a.getByTestId('room-nickname-hint')).toHaveText('Choose a nickname so others know who you are.');
        await expect(a.getByTestId('room-status')).toHaveCount(0);
        await a.getByTestId('room-nickname').fill('Alice');
        await a.locator('[data-testid="room-visibility"] [data-value="public"]').click();
        await a.getByTestId('room-create').click();
        await expect(a.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
        code = (await a.getByTestId('room-code-display').textContent())?.trim() ?? '';
        expect(code).toMatch(/^[A-Z2-9]{6}$/);
        shareLink = await a.getByTestId('room-share-link').inputValue();
        expect(shareLink).toBe(`${new URL(a.url()).origin}/?room=${code}`);
        await a.getByTestId('room-copy').click();
        await expect(a.getByTestId('room-copy')).toHaveText('Copied');
        expect(await a.evaluate(() => navigator.clipboard.readText())).toBe(shareLink);
        await expect(a.getByTestId('room-players')).toContainText('Alice');
        // The nickname is kept for next time.
        expect(await a.evaluate(() => window.localStorage.getItem('open-skies.multiplayer'))).toContain('Alice');
        await a.getByTestId('room-fly').click();
        await expect(a.getByTestId('main-menu')).toHaveCount(0);
        expect(await a.evaluate(() => window.__openSkies?.telemetry.altEllipsoidM ?? 0)).toBeGreaterThan(250);
      });

      await test.step('B opens the share link, finds the room in the public list and joins by code', async () => {
        // A share link opens the main menu (menu=1: not straight into flight as e2e runs otherwise do).
        await boot(b, `&menu=1&room=${code}`);
        // The link opens the join flow with the code filled in.
        await expect(b.getByTestId('room-session')).toBeVisible({ timeout: 30_000 });
        await expect(b.getByTestId('room-code')).toHaveValue(code);
        await b.getByRole('tab', { name: 'Public rooms' }).click();
        await b.getByTestId('rooms-refresh').click();
        await expect(b.locator(`[data-testid="rooms-row"][data-code="${code}"]`)).toContainText('1 of 16 players');
        await b.getByRole('tab', { name: 'Join' }).click();
        await b.getByTestId('room-code').fill(code.toLowerCase());
        await b.getByTestId('room-nickname').fill('Bob');
        await b.getByTestId('room-join').click();
        await expect(b.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
        await expect(b.getByTestId('room-players')).toContainText('Alice');
        await expect(b.getByTestId('room-players')).toContainText('Bob');
        // Still in the menu before his first flight, Bob is in Alice's room but not shown to her
        // parked at the default start: no aircraft, no position.
        const bobInMenu = await playerId(b);
        await pressToolbar(a, 'rooms');
        const bobRow = a.locator(`[data-testid="mp-player"][data-player-id="${bobInMenu}"]`);
        await expect(bobRow).toContainText('Bob', { timeout: 30_000 });
        await waitFrames(a, 30);
        await expect(bobRow.getByTestId('mp-player-distance')).toHaveText('position not known yet');
        expect((await remotes(a)).some((remote) => remote.id === bobInMenu)).toBe(false);
        await a.getByTestId('mp-close').click();
        await expect(a.getByTestId('multiplayer-panel')).toHaveCount(0);
        // "Leave room" in the menu: Bob is out and Alice is told; then he joins again.
        await b.getByTestId('room-leave').click();
        await expect(b.getByTestId('room-joined')).toHaveCount(0);
        await expect.poll(() => b.evaluate(() => window.__openSkies?.multiplayer?.status)).toBe('offline');
        await expect(a.getByTestId('mp-notice').filter({ hasText: 'Bob left the room.' })).toBeVisible({ timeout: 15_000 });
        await b.getByRole('tab', { name: 'Join' }).click();
        await b.getByTestId('room-code').fill(code);
        await b.getByTestId('room-nickname').fill('Bob');
        await b.getByTestId('room-join').click();
        await expect(b.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
        // "Fly next to Alice": B is placed behind her, same heading, safe height.
        await expect(b.getByTestId('room-fly-to-friend')).toHaveText('Fly next to Alice', { timeout: 30_000 });
        await b.getByTestId('room-fly-to-friend').click();
        await expect(b.getByTestId('main-menu')).toHaveCount(0);
        await b.waitForFunction(
          () => window.__openSkies?.state.spawn === 'ready' && window.__openSkies.telemetry.altEllipsoidM > 250,
          undefined,
          { timeout: 120_000 },
        );
      });

      const aliceId = await playerId(a);
      const bobId = await playerId(b);

      await test.step('each sees the other in the player list', async () => {
        for (const [page, me, other] of [
          [a, aliceId, bobId],
          [b, bobId, aliceId],
        ] as const) {
          await pressToolbar(page, 'rooms');
          const panel = page.getByTestId('multiplayer-panel');
          await expect(panel).toBeVisible();
          await expect(page.getByTestId('mp-room-code')).toHaveText(code);
          const rows = page.getByTestId('mp-player');
          await expect(rows).toHaveCount(2);
          const mine = page.locator(`[data-testid="mp-player"][data-player-id="${me}"]`);
          const theirs = page.locator(`[data-testid="mp-player"][data-player-id="${other}"]`);
          await expect(mine).toContainText('You');
          await expect(page.locator(`[data-testid="mp-player"][data-player-id="${aliceId}"]`)).toContainText('Host');
          await expect(theirs).toContainText(other === aliceId ? 'Alice' : 'Bob');
          await expect(theirs).toContainText('C172S');
          await expect(theirs.getByTestId('mp-player-distance')).toHaveText(/\d.* (ft|m) away/);
          await page.getByTestId('mp-close').click();
          await expect(panel).toHaveCount(0);
        }
      });

      await test.step("each sees the other's aircraft move; B sees A ahead, model and name tag on screen", async () => {
        for (const [page, other] of [
          [a, bobId],
          [b, aliceId],
        ] as const) {
          await expect.poll(async () => (await remotes(page)).find((r) => r.id === other)?.modelShown ?? false, { timeout: 60_000 }).toBe(true);
          const before = (await remotes(page)).find((r) => r.id === other);
          await page.waitForTimeout(2000);
          const after = (await remotes(page)).find((r) => r.id === other);
          expect(before).toBeDefined();
          expect(after).toBeDefined();
          if (before !== undefined && after !== undefined) {
            // About 55 m/s of simulated flight; a loaded test machine runs the simulation slower
            // than the clock, so only ask for clear movement.
            expect(geodesicInverse(before.latDeg, before.lonDeg, after.latDeg, after.lonDeg).distanceM).toBeGreaterThan(10);
            expect(after.drawn).toBe(true);
          }
        }

        // Both simulations held, so the picture stands still: A's last state is held on B's screen.
        await a.evaluate(() => window.__openSkies?.setRealtime(false));
        await b.evaluate(() => window.__openSkies?.setRealtime(false));
        await expect.poll(async () => (await remotes(b)).find((r) => r.id === aliceId)?.mode, { timeout: 15_000 }).toBe('held');
        await waitFrames(b, 3);
        const ahead = (await remotes(b)).find((r) => r.id === aliceId);
        expect(ahead?.onScreen?.insideViewport).toBe(true);
        expect(ahead?.tag?.visible).toBe(true);
        expect(ahead?.tag?.text).toMatch(/^Alice\d[\d,]* (ft|m)$/);
        await expect(b.locator(`[data-testid="remote-tag"][data-player="${aliceId}"]`)).toBeVisible();

        // The model really is drawn there: hiding the other aircraft changes those pixels (the
        // name tag sits above this strip, and two pictures of the held scene are the same).
        const point = ahead?.onScreen ?? { x: 0, y: 0 };
        const clip = { x: Math.max(0, point.x - 45), y: Math.max(0, point.y - 14), width: 90, height: 34 };
        const shown = await b.screenshot({ clip });
        await waitFrames(b, 2);
        const shownAgain = await b.screenshot({ clip });
        await b.evaluate(() => window.__openSkies?.multiplayer?.setRemotesVisible(false));
        await waitFrames(b, 3);
        const hidden = await b.screenshot({ clip });
        await b.evaluate(() => window.__openSkies?.multiplayer?.setRemotesVisible(true));
        const noise = await imageDifference(bob.context, shown, shownAgain);
        const removed = await imageDifference(bob.context, shown, hidden);
        // The model is at least 20 px across (minimumPixelSize): over 1 % of this strip.
        expect(removed).toBeGreaterThan(Math.max(0.01, noise * 3));
        await a.evaluate(() => window.__openSkies?.setRealtime(true));
        await b.evaluate(() => window.__openSkies?.setRealtime(true));

        // A on B's world map, by name.
        await pressToolbar(b, 'map');
        await expect(b.getByTestId('world-map')).toBeVisible();
        const friend = b.locator(`[data-testid="map-friend"][data-friend-id="${aliceId}"]`);
        await expect(friend).toHaveAttribute('aria-label', 'Alice');
        await b.getByTestId('world-map-close').click();
        await expect(b.getByTestId('world-map')).toHaveCount(0);
      });

      await test.step('chat both ways, with the unread count; typing does not fly the aircraft', async () => {
        await a.getByTestId('toolbar-chat').click();
        await a.getByTestId('mp-chat-input').fill('Hello Bob, follow me!');
        await a.keyboard.press('Enter');
        await expect(a.getByTestId('mp-chat-input')).toHaveValue('');
        await expect(a.locator('[data-testid="mp-chat-line"][data-kind="chat"]').last()).toContainText('Hello Bob, follow me!');

        await expect(b.getByTestId('toolbar-chat-badge')).toHaveText('1', { timeout: 15_000 });
        await b.getByTestId('toolbar-chat').click();
        await expect(b.getByTestId('toolbar-chat-badge')).toHaveCount(0);
        await expect(b.getByTestId('mp-chat-log')).toContainText('Hello Bob, follow me!');
        await expect(b.getByTestId('mp-chat-log')).toContainText('Alice');

        const before = await b.evaluate(() => ({ view: window.__openSkies?.state.view, paused: window.__openSkies?.state.paused, controls: window.__openSkies?.controls }));
        const input = b.getByTestId('mp-chat-input');
        await input.click();
        // Keys that would switch the view (C), pause (P), and move the controls, typed into the chat.
        await input.pressSequentially('cpwasdgfb On my way');
        await b.waitForTimeout(300);
        const after = await b.evaluate(() => ({ view: window.__openSkies?.state.view, paused: window.__openSkies?.state.paused, controls: window.__openSkies?.controls }));
        expect(after).toEqual(before);
        await expect(b.getByTestId('mp-chat-counter')).toHaveText('19/200');
        await b.keyboard.press('Enter');
        await expect(a.getByTestId('mp-chat-log')).toContainText('cpwasdgfb On my way', { timeout: 15_000 });
        // Escape in the chat closes the panel, not the game's pause menu.
        await b.getByTestId('mp-chat-input').press('Escape');
        await expect(b.getByTestId('multiplayer-panel')).toHaveCount(0);
        await expect(b.getByTestId('pause-resume')).toHaveCount(0);
        expect(await b.evaluate(() => window.__openSkies?.state.paused)).toBe(false);
        await a.getByTestId('mp-close').click();
      });

      await test.step("the host's \"Everyone go to…\" flies B (and A) to the place", async () => {
        await pressToolbar(b, 'rooms');
        await expect(b.getByTestId('mp-goto-hint')).toHaveText('Alice can send everyone to a place.');
        await expect(b.getByTestId('mp-goto-open')).toHaveCount(0);
        await b.getByTestId('mp-close').click();

        await pressToolbar(a, 'rooms');
        await a.getByTestId('mp-goto-open').click();
        await a.getByTestId('search-input').fill(`${GOTO_TARGET.latDeg.toFixed(5)}, ${GOTO_TARGET.lonDeg.toFixed(5)}`);
        await a.getByTestId('search-option').first().click();
        await expect(a.getByTestId('mp-goto-confirm-text')).toContainText('Send everyone to');
        await a.getByTestId('mp-goto-send').click();

        for (const page of [a, b]) {
          await expect
            .poll(
              async () => {
                const t = await page.evaluate(() => window.__openSkies?.telemetry ?? null);
                return t === null ? Infinity : geodesicInverse(t.latDeg, t.lonDeg, GOTO_TARGET.latDeg, GOTO_TARGET.lonDeg).distanceM;
              },
              { timeout: 120_000 },
            )
            .toBeLessThan(3600);
          await waitSpawned(page);
          const t = await page.evaluate(() => window.__openSkies?.telemetry ?? null);
          expect(t).not.toBeNull();
          if (t !== null) {
            const toTarget = geodesicInverse(t.latDeg, t.lonDeg, GOTO_TARGET.latDeg, GOTO_TARGET.lonDeg);
            expect(toTarget.distanceM).toBeGreaterThan(2000);
            expect(angleBetween(t.headingDeg, toTarget.initialBearingDeg)).toBeLessThan(20);
            expect(t.altEllipsoidM).toBeGreaterThan(400);
          }
        }
        await pressToolbar(b, 'chat');
        await expect(b.locator('[data-testid="mp-chat-line"][data-kind="system"]').last()).toContainText('Alice sent everyone to');
        await b.getByTestId('mp-close').click();
      });

      await test.step('"Fly to" puts B behind A, on her heading, at a safe height', async () => {
        await pressToolbar(b, 'rooms');
        const row = b.locator(`[data-testid="mp-player"][data-player-id="${aliceId}"]`);
        await expect(row.getByTestId('mp-fly-to')).toBeEnabled();
        await row.getByTestId('mp-fly-to').click();
        await expect(b.getByTestId('multiplayer-panel')).toHaveCount(0);
        await b.waitForTimeout(500);
        await waitSpawned(b);
        await b.waitForTimeout(1500);
        const geometry = await b.evaluate(() => {
          const hook = window.__openSkies;
          const friend = hook?.multiplayer?.remotes[0];
          return hook === undefined || friend === undefined ? null : { me: hook.telemetry, friend };
        });
        expect(geometry).not.toBeNull();
        if (geometry !== null) {
          const { me, friend } = geometry;
          const fromFriend = geodesicInverse(friend.latDeg, friend.lonDeg, me.latDeg, me.lonDeg);
          expect(fromFriend.distanceM).toBeGreaterThan(120);
          expect(fromFriend.distanceM).toBeLessThan(320);
          expect(angleBetween(fromFriend.initialBearingDeg, friend.headingDeg + 180)).toBeLessThan(30);
          expect(angleBetween(me.headingDeg, friend.headingDeg)).toBeLessThan(10);
          expect(me.altEllipsoidM).toBeGreaterThan(300);
        }
      });

      await test.step('A changes aircraft: B sees the new type in the list and as the model', async () => {
        await a.evaluate(() => window.__openSkies?.setAircraft('da62'));
        await expect
          .poll(async () => {
            const friend = (await remotes(b)).find((r) => r.id === aliceId);
            return friend === undefined ? null : `${friend.aircraft}:${friend.modelShown}`;
          }, { timeout: 60_000 })
          .toBe('da62:true');
        await pressToolbar(b, 'rooms');
        await expect(b.locator(`[data-testid="mp-player"][data-player-id="${aliceId}"]`)).toContainText('DA62');
        await b.getByTestId('mp-close').click();
      });

      await test.step('a dropped connection is resumed without either player noticing', async () => {
        const wsUrl = await b.evaluate(() => window.__openSkies?.multiplayer?.wsUrl ?? '');
        const hooks = new URL(wsUrl.replace(/^ws/, 'http'));
        for (const page of [a, b]) {
          await page.evaluate(() => {
            const flags = window as unknown as { __roomTrouble?: boolean };
            flags.__roomTrouble = false;
            const look = () => {
              if (document.querySelector('[data-testid="mp-connection-banner"]') !== null || document.body.textContent?.includes('left the room')) {
                flags.__roomTrouble = true;
              }
            };
            new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
          });
        }
        const statusEntries = await b.evaluate(() => window.__openSkies?.multiplayer?.statusLog.length ?? 0);
        if (process.env.PLAYWRIGHT_BASE_URL) {
          // A deployment has no test hooks: drop B's socket from the browser side instead.
          expect(await b.evaluate(() => window.__openSkies?.multiplayer?.dropConnection() ?? false)).toBe(true);
        } else {
          const response = await fetch(`${hooks.origin}/__test/terminate?player=${encodeURIComponent(bobId)}`, { method: 'POST' });
          expect(response.ok).toBe(true);
          expect(await response.json()).toEqual({ terminated: true });
        }

        // B notices the drop and resumes its seat at once.
        await expect
          .poll(async () => (await b.evaluate(() => window.__openSkies?.multiplayer?.statusLog ?? [])).slice(statusEntries).map(([status]) => status), {
            timeout: 15_000,
          })
          .toEqual(expect.arrayContaining(['reconnecting', 'online']));
        await expect.poll(() => b.evaluate(() => window.__openSkies?.multiplayer?.status)).toBe('online');
        expect(await playerId(b)).toBe(bobId);
        // Longer than the banner's two seconds: still nothing shown to either player.
        await b.waitForTimeout(3000);
        for (const page of [a, b]) {
          expect(await page.evaluate(() => (window as unknown as { __roomTrouble?: boolean }).__roomTrouble)).toBe(false);
        }
        expect(await a.evaluate(() => window.__openSkies?.multiplayer?.rosterLog ?? [])).not.toContain(`left:${bobId}`);
        // And the room still works both ways.
        await pressToolbar(b, 'chat');
        await b.getByTestId('mp-chat-input').fill('Still here');
        await b.keyboard.press('Enter');
        await pressToolbar(a, 'chat');
        await expect(a.getByTestId('mp-chat-log')).toContainText('Still here', { timeout: 15_000 });
        await expect.poll(async () => (await remotes(a)).find((r) => r.id === bobId)?.modelShown ?? false).toBe(true);
        await b.getByTestId('mp-close').click();
      });

      await test.step('A leaves: back to solo flight; B sees it and becomes the host', async () => {
        await a.getByRole('tab', { name: /Players/ }).click();
        await a.getByTestId('mp-leave').click();
        await expect(a.getByTestId('multiplayer-panel')).toHaveCount(0);
        await expect(a.getByTestId('toolbar-chat')).toHaveCount(0);
        await expect.poll(() => a.evaluate(() => window.__openSkies?.multiplayer?.status)).toBe('offline');
        expect(await a.evaluate(() => window.__openSkies?.state.spawn)).toBe('ready');
        expect(await remotes(a)).toEqual([]);

        await expect(b.getByTestId('mp-notice').filter({ hasText: 'Alice left the room.' })).toBeVisible({ timeout: 15_000 });
        await expect(b.getByTestId('mp-notice').filter({ hasText: 'You are now the host.' })).toBeVisible();
        await expect.poll(async () => (await remotes(b)).length).toBe(0);
        await expect(b.locator(`[data-testid="remote-tag"][data-player="${aliceId}"]`)).toHaveCount(0);
        await pressToolbar(b, 'rooms');
        await expect(b.getByTestId('mp-player')).toHaveCount(1);
        await expect(b.getByTestId('mp-player')).toContainText('Host');
        await expect(b.getByTestId('mp-goto-open')).toBeVisible();
      });

      await expectClean(alice);
      await expectClean(bob);
    } finally {
      await alice.context.close();
      await bob.context.close();
    }
  });

  test('clear messages for a bad nickname or code, a missing room, and each refusal', async ({ page }) => {
    test.setTimeout(300_000);
    const watch = watchPage(page);
    // Refusals a test server cannot be made to give on demand are answered here; until then the
    // socket goes through to the real server. (Routing applies to pages loaded after it is set.)
    let refusal: ErrorCode | null = null;
    await page.routeWebSocket(
      (url) => !url.pathname.startsWith('/_next'),
      (socket) => {
        const code = refusal;
        if (code === null) {
          socket.connectToServer();
          return;
        }
        socket.onMessage(() => {
          socket.send(encodeServer({ type: 'error', code, message: 'refused by the test' }));
          socket.close({ code: CloseCode.Rejected, reason: code });
        });
      },
    );
    await boot(page);
    await pressToolbar(page, 'rooms');
    const nickname = page.getByTestId('room-nickname');
    await nickname.fill('x'.repeat(21));
    await expect(page.getByTestId('room-nickname-hint')).toHaveText('A nickname can be at most 20 characters.');
    await nickname.fill('Tester');
    await expect(page.getByTestId('room-nickname-hint')).toHaveText('Shown to everyone in the room. 1 to 20 characters.');

    await page.getByRole('tab', { name: 'Join' }).click();
    await page.getByTestId('room-code').fill('abc');
    await page.getByTestId('room-join').click();
    await expect(page.getByText('A room code has 6 letters and digits, like ABC234.')).toBeVisible();
    await expect(page.getByTestId('room-status')).toHaveCount(0);

    // A real room that does not exist (the dev server has no rooms with this code).
    await page.getByTestId('room-code').fill('ZZ22ZZ');
    await page.getByTestId('room-join').click();
    const error = page.getByTestId('room-error');
    await expect(error).toHaveAttribute('data-code', 'room-not-found', { timeout: 30_000 });
    await expect(error).toContainText('There is no room ZZ22ZZ.');
    await error.getByRole('button', { name: 'OK' }).click();
    await expect(error).toHaveCount(0);

    const expected: [ErrorCode, string][] = [
      ['no-redis', "Multiplayer isn't available on this server."],
      ['version-mismatch', 'This copy of the game is out of date for the room. Reload the page to update it.'],
      ['room-full', 'Room ZZ22ZZ is full: it already has 16 players.'],
    ];
    for (const [code, text] of expected) {
      refusal = code;
      await page.getByTestId('room-join').click();
      await expect(error).toHaveAttribute('data-code', code, { timeout: 30_000 });
      await expect(error).toContainText(text);
      await error.getByRole('button', { name: 'OK' }).click();
    }
    // Creating a room gets the same message.
    refusal = 'no-redis';
    await page.getByRole('tab', { name: 'Create' }).click();
    await page.getByTestId('room-create').click();
    await expect(error).toContainText("Multiplayer isn't available on this server.", { timeout: 30_000 });

    expect(watch.problems.consoleErrors).toEqual([]);
    expect(watch.problems.pageErrors).toEqual([]);
    expect(await page.evaluate(() => window.__openSkies?.errors ?? ['hook missing'])).toEqual([]);
  });
});
