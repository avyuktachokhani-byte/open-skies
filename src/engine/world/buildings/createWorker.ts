/**
 * Starts the buildings worker (browser only). In its own file because `import.meta.url` is what
 * tells the bundler to build worker.ts as a worker entry, and modules that use `import.meta`
 * cannot be loaded by tools that compile to CommonJS (the Playwright runner).
 */
export function createBuildingsWorker(): Worker | null {
  if (typeof Worker === 'undefined') {
    return null;
  }
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'open-skies-buildings' });
}
