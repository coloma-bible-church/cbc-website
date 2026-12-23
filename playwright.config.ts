import { defineConfig, devices } from '@playwright/test'

// Not 3000, where a developer's `pnpm dev` may be running on a database with other content
const port = '3100'

/** The browser tests (README.md): run `pnpm build:ci` first. See tests/e2e/server.mjs. */
export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  // No retries: a test that passes only the second time needs fixing
  reporter: 'list',
  // Room for a busy runner to make a page for the first time
  expect: { timeout: 15_000 },
  use: { baseURL: `http://localhost:${port}` },
  // Playwright's headless shell of Chromium: all CI installs
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node tests/e2e/server.mjs',
    env: { E2E_PORT: port },
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 180_000,
  },
})
