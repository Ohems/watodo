import { defineConfig, devices } from '@playwright/test';

// Config for the promotional screenshot spec only. The main playwright.config.ts
// ignores e2e/screenshots.spec.ts (testIgnore) so normal E2E runs do not
// regenerate the committed images in docs/public/screenshots/. This config
// runs just that spec on chromium.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/screenshots.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    serviceWorkers: 'block',
    screenshot: 'off',
    reducedMotion: 'reduce',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run preview -- --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 120 * 1000,
    },
  ],
});
