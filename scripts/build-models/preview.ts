/**
 * Preview renderer for generated GLB models (aircraft and landmarks).
 *
 *   npx tsx scripts/build-models/preview.ts <file.glb> --out <dir>
 *        [--views front-quarter,side,top,...] [--size 1024x768] [--name <prefix>]
 *        [--rotate <node>=<ax>,<ay>,<az>,<deg>]... [--hide <node>]... [--focus <x>,<y>,<z>,<radius>] [--port 3210]
 *        [--no-label]
 *
 * Renders the model with three.js in headless Chromium (Playwright) under neutral studio
 * lighting, on a ground grid with a scale bar, and writes one PNG per view:
 * `<dir>/<prefix>-<view>.png` (prefix defaults to the GLB file name).
 *
 * Views: front-quarter, rear-quarter, side, top, front, rear, bottom, low-quarter.
 * `--rotate` poses a named node before rendering (repeatable): rotation of <deg> degrees
 * about the given axis in the node's local frame, e.g. `--rotate gear_nose=-1,0,0,100`.
 * `--hide` hides a named node (e.g. a fighter's afterburner flame) for the picture.
 * `--focus` frames a sphere (model coordinates, metres) instead of the whole model, for
 * close-ups of a detail. `--no-label` leaves out the scale caption (picker thumbnails).
 * Back faces are culled, so inside-out triangles show up as holes.
 */

import { createServer, type Server } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const THREE_DIR = join(ROOT, 'node_modules', 'three');

export const VIEWS = ['front-quarter', 'rear-quarter', 'side', 'top', 'front', 'rear', 'bottom', 'low-quarter'] as const;
export type ViewName = (typeof VIEWS)[number];

export interface NodeRotation {
  node: string;
  axis: [number, number, number];
  deg: number;
}

export interface PreviewOptions {
  file: string;
  outDir: string;
  views?: ViewName[];
  width?: number;
  height?: number;
  name?: string;
  rotations?: NodeRotation[];
  /** Nodes to hide. */
  hidden?: string[];
  /** Frame this sphere [x, y, z, radius] instead of the whole model. */
  focus?: [number, number, number, number];
  port?: number;
  /** Leave out the scale caption. */
  noLabel?: boolean;
}

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; background: #dde1e6; overflow: hidden; }
  canvas { display: block; }
  #label { position: fixed; left: 12px; bottom: 10px; font: 600 14px/1.3 system-ui, sans-serif; color: #1d2630;
           background: rgba(255,255,255,.78); padding: 4px 8px; border-radius: 4px; }
</style>
<script type="importmap">{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }</script>
</head><body><div id="label"></div>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdde1e6);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;
scene.add(new THREE.HemisphereLight(0xffffff, 0x7c828a, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.7);
key.position.set(0.6, 1, 0.8);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.35);
fill.position.set(-0.7, 0.3, -0.6);
scene.add(fill);

const camera = new THREE.PerspectiveCamera(18, window.innerWidth / window.innerHeight, 0.1, 5000);
const ground = new THREE.Group();
scene.add(ground);
let centre = new THREE.Vector3();
let corners = [];

const DIRECTIONS = {
  'front-quarter': [0.78, 0.42, 1.0],
  'rear-quarter': [-0.8, 0.4, -1.0],
  'side': [1, 0.04, 0],
  'top': [0, 1, 0],
  'front': [0, 0.06, 1],
  'rear': [0, 0.08, -1],
  'bottom': [0, -1, 0],
  'low-quarter': [0.7, -0.28, 1.0],
};

function nice(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}

