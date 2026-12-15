/**
 * Renders the landmark thumbnails (public/thumbs/landmarks/<id>.jpg) in the running app: the
 * live open world (real terrain, satellite imagery, buildings) and our own landmark models,
 * with the camera pinned at a view of each landmark through the e2e hook (the landmark's
 * suggestedView from src/data/landmarks.ts; rules by kind for one without). Writes the manifest
 * src/components/landmarks/thumbs.ts, which records for every picture whether our 3D model was
 * loaded and shown when it was taken or the picture shows only terrain and buildings.
 *
 *   npm run dev                                   (or: npm run dev:isolated -- thumbs 3150)
 *   npm run build:thumbs                          all 50 landmarks
 *   npm run build:thumbs -- eiffel-tower uluru    only these (the others keep their pictures)
 *   npm run build:thumbs -- --url http://localhost:3150 --timeout 240
 *
 * Needs the internet (the open world's data servers) and a local dev server; a browser
 * through Playwright (headless Chromium, software WebGL: slow, about a minute per landmark).
 * Uses HTTPS_PROXY / https_proxy for the browser when set.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { LANDMARK_THUMBS, type LandmarkThumb } from '../src/components/landmarks/thumbs';
// The e2e hook's types (window.__openSkies), including the landmarks layer's part.
import type {} from '../src/engine/e2eHook';
import type {} from '../src/engine/world/landmarks/e2e';
import { LANDMARK_MODELS } from '../src/data/landmarkModels';
import { LANDMARKS, type Landmark } from '../src/data/landmarks';
import { geodesicDirect, geodesicInverse } from '../src/lib/geo/geodesic';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT_DIR = path.join(ROOT, 'public/thumbs/landmarks');
const MANIFEST = path.join(ROOT, 'src/components/landmarks/thumbs.ts');

const WIDTH = 480;
const HEIGHT = 270;
const MAX_BYTES = 40 * 1024;
const QUALITIES = [74, 66, 58, 50, 42];

interface Options {
  url: string;
  timeoutS: number;
  ids: string[];
  /** Prints where the camera was put. */
  verbose: boolean;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { url: 'http://localhost:3000', timeoutS: 240, ids: [], verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url') {
      options.url = (argv[++i] ?? '').replace(/\/+$/, '');
    } else if (arg === '--timeout') {
      options.timeoutS = Number(argv[++i]);
    } else if (arg === '--verbose') {
      options.verbose = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option ${arg}`);
    } else {
      options.ids.push(arg);
    }
  }
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(options.url)) {
    throw new Error(`--url must be a local dev server, e.g. http://localhost:3000 (got "${options.url}")`);
  }
  if (!(options.timeoutS > 0)) {
    throw new Error('--timeout must be a number of seconds');
  }
  const known = new Set(LANDMARKS.map((landmark) => landmark.id));
  const unknown = options.ids.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown landmark id(s): ${unknown.join(', ')}`);
  }
  return options;
}

interface ViewGeometry {
  /** Bearing from the landmark to the camera, degrees; default: the sunny side (south in the north, north in the south). */
  bearingDeg?: number;
  distanceM: number;
  /** Camera height above the landmark's ground ('target') or above the ground under the camera ('eye'). */
  heightM: number;
  heightAbove: 'target' | 'eye';
  /** The point looked at, metres above the landmark's ground. */
  targetM: number;
  /** From the landmark's suggestedView: the camera height is exactly `heightM` above the ground under it. */
  exact?: boolean;
}

/** For a landmark without a suggestedView: views that the rules below do not frame well (looked at in the pictures). */
const VIEW_OVERRIDES: Readonly<Record<string, ViewGeometry>> = {
  // A long bridge: from the bay side, across the whole span.
  'golden-gate-bridge': { bearingDeg: 100, distanceM: 1_700, heightM: 250, heightAbove: 'target', targetM: 80 },
  // Among skyscrapers the default eye (180 m up, 800 m out) lands inside a tower: stand above them.
  'las-vegas-strip': { bearingDeg: 195, distanceM: 2_200, heightM: 520, heightAbove: 'target', targetM: 60 },
  'burj-khalifa': { distanceM: 2_600, heightM: 520, heightAbove: 'target', targetM: 380 },
  'petronas-towers': { distanceM: 1_600, heightM: 420, heightAbove: 'target', targetM: 220 },
  'shanghai-bund': { bearingDeg: 190, distanceM: 2_200, heightM: 450, heightAbove: 'target', targetM: 80 },
};

/**
 * Where the camera stands and how high, by what the landmark is. The game's camera is wide (50
 * degrees vertical, about 80 across in a 16:9 picture), so the camera stands close.
 */
function viewGeometry(landmark: Landmark): ViewGeometry {
  // The landmark's own suggested view (src/data/landmarks.ts), chosen by looking at the place.
  const view = landmark.suggestedView;
  if (view !== undefined) {
    return {
      bearingDeg: (view.headingDeg + 180) % 360,
      distanceM: view.distanceM,
      heightM: view.aglM,
      heightAbove: 'eye',
      targetM: view.targetAglM,
      exact: true,
    };
  }
  const override = VIEW_OVERRIDES[landmark.id];
  if (override !== undefined) {
    return override;
  }
  const model = LANDMARK_MODELS[landmark.id];
  if (model !== undefined) {
    const r = model.boundingRadiusM;
    const height = model.boundsMax[1];
    return { distanceM: Math.min(2_500, Math.max(350, r * 1.5)), heightM: Math.max(90, height * 0.8), heightAbove: 'target', targetM: height * 0.4 };
  }
  switch (landmark.kind) {
    case 'structure':
      return { distanceM: 800, heightM: 180, heightAbove: 'target', targetM: 30 };
    case 'mixed':
      return { distanceM: 1_600, heightM: 350, heightAbove: 'target', targetM: 0 };
    case 'natural':
      // Mountains and canyons: from the ground nearby, looking at the place.
      return { distanceM: 9_000, heightM: 1_500, heightAbove: 'eye', targetM: 0 };
  }
}

/** Mid-morning local solar time on a spring day, so the sun lights the side the camera sees. */
function morningIso(lonDeg: number): string {
  const utcHours = 10.5 - lonDeg / 15;
  return new Date(Date.UTC(2026, 3, 20) + utcHours * 3_600_000).toISOString();
}

async function waitReady(page: Page, timeoutMs: number): Promise<void> {
  await page.waitForFunction(() => window.__openSkies?.ready === true, undefined, { timeout: timeoutMs });
}

async function groundAt(page: Page, latDeg: number, lonDeg: number, timeoutMs: number): Promise<number> {
  await page.evaluate(({ lat, lon }) => window.__openSkies?.ground.ensureLoaded(lat, lon, 300), { lat: latDeg, lon: lonDeg });
  const handle = await page.waitForFunction(
    ({ lat, lon }) => window.__openSkies?.terrain.heightAt(lat, lon) ?? null,
    { lat: latDeg, lon: lonDeg },
    { timeout: timeoutMs },
  );
  return Number(await handle.jsonValue());
}

interface Shot {
  jpeg: Buffer;
  quality: number;
  model: boolean;
  world: 'open' | 'offline';
}

async function render(page: Page, landmark: Landmark, timeoutMs: number, verbose: boolean): Promise<Shot> {
  const world = await page.evaluate(() => window.__openSkies?.worldMode ?? null);
  if (world !== 'open') {
    throw new Error(`the open world is not running (world mode ${String(world)}); is the internet reachable?`);
  }
  const geometry = viewGeometry(landmark);
  // Camera on the sunny side: south of the landmark in the northern hemisphere, north of it in the south.
  const bearingFromTarget = geometry.bearingDeg ?? (landmark.latDeg >= 0 ? 200 : 20);
  const eye = geodesicDirect(landmark.latDeg, landmark.lonDeg, bearingFromTarget, geometry.distanceM);
  const headingDeg = geodesicInverse(eye.latDeg, eye.lonDeg, landmark.latDeg, landmark.lonDeg).initialBearingDeg;

  await page.evaluate((iso) => window.__openSkies?.setTime(iso), morningIso(landmark.lonDeg));
  // The aircraft goes where the camera will be (the world loads around it), hidden and held still.
  await page.evaluate(() => window.__openSkies?.setRealtime(false));
  await page.evaluate(
    (request) => window.__openSkies?.spawn(request),
    { latDeg: eye.latDeg, lonDeg: eye.lonDeg, headingDeg, mode: 'air' as const, aglM: geometry.heightM },
  );
  await page.evaluate(() => window.__openSkies?.setAircraftVisible(false));

  const groundM = await groundAt(page, landmark.latDeg, landmark.lonDeg, timeoutMs);
  const eyeGroundM = await groundAt(page, eye.latDeg, eye.lonDeg, timeoutMs);
  const eyeHeightM = geometry.exact
    ? eyeGroundM + geometry.heightM
    : geometry.heightAbove === 'target'
      ? Math.max(groundM + geometry.heightM, eyeGroundM + 80)
      : Math.max(eyeGroundM + geometry.heightM, groundM + 200);
  const targetHeightM = groundM + geometry.targetM;
  const pitchDeg = (Math.atan2(targetHeightM - eyeHeightM, geometry.distanceM) * 180) / Math.PI;
  await page.evaluate((view) => window.__openSkies?.camera.pin(view), {
    latDeg: eye.latDeg,
    lonDeg: eye.lonDeg,
    heightM: eyeHeightM,
    headingDeg,
    pitchDeg,
  });
  if (verbose) {
    const status = await page.evaluate((id) => window.__openSkies?.landmarks?.status.find((s) => s.id === id) ?? null, landmark.id);
    console.log(
      `  ${landmark.id}: ground ${groundM.toFixed(0)} m, eye ${eye.latDeg.toFixed(5)},${eye.lonDeg.toFixed(5)} at ${eyeHeightM.toFixed(0)} m ` +
        `(${geometry.distanceM} m out on ${bearingFromTarget}°), heading ${headingDeg.toFixed(1)}°, pitch ${pitchDeg.toFixed(1)}°, ` +
        `model ${status === null ? 'not in range' : `${status.state} at ${status.distanceM.toFixed(0)} m, ground ${String(status.groundM)}`}`,
    );
  }

  let model = false;
  if (LANDMARK_MODELS[landmark.id] !== undefined) {
    model = await page
      .waitForFunction(
        (id) => window.__openSkies?.landmarks?.status.some((s) => s.id === id && s.state === 'shown') === true,
        landmark.id,
        { timeout: timeoutMs },
      )
      .then(() => true)
      .catch(() => false);
  }
  const settled = await page.evaluate((ms) => window.__openSkies?.waitForScenery(ms) ?? false, timeoutMs);
  if (!settled) {
    console.warn(`  ${landmark.id}: the scenery did not finish loading in time; taking the picture anyway`);
  }
  if (model) {
    model = await page.evaluate((id) => window.__openSkies?.landmarks?.status.some((s) => s.id === id && s.visible) === true, landmark.id);
  }
  const start = await page.evaluate(() => window.__openSkies?.frameCount ?? 0);
  await page.waitForFunction((n) => (window.__openSkies?.frameCount ?? 0) >= n, start + 4, { timeout: 60_000 });

  for (const quality of QUALITIES) {
    const jpeg = await page.screenshot({ type: 'jpeg', quality });
    if (jpeg.byteLength <= MAX_BYTES || quality === QUALITIES[QUALITIES.length - 1]) {
      return { jpeg, quality, model, world };
    }
  }
  throw new Error('unreachable');
}

function manifestSource(thumbs: Record<string, LandmarkThumb>): string {
  const entries = LANDMARKS.filter((landmark) => thumbs[landmark.id] !== undefined)
    .map((landmark) => `  ${JSON.stringify(landmark.id)}: ${JSON.stringify(thumbs[landmark.id])},`)
    .join('\n');
  return `/**
 * GENERATED by scripts/render-landmark-thumbs.ts; do not edit. The landmark thumbnails we
 * rendered from our own scenery and models (public/thumbs/landmarks/<id>.jpg), and what each
 * one shows. A landmark without an entry has no picture yet and its card says so.
 */

