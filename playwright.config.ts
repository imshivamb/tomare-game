import { defineConfig } from '@playwright/test';

/**
 * End-to-end: the built client in real Chrome (the system install, nothing downloaded), with the
 * Devvit /api routes mocked from the real server logic (tests/e2e/fixtures.ts).
 * `npm run test:e2e` builds, serves dist/client on :8765 and runs every spec on a 390×844 phone,
 * a 360×800 phone and a desktop window.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:8765', channel: 'chrome', deviceScaleFactor: 2, screenshot: 'only-on-failure' },
  outputDir: 'tests/e2e/.results',
  webServer: {
    command: 'npx vite build && node tests/e2e/serve.mjs',
    url: 'http://localhost:8765/game.html',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'phone-390', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'phone-360', use: { viewport: { width: 360, height: 800 }, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
