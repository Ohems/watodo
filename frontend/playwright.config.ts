import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  // The promotional screenshot spec regenerates committed images in
  // docs/public/screenshots/ on every run, so it is excluded from the normal
  // E2E suite. Run it explicitly with `npm run test:e2e:screenshots -w frontend`
  // (uses playwright.screenshots.config.ts, which does not ignore it).
  testIgnore: '**/screenshots.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // Every E2E test must complete within 20 seconds. This keeps the suite fast
  // and catches tests that hang on missing elements or slow API mocks.
  timeout: 20_000,
  expect: {
    timeout: 5_000,
  },
  reporter: 'html',
  use: {
    // The E2E tests run against a dedicated `vite preview` instance on its
    // own port, so they never clash with a dev server the developer may be
    // running on 5173.
    baseURL: 'http://localhost:4173',
    // The app registers a service worker (PWA installability + push). Block it
    // in tests so API calls stay interceptable by page.route mocks; push UI
    // tests stub navigator.serviceWorker themselves via addInitScript.
    serviceWorkers: 'block',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Emulate prefers-reduced-motion: Mantine disables its transitions under
    // reduced motion, so Playwright's actionability checks (which wait for
    // elements to stop animating) resolve immediately instead of waiting out
    // every CSS transition.
    reducedMotion: 'reduce',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      // Dedicated frontend for the tests: the production build in dist/
      // served by `vite preview` on port 4173. The build is NOT part of this
      // command on purpose: building on every `playwright test` invocation is
      // slow. Build once before running the tests (`npm run build -w frontend`,
      // or just use `npm run test:e2e -w frontend`, which builds first). The
      // server is always started fresh, never reusing another instance.
      command: 'npm run preview -- --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 120 * 1000,
    },
  ],
});