export interface LandmarkThumb {
  /** Served path, with a content hash for cache busting. */
  url: string;
  width: number;
  height: number;
  bytes: number;
  /** True when our own 3D model of the landmark was loaded when the picture was taken. */
  model: boolean;
  /** 'open': real terrain, satellite imagery and OSM buildings; 'offline': the bundled globe only. */
  world: 'open' | 'offline';
  /** When it was rendered (ISO date). */
  rendered: string;
}

export const LANDMARK_THUMBS: Readonly<Record<string, LandmarkThumb>> = {${entries === '' ? '' : `\n${entries}\n`}};
`;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const wanted = options.ids.length > 0 ? LANDMARKS.filter((landmark) => options.ids.includes(landmark.id)) : LANDMARKS;
  const timeoutMs = options.timeoutS * 1000;

  try {
    await fetch(options.url, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error(`No dev server at ${options.url}. Start one (npm run dev, or npm run dev:isolated -- thumbs 3150) and pass --url.`);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const thumbs: Record<string, LandmarkThumb> = { ...LANDMARK_THUMBS };
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  const browser = await chromium.launch({ proxy: proxy ? { server: proxy, bypass: 'localhost,127.0.0.1,::1' } : undefined });
  const failures: string[] = [];
  try {
    for (const landmark of wanted) {
      // A fresh page for every landmark, so one that hangs cannot spoil the next.
      const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
      // Only the 3D view: the HUD, toolbar, maps and credits are hidden in the picture, and so is
      // the dev server's overlay (a build error elsewhere in the app must not end up in a picture).
      await page.addInitScript(() => {
        const style = document.createElement('style');
        style.textContent = '[data-testid="game-root"] > :not(:first-child), nextjs-portal { visibility: hidden !important; }';
        document.addEventListener('DOMContentLoaded', () => document.head.append(style));
      });
      const started = Date.now();
      try {
        await page.goto(`${options.url}/?e2e=1&world=open`, { timeout: timeoutMs });
        await waitReady(page, timeoutMs);
        const shot = await render(page, landmark, timeoutMs, options.verbose);
        const file = path.join(OUT_DIR, `${landmark.id}.jpg`);
        await writeFile(file, shot.jpeg);
        const hash = createHash('sha256').update(shot.jpeg).digest('hex').slice(0, 10);
        thumbs[landmark.id] = {
          url: `/thumbs/landmarks/${landmark.id}.jpg?v=${hash}`,
          width: WIDTH,
          height: HEIGHT,
          bytes: shot.jpeg.byteLength,
          model: shot.model,
          world: shot.world,
          rendered: new Date().toISOString().slice(0, 10),
        };
        await writeFile(MANIFEST, manifestSource(thumbs));
        const what = LANDMARK_MODELS[landmark.id] === undefined ? 'terrain/buildings only (no model)' : shot.model ? 'our model shown' : 'model NOT shown';
        console.log(
          `${landmark.id}: ${(shot.jpeg.byteLength / 1024).toFixed(1)} KB (q${shot.quality}), ${what}, ${((Date.now() - started) / 1000).toFixed(0)} s`,
        );
      } catch (error) {
        failures.push(landmark.id);
        console.error(`${landmark.id}: FAILED: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(MANIFEST, manifestSource(thumbs));
  console.log(`\n${wanted.length - failures.length} of ${wanted.length} rendered.${failures.length > 0 ? ` Failed: ${failures.join(' ')}` : ''}`);
  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
