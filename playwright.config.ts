import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests. Against a deployment: PLAYWRIGHT_BASE_URL=https://... npx playwright test
 * Locally (no variable): a dev server is started on port 3100, or an already running one is reused.
 *
 * Timeouts are generous because CI machines render WebGL in software (a few frames per second).
 */
const PORT = 3100;
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalBaseUrl ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  timeout: 240_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    actionTimeout: 30_000,
    navigationTimeout: 120_000,
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        // `npm run dev` runs the predev hook first, which publishes Cesium's static assets.
        command: `npm run dev -- -p ${PORT}`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 240_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
  projects: [
    {
      name: 'desktop',
      use: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
    },
    {
      name: 'mobile',
      use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
    },
  ],
});
