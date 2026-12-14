/**
 * Starts the terrain worker (browser only). In its own file because `import.meta.url` is what
 * tells the bundler to build terrainWorker.ts as a worker entry, and modules that use
 * `import.meta` cannot be loaded by tools that compile to CommonJS (the Playwright runner,
 * which imports the pure parts of the terrain code).
 */
export function createTerrainWorker(): Worker | null {
  if (typeof Worker === 'undefined') {
    return null;
  }
  return new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module', name: 'open-skies-terrain' });
}
