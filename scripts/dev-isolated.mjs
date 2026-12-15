#!/usr/bin/env node
/**
 * Starts a local `next dev` with its own build directory (.next-<name>) and its own tsconfig
 * (tsconfig.isolated-<name>.json, git-ignored, extending the project's), so several dev servers can run at once without sharing
 * Next's dev lock or rewriting tsconfig.json.
 *
 *   npm run dev:isolated -- <name> <port>
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [name, port] = process.argv.slice(2);
if (!name || !/^[a-z0-9-]+$/.test(name) || !port || !/^\d+$/.test(port)) {
  console.error('usage: npm run dev:isolated -- <name> <port>   (name: lowercase letters, digits, dashes)');
  process.exit(2);
}
const distDir = `.next-${name}`;
const tsconfig = `tsconfig.isolated-${name}.json`;
mkdirSync(distDir, { recursive: true });
writeFileSync(
  tsconfig,
  `${JSON.stringify(
    {
      extends: './tsconfig.json',
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '**/*.mts', `${distDir}/types/**/*.ts`, `${distDir}/dev/types/**/*.ts`],
      exclude: ['node_modules'],
    },
    null,
    2,
  )}\n`,
);
const child = spawn('npx', ['next', 'dev', '-p', port], {
  stdio: 'inherit',
  env: { ...process.env, OPEN_SKIES_DIST_DIR: distDir, OPEN_SKIES_TSCONFIG: tsconfig },
});
const stop = (signal) => child.kill(signal);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
