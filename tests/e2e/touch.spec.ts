/**
 * On-screen flight controls (src/components/touch, engine/input/touch.ts) in the fixture world
 * (no network). Real touch input through the DevTools protocol (Input.dispatchTouchEvent), so
 * several fingers can be down at once; the simulation is moved with advance() so the results
 * do not depend on the software-rendered frame rate. Every test ends with zero console errors.
 *
 * The phone tests run on the mobile project (touch device: the controls are shown by default);
 * the settings test runs on the desktop project (mouse: hidden until set to "Always"). The chat
 * test uses a room on the local WebSocket server that playwright.config.ts starts.
 */
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { DAYTIME, waitFrames, waitUntilReady, watchPage, type Watch } from './helpers';

type TouchType = 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';
type OpenSkies = NonNullable<Window['__openSkies']>;
type OpenSkiesControls = OpenSkies['controls'];
type OpenSkiesTouch = OpenSkies['touch'];
type OpenSkiesTelemetry = OpenSkies['telemetry'];
type OpenSkiesState = OpenSkies['state'];
interface Finger {
  id: number;
  x: number;
  y: number;
}

/** Boots the fixture world, or the offline globe, which shows the scenery notice at the top. */
async function boot(page: Page, world: 'fixture' | 'offline' = 'fixture'): Promise<Watch> {
  const watch = watchPage(page);
  await page.goto(`/?e2e=1&world=${world}`);
  await page.waitForFunction(() => window.__openSkies !== undefined, undefined, { timeout: 120_000 });
  await page.evaluate((iso) => window.__openSkies?.setTime(iso), DAYTIME);
  await waitUntilReady(page);
  if (world === 'fixture') {
    expect(await page.evaluate(() => window.__openSkies?.waitForScenery(120_000))).toBe(true);
  }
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

function controls(page: Page): Promise<OpenSkiesControls> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.controls;
  });
}

function touchState(page: Page): Promise<OpenSkiesTouch> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.touch;
  });
}

function telemetry(page: Page): Promise<OpenSkiesTelemetry> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.telemetry;
  });
}

function flightState(page: Page): Promise<OpenSkiesState> {
  return page.evaluate(() => {
    if (window.__openSkies === undefined) {
      throw new Error('hook missing');
    }
    return window.__openSkies.state;
  });
}

const advance = (page: Page, seconds: number) => page.evaluate((s) => window.__openSkies?.advance(s), seconds);

/** Spawns in the air over the fixture, east-bound, and waits until the aircraft is released. */
async function spawnInAir(page: Page, aircraft?: string): Promise<void> {
  await page.evaluate(async (id) => {
    const api = window.__openSkies;
    if (api === undefined) {
      throw new Error('hook missing');
    }
    if (id !== undefined) {
      api.setAircraft(id as never);
    }
    await api.spawn({ latDeg: 10, lonDeg: -30.03, headingDeg: 90, mode: 'air' });
  }, aircraft);
  await page.waitForFunction(() => window.__openSkies?.state.spawn === 'ready', undefined, { timeout: 120_000 });
  // One step of flight, so the telemetry describes the new situation (in the air).
  await advance(page, 0.1);
}

/** Multi-finger touch through the DevTools protocol: every event lists all fingers that are down. */
class Fingers {
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  send(type: TouchType, fingers: Finger[]): Promise<unknown> {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fingers.map(({ id, x, y }) => ({ id, x, y, radiusX: 4, radiusY: 4, force: 1 })),
    });
  }

  detach(): Promise<void> {
    return this.cdp.detach();
  }
}

async function centre(locator: Locator): Promise<{ x: number; y: number; width: number; height: number; top: number }> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('element has no box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height, top: box.y };
}

/** One finger pressing and lifting on an element. */
async function tap(fingers: Fingers, locator: Locator): Promise<void> {
  const { x, y } = await centre(locator);
  await fingers.send('touchStart', [{ id: 7, x, y }]);
  await fingers.send('touchEnd', []);
}