window.__load = async (rotations, focus, hidden) => {
  const gltf = await new GLTFLoader().loadAsync('/model.glb');
  scene.add(gltf.scene);
  const missing = [];
  for (const name of hidden) {
    const node = gltf.scene.getObjectByName(name);
    if (!node) { missing.push(name); continue; }
    node.visible = false;
  }
  for (const r of rotations) {
    const node = gltf.scene.getObjectByName(r.node);
    if (!node) { missing.push(r.node); continue; }
    node.quaternion.setFromAxisAngle(new THREE.Vector3(...r.axis).normalize(), r.deg * Math.PI / 180);
  }
  gltf.scene.updateMatrixWorld(true);
  // Bounds of the visible meshes only (hidden nodes do not count).
  const box = new THREE.Box3();
  gltf.scene.traverseVisible((o) => {
    if (o.isMesh) box.union(new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(o.matrixWorld));
  });
  const size = box.getSize(new THREE.Vector3());
  const extent = Math.max(size.x, size.z);
  const cell = nice(extent / 12);
  const half = Math.ceil((extent * 0.6) / cell) * cell;
  const grid = new THREE.GridHelper(half * 2, (half * 2) / cell, 0x55606c, 0x9aa3ad);
  grid.position.set(Math.round(centre.x / cell) * cell, box.min.y, Math.round(centre.z / cell) * cell);
  ground.add(grid);
  // Scale bar: alternating dark / light segments lying on the ground beside the model.
  const barLength = nice(extent / 3);
  const segments = 5;
  for (let i = 0; i < segments; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(barLength / segments, extent * 0.004, extent * 0.012),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x1d2630 : 0xf4f6f8 }),
    );
    seg.position.set(box.max.x - barLength + (i + 0.5) * (barLength / segments), box.min.y + extent * 0.002, box.max.z + extent * 0.04);
    ground.add(seg);
  }
  document.getElementById('label').textContent =
    'scale bar ' + barLength + ' m (' + segments + ' segments), grid ' + cell + ' m, size ' +
    size.x.toFixed(1) + ' x ' + size.y.toFixed(1) + ' x ' + size.z.toFixed(1) + ' m';
  const framed = focus
    ? new THREE.Box3(
        new THREE.Vector3(focus[0] - focus[3], focus[1] - focus[3], focus[2] - focus[3]),
        new THREE.Vector3(focus[0] + focus[3], focus[1] + focus[3], focus[2] + focus[3]),
      )
    : box;
  centre = framed.getCenter(new THREE.Vector3());
  corners = [];
  for (const x of [framed.min.x, framed.max.x])
    for (const y of [framed.min.y, framed.max.y])
      for (const z of [framed.min.z, framed.max.z]) corners.push(new THREE.Vector3(x, y, z));
  return { missing, size: size.toArray() };
};

