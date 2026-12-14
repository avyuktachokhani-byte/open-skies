// Copies the static runtime assets CesiumJS loads by URL (web workers, wasm decoders, bundled
// imagery/textures, widget CSS) from the installed package into public/cesium, where the app
// serves them as CESIUM_BASE_URL (see src/lib/config.ts). Runs as `predev` and `prebuild`.
// public/cesium is gitignored; a stamp file makes repeat runs a no-op for the same version.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules', 'cesium', 'Build', 'Cesium');
const target = path.join(root, 'public', 'cesium');
const stampFile = path.join(target, '.version');
const directories = ['Workers', 'ThirdParty', 'Assets', 'Widgets'];

async function main() {
  const pkg = JSON.parse(await readFile(path.join(root, 'node_modules', 'cesium', 'package.json'), 'utf8'));
  const stamp = `${pkg.version}:${directories.join(',')}`;

  if (existsSync(stampFile) && (await readFile(stampFile, 'utf8')) === stamp) {
    return;
  }

  for (const dir of directories) {
    if (!existsSync(path.join(source, dir))) {
      throw new Error(`Cesium build directory is missing: ${path.join(source, dir)}. Run npm install.`);
    }
  }

  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const dir of directories) {
    await cp(path.join(source, dir), path.join(target, dir), { recursive: true });
  }
  await writeFile(stampFile, stamp);
  process.stdout.write(`copy-cesium: copied Cesium ${pkg.version} static assets to public/cesium\n`);
}

main().catch((error) => {
  process.stderr.write(`copy-cesium failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