/** The page never scrolls, zooms or selects text while flying. */
async function expectPageStill(page: Page): Promise<void> {
  const still = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    rootScroll: document.scrollingElement?.scrollTop ?? 0,
    scale: window.visualViewport?.scale ?? 1,
    selection: window.getSelection()?.toString() ?? '',
  }));
  expect(still).toEqual({ scrollX: 0, scrollY: 0, rootScroll: 0, scale: 1, selection: '' });
}

const TOUCH_PARTS = [
  'touch-throttle',
  'touch-flaps-up',
  'touch-flaps-down',
  'touch-gear',
  'touch-brakes',
  'touch-parking-brake',
  'touch-view',
  'touch-map',
  'touch-stick',
  'touch-rudder-left',
  'touch-rudder-right',
];
const SCREEN_PARTS = ['hud-speed', 'hud-altitude', 'hud-heading', 'hud-systems', 'toolbar', 'minimap', 'credits', 'scenery-banner', 'scenery-chip'];

/**
 * At `size`: every on-screen control is inside the screen, at least 44 px, and overlaps no
 * other control, HUD readout, the toolbar, the minimap, the credits or the scenery notice; the
 * readouts keep clear of each other.
 */
async function expectLayoutClear(page: Page, size: { width: number; height: number }, label: string): Promise<void> {
  await page.setViewportSize(size);
  await waitFrames(page, 3);
  await expect(page.getByTestId('touch-controls')).toHaveAttribute('data-ready', 'true');
  const where = `${size.width}x${size.height}, ${label}`;
  const boxes = await page.evaluate(
    (ids) =>
      Object.fromEntries(
        ids.map((id) => {
          const element = document.querySelector(`[data-testid="${id}"]`);
          const r = element?.getBoundingClientRect();
          return [id, r === undefined || r.width === 0 ? null : { x: r.x, y: r.y, w: r.width, h: r.height }];
        }),
      ),
    [...TOUCH_PARTS, ...SCREEN_PARTS],
  );
  const overlap = (a: string, b: string) => {
    const p = boxes[a];
    const q = boxes[b];
    return p !== null && q !== null && p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  };
  for (const id of TOUCH_PARTS) {
    const box = boxes[id];
    expect(box, `${id} at ${where}`).not.toBeNull();
    if (box === null) {
      continue;
    }
    expect(box.x, `${id} left edge, ${where}`).toBeGreaterThanOrEqual(0);
    expect(box.y, `${id} top edge, ${where}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w, `${id} right edge, ${where}`).toBeLessThanOrEqual(size.width);
    expect(box.y + box.h, `${id} bottom edge, ${where}`).toBeLessThanOrEqual(size.height);
    expect(Math.min(box.w, box.h), `${id} touch target, ${where}`).toBeGreaterThanOrEqual(44);
    for (const other of [...SCREEN_PARTS, ...TOUCH_PARTS]) {
      if (other !== id) {
        expect(overlap(id, other), `${id} overlaps ${other} at ${where}`).toBe(false);
      }
    }
  }
  const readouts = ['hud-speed', 'hud-altitude', 'hud-heading', 'hud-systems', 'toolbar', 'minimap', 'scenery-banner', 'scenery-chip'];
  for (const [i, a] of readouts.entries()) {
    for (const b of readouts.slice(i + 1)) {
      expect(overlap(a, b), `${a} overlaps ${b} at ${where}`).toBe(false);
    }
  }
}

/**
 * A stand-in for the phone's on-screen keyboard, installed before the page loads. Headless
 * Chromium has none; a real one leaves the page its full height and shrinks only
 * `window.visualViewport`, which is exactly what this fake does (window.__keyboard.show(px)).
 */
async function installFakeKeyboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let keyboardPx = 0;
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
      width: { get: () => window.innerWidth },
      height: { get: () => window.innerHeight - keyboardPx },
      offsetTop: { get: () => 0 },
      offsetLeft: { get: () => 0 },
      pageTop: { get: () => window.scrollY },
      pageLeft: { get: () => window.scrollX },
      scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    const set = (px: number) => {
      keyboardPx = px;
      viewport.dispatchEvent(new Event('resize'));
    };
    Object.defineProperty(window, '__keyboard', {
      configurable: true,
      value: { show: (px: number) => set(px), hide: () => set(0) },
    });
  });
}

async function pressToolbar(page: Page, id: string): Promise<void> {
  const button = page.locator(`[data-testid="toolbar"] [data-testid="toolbar-${id}"]`);
  if ((await button.count()) === 0) {
    await page.getByTestId('toolbar-more').click();
  }
  await page.getByTestId(`toolbar-${id}`).click();
}

test.describe('on-screen flight controls', () => {
  test('stick and throttle together: two fingers at once, and the aircraft answers', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    const watch = await boot(page);
    await spawnInAir(page);
    const panel = page.getByTestId('touch-controls');
    await expect(panel).toBeVisible();
    const stick = await centre(page.getByTestId('touch-stick'));
    const track = await centre(page.getByTestId('touch-throttle'));
    const fingers = await Fingers.on(page);

    // Finger 1 on the stick, pulled back (down) by 45 px: nose up.
    const f1 = { id: 1, x: stick.x, y: stick.y };
    await fingers.send('touchStart', [f1]);
    for (let i = 1; i <= 5; i += 1) {
      await fingers.send('touchMove', [{ ...f1, y: stick.y + 9 * i }]);
    }
    const pulled = { ...f1, y: stick.y + 45 };
    // Pointer moves are delivered with the next animation frame.
    await waitFrames(page, 2);
    let held = await touchState(page);
    expect(held.stickHeld).toBe(true);
    expect(held.pitch).toBeGreaterThan(0.6);
    expect(Math.abs(held.roll)).toBeLessThan(0.05);

    // Finger 2 slides the throttle to the top while finger 1 keeps holding the stick.
    const f2 = { id: 2, x: track.x, y: track.top + track.height - 10 };
    await fingers.send('touchStart', [pulled, f2]);
    expect((await controls(page)).throttle).toBeLessThan(0.1);
    for (let i = 1; i <= 6; i += 1) {
      await fingers.send('touchMove', [pulled, { ...f2, y: f2.y - ((track.height + 20) * i) / 6 }]);
    }
    await waitFrames(page, 2);
    expect((await controls(page)).throttle).toBe(1);
    held = await touchState(page);
    expect(held.stickHeld).toBe(true);
    expect(held.pitch).toBeGreaterThan(0.6);
    await expect(page.getByTestId('touch-throttle')).toHaveAttribute('aria-valuenow', '100');

    // The aircraft pitches up while the stick is held back.
    const before = await telemetry(page);
    await advance(page, 1.5);
    const c = await controls(page);
    expect(c.pitch).toBeGreaterThan(0.6);
    const after = await telemetry(page);
    expect(after.pitchDeg - before.pitchDeg).toBeGreaterThan(3);

    // Lift both: the stick springs back to the centre, the throttle stays where it was put.
    await fingers.send('touchEnd', [f2]);
    await fingers.send('touchEnd', []);
    held = await touchState(page);
    expect(held).toMatchObject({ stickHeld: false, pitch: 0, roll: 0 });
    await advance(page, 0.05);
    expect((await controls(page)).pitch).toBe(0);
    expect((await controls(page)).throttle).toBe(1);

    // Throttle: a tap near the bottom of the track pulls it back to idle.
    await fingers.send('touchStart', [{ id: 3, x: track.x, y: track.top + track.height - 2 }]);
    await fingers.send('touchEnd', []);
    expect((await controls(page)).throttle).toBeLessThan(0.02);

    // Stick to the right: roll right.
    await fingers.send('touchStart', [{ id: 4, x: stick.x, y: stick.y }]);
    for (let i = 1; i <= 5; i += 1) {
      await fingers.send('touchMove', [{ id: 4, x: stick.x + 10 * i, y: stick.y }]);
    }
    await waitFrames(page, 2);
    expect((await touchState(page)).roll).toBeGreaterThan(0.6);
    const rollBefore = (await telemetry(page)).rollDeg;
    await advance(page, 1);
    expect((await telemetry(page)).rollDeg - rollBefore).toBeGreaterThan(5);
    await fingers.send('touchEnd', []);
    await fingers.detach();

    await expectPageStill(page);
    await expectClean(page, watch);
  });

  test('every button does its job', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    const watch = await boot(page);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    const fingers = await Fingers.on(page);

    // On the runway the parking brake is set; the PARK button releases and sets it.
    expect((await controls(page)).parkingBrake).toBe(true);
    await expect(page.getByTestId('touch-parking-brake')).toHaveAttribute('aria-pressed', 'true');
    await tap(fingers, page.getByTestId('touch-parking-brake'));
    expect((await controls(page)).parkingBrake).toBe(false);
    await expect(page.getByTestId('touch-parking-brake')).toHaveAttribute('aria-pressed', 'false');

    // Brakes: full while held, off when released.
    const brakes = await centre(page.getByTestId('touch-brakes'));
    await fingers.send('touchStart', [{ id: 1, x: brakes.x, y: brakes.y }]);
    await advance(page, 0.05);
    expect((await controls(page)).brake).toBe(1);
    await fingers.send('touchEnd', []);
    await advance(page, 0.05);
    expect((await controls(page)).brake).toBe(0);
    await tap(fingers, page.getByTestId('touch-parking-brake'));
    expect((await controls(page)).parkingBrake).toBe(true);

    // Flaps: one notch per tap; the buttons say where the lever is, and so does the HUD.
    await tap(fingers, page.getByTestId('touch-flaps-down'));
    expect((await controls(page)).flapIndex).toBe(1);
    await expect(page.getByTestId('touch-flaps-down')).toHaveAttribute('aria-label', 'Flaps down one notch (now 10°)');
    // The HUD shows the flaps themselves, which follow the lever as the simulation runs.
    await advance(page, 4);
    await expect(page.getByTestId('hud-flaps')).toContainText('10°');
    await tap(fingers, page.getByTestId('touch-flaps-up'));
    expect((await controls(page)).flapIndex).toBe(0);
    await expect(page.getByTestId('touch-flaps-up')).toHaveAttribute('aria-disabled', 'true');

    // Rudder: ramps in while held, back to centre when let go.
    for (const [id, sign] of [
      ['touch-rudder-right', 1],
      ['touch-rudder-left', -1],
    ] as const) {
      const button = await centre(page.getByTestId(id));
      await fingers.send('touchStart', [{ id: 2, x: button.x, y: button.y }]);
      await advance(page, 0.6);
      expect((await controls(page)).yaw * sign).toBeGreaterThan(0.6);
      await fingers.send('touchEnd', []);
      await advance(page, 0.6);
      expect((await controls(page)).yaw).toBe(0);
    }

    // The C172's gear is fixed: the button says so and does nothing.
    await expect(page.getByTestId('touch-gear')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('touch-gear')).toContainText('FIXED');
    await tap(fingers, page.getByTestId('touch-gear'));
    expect((await controls(page)).gearDown).toBe(true);

    // View: cockpit and back.
    await tap(fingers, page.getByTestId('touch-view'));
    await expect.poll(async () => (await flightState(page)).view).toBe('cockpit');
    await tap(fingers, page.getByTestId('touch-view'));
    await expect.poll(async () => (await flightState(page)).view).toBe('external');

    // Map: opens the world map; the controls step aside until it is closed.
    await tap(fingers, page.getByTestId('touch-map'));
    await expect(page.getByTestId('world-map')).toBeVisible();
    expect((await flightState(page)).mapOpen).toBe(true);
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await page.getByTestId('world-map-close').tap();
    await expect(page.getByTestId('touch-controls')).toBeVisible();

    // A retractable gear (DA62) in the air: down and up again; spoilers on the A320neo.
    await spawnInAir(page, 'da62');
    await expect(page.getByTestId('touch-gear')).not.toHaveAttribute('aria-disabled', 'true');
    // An air spawn starts clean: gear up.
    expect((await controls(page)).gearDown).toBe(false);
    await expect(page.getByTestId('touch-gear')).toContainText('UP');
    await tap(fingers, page.getByTestId('touch-gear'));
    expect((await controls(page)).gearDown).toBe(true);
    await expect(page.getByTestId('touch-gear')).toContainText('DOWN');
    await tap(fingers, page.getByTestId('touch-gear'));
    expect((await controls(page)).gearDown).toBe(false);
    await expect(page.getByTestId('touch-spoilers')).toHaveCount(0);
    await page.evaluate(() => window.__openSkies?.setAircraft('a320neo'));
    await expect(page.getByTestId('touch-spoilers')).toBeVisible();
    await tap(fingers, page.getByTestId('touch-spoilers'));
    expect((await controls(page)).spoiler).toBe(1);
    await tap(fingers, page.getByTestId('touch-spoilers'));
    expect((await controls(page)).spoiler).toBe(0);

    // A menu takes the controls away (and lets go of anything held).
    const stick = await centre(page.getByTestId('touch-stick'));
    await fingers.send('touchStart', [{ id: 5, x: stick.x, y: stick.y }]);
    await fingers.send('touchMove', [{ id: 5, x: stick.x, y: stick.y - 40 }]);
    await waitFrames(page, 2);
    expect((await touchState(page)).pitch).toBeLessThan(-0.5);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    expect(await touchState(page)).toMatchObject({ enabled: false, stickHeld: false, pitch: 0 });
    await fingers.send('touchEnd', []);
    await fingers.detach();

    await expectPageStill(page);
    await expectClean(page, watch);
  });

  test('portrait, landscape and tablet: everything on screen, nothing covered, also under the scenery notice', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    const portrait = { width: 390, height: 844 };
    const landscape = { width: 844, height: 390 };
    const tablet = { width: 820, height: 1180 };
    let watch = await boot(page);
    for (const size of [portrait, landscape, tablet]) {
      await expectLayoutClear(page, size, 'fixture world');
    }
    await expectClean(page, watch);

    // The offline globe shows a notice at the top that pushes the HUD down; collapsed, it is a chip.
    watch = await boot(page, 'offline');
    await page.setViewportSize(portrait);
    await expect(page.getByTestId('scenery-banner')).toBeVisible();
    for (const size of [landscape, portrait, tablet]) {
      await expectLayoutClear(page, size, 'scenery notice');
    }
    await page.getByTestId('scenery-banner').getByRole('button', { name: /hide/i }).click();
    await expect(page.getByTestId('scenery-chip')).toBeVisible();
    await expectLayoutClear(page, landscape, 'scenery chip');
    await expectClean(page, watch);
  });

  test('chat in a room: the panel keeps clear of the controls, and of the keyboard while typing', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'Touch device only.');
    test.setTimeout(400_000);
    await installFakeKeyboard(page);
    const watch = await boot(page);
    await spawnInAir(page);
    const keyboard = (px: number) =>
      page.evaluate((h) => (window as unknown as { __keyboard: { show(px: number): void } }).__keyboard.show(h), px);

    // A room of one (the local WebSocket server the e2e run starts).
    await pressToolbar(page, 'rooms');
    await page.getByTestId('room-nickname').fill('Kim');
    await page.getByTestId('room-create').click();
    await expect(page.getByTestId('room-joined')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('room-fly').click();
    await expect(page.getByTestId('main-menu')).toHaveCount(0);

    // The room panel ends above the flight controls, which stay usable.
    await pressToolbar(page, 'chat');
    const panel = page.getByTestId('multiplayer-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveAttribute('data-ready', 'true');
    const panelBox = await panel.boundingBox();
    const stickBox = await page.getByTestId('touch-stick').boundingBox();
    const throttleBox = await page.getByTestId('touch-throttle').boundingBox();
    expect(panelBox).not.toBeNull();
    expect(stickBox).not.toBeNull();
    expect(throttleBox).not.toBeNull();
    if (panelBox === null || stickBox === null || throttleBox === null) {
      return;
    }
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(Math.min(stickBox.y, throttleBox.y));

    // Typing: the controls step aside and the keyboard comes up over the lower 336 px.
    const input = page.getByTestId('mp-chat-input');
    await input.tap();
    await expect(input).toBeFocused();
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await keyboard(336);
    const visibleBottom = 844 - 336;
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="game-root"]') as Element).getPropertyValue('--keyboard-inset')))
      .toBe('336px');
    await waitFrames(page, 3);
    for (const id of ['mp-chat-input', 'mp-chat-send', 'mp-chat-log']) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box, id).not.toBeNull();
      expect((box?.y ?? 0) + (box?.height ?? 0), `${id} above the keyboard`).toBeLessThanOrEqual(visibleBottom);
      expect(box?.y ?? -1, `${id} on screen`).toBeGreaterThanOrEqual(0);
    }
    const panelOpen = await panel.boundingBox();
    expect((panelOpen?.y ?? 0) + (panelOpen?.height ?? 0)).toBeLessThanOrEqual(visibleBottom);
    await input.pressSequentially('On final');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="mp-chat-line"][data-kind="chat"]').last()).toContainText('On final');
    const line = await page.locator('[data-testid="mp-chat-line"][data-kind="chat"]').last().boundingBox();
    expect((line?.y ?? 0) + (line?.height ?? 0), 'the new message is above the keyboard').toBeLessThanOrEqual(visibleBottom);

    // Keyboard down and the box left: the panel and the controls are back as they were.
    await keyboard(0);
    await input.blur();
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveAttribute('data-ready', 'true');
    const panelAfter = await panel.boundingBox();
    expect((panelAfter?.y ?? 0) + (panelAfter?.height ?? 0)).toBeLessThanOrEqual(Math.min(stickBox.y, throttleBox.y));
    await expectClean(page, watch);
  });

  test('hidden on a computer by default; Settings shows them ("Always") and hides them ("Never")', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Mouse device only.');
    const watch = await boot(page);
    await expect(page.getByTestId('hud')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);

    const choose = async (value: 'always' | 'never' | 'auto') => {
      await page.getByTestId('toolbar-settings').click();
      const dialog = page.getByTestId('settings-dialog');
      await dialog.locator('#settings-tab-controls').click();
      await dialog.getByTestId('settings-touch-controls').locator(`[data-value="${value}"]`).click();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    };

    await choose('always');
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    // They work with a mouse as well.
    const stick = await centre(page.getByTestId('touch-stick'));
    await page.mouse.move(stick.x, stick.y);
    await page.mouse.down();
    await page.mouse.move(stick.x + 50, stick.y, { steps: 4 });
    await waitFrames(page, 2);
    expect((await touchState(page)).roll).toBeGreaterThan(0.6);
    await page.mouse.up();
    expect((await touchState(page)).roll).toBe(0);
    await page.getByTestId('touch-flaps-down').click();
    expect((await controls(page)).flapIndex).toBe(1);

    // Kept across a reload.
    await page.reload();
    await page.waitForFunction(() => window.__openSkies?.ready === true, undefined, { timeout: 180_000 });
    await expect(page.getByTestId('touch-controls')).toBeVisible();

    await choose('never');
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await choose('auto');
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await expectClean(page, watch);
  });
});