window.__render = (view) => {
  const d = new THREE.Vector3(...DIRECTIONS[view]).normalize();
  const up = Math.abs(d.y) > 0.99 ? new THREE.Vector3(0, 0, d.y > 0 ? 1 : -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, d).normalize();
  const camUp = new THREE.Vector3().crossVectors(d, right).normalize();
  const tanV = Math.tan((camera.fov * Math.PI) / 360);
  const tanH = tanV * camera.aspect;
  // Smallest distance at which every corner of the framed box is inside the view (4 % margin).
  let distance = 0;
  for (const corner of corners) {
    const rel = corner.clone().sub(centre);
    const depth = rel.dot(d);
    distance = Math.max(distance, depth + Math.abs(rel.dot(right)) / (tanH * 0.96), depth + Math.abs(rel.dot(camUp)) / (tanV * 0.96));
  }
  camera.position.copy(centre).addScaledVector(d, distance);
  camera.up.copy(up);
  camera.near = Math.max(0.05, distance * 0.02);
  camera.far = distance * 20 + 1000;
  camera.updateProjectionMatrix();
  camera.lookAt(centre);
  ground.visible = d.y > -0.05;
  renderer.render(scene, camera);
};
</script></body></html>`;

const MIME: Record<string, string> = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

function serve(file: string, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    const send = (path: string, type: string): void => {
      readFile(path).then(
        (data) => {
          res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
          res.end(data);
        },
        () => {
          res.writeHead(404);
          res.end('not found');
        },
      );
    };
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGE);
    } else if (url === '/model.glb') {
      send(file, MIME['.glb']);
    } else if (url.startsWith('/three/')) {
      const path = normalize(join(THREE_DIR, url.slice('/three/'.length)));
      if (!path.startsWith(THREE_DIR)) {
        res.writeHead(403);
        res.end();
        return;
      }
      send(path, MIME[extname(path)] ?? 'application/octet-stream');
    } else {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}

/** Render the requested views; returns the PNG paths written. */
export async function renderPreview(options: PreviewOptions): Promise<string[]> {
  const views = options.views ?? ['front-quarter', 'side', 'top'];
  const width = options.width ?? 1024;
  const height = options.height ?? 768;
  const prefix = options.name ?? basename(options.file, extname(options.file));
  const port = options.port ?? 3210;
  await mkdir(options.outDir, { recursive: true });
  const server = await serve(resolve(options.file), port);
  const browser = await chromium.launch();
  const written: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction('typeof window.__load === "function"', undefined, { timeout: 60_000 });
    if (options.noLabel === true) await page.evaluate(`document.getElementById('label').style.display = 'none'`);
    const info = (await page.evaluate(
      `window.__load(${JSON.stringify(options.rotations ?? [])}, ${JSON.stringify(options.focus ?? null)}, ${JSON.stringify(options.hidden ?? [])})`,
    )) as {
      missing: string[];
    };
    if (info.missing.length > 0) throw new Error(`nodes not found in ${options.file}: ${info.missing.join(', ')}`);
    for (const view of views) {
      await page.evaluate(`window.__render(${JSON.stringify(view)})`);
      const path = join(options.outDir, `${prefix}-${view}.png`);
      await page.screenshot({ path });
      written.push(path);
    }
    if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
  } finally {
    await browser.close();
    await new Promise<void>((done) => server.close(() => done()));
  }
  return written;
}

function parseArgs(argv: string[]): PreviewOptions {
  let file: string | undefined;
  let outDir: string | undefined;
  const options: Partial<PreviewOptions> = { rotations: [], hidden: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value after ${a}`);
      return v;
    };
    if (a === '--out') outDir = next();
    else if (a === '--views') {
      options.views = next()
        .split(',')
        .map((v) => {
          if (!(VIEWS as readonly string[]).includes(v)) throw new Error(`unknown view ${v}; use ${VIEWS.join(', ')}`);
          return v as ViewName;
        });
    } else if (a === '--size') {
      const m = /^(\d+)x(\d+)$/.exec(next());
      if (!m) throw new Error('--size expects <width>x<height>');
      options.width = Number(m[1]);
      options.height = Number(m[2]);
    } else if (a === '--name') options.name = next();
    else if (a === '--port') options.port = Number(next());
    else if (a === '--rotate') {
      const m = /^([^=]+)=(-?[\d.eE+-]+),(-?[\d.eE+-]+),(-?[\d.eE+-]+),(-?[\d.eE+-]+)$/.exec(next());
      if (!m) throw new Error('--rotate expects <node>=<ax>,<ay>,<az>,<deg>');
      options.rotations?.push({ node: m[1], axis: [Number(m[2]), Number(m[3]), Number(m[4])], deg: Number(m[5]) });
    } else if (a === '--hide') {
      options.hidden?.push(next());
    } else if (a === '--focus') {
      const v = next().split(',').map(Number);
      if (v.length !== 4 || v.some((n) => !Number.isFinite(n))) throw new Error('--focus expects <x>,<y>,<z>,<radius>');
      options.focus = [v[0], v[1], v[2], v[3]];
    } else if (a === '--no-label') options.noLabel = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else file = a;
  }
  if (!file || !outDir) {
    throw new Error('usage: preview.ts <file.glb> --out <dir> [--views a,b] [--size WxH] [--name p] [--rotate node=x,y,z,deg] [--hide node] [--focus x,y,z,r]');
  }
  return { ...options, file, outDir };
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  renderPreview(parseArgs(process.argv.slice(2))).then(
    (paths) => {
      for (const p of paths) process.stdout.write(`${p}\n`);
    },
    (err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    },
  );
}
