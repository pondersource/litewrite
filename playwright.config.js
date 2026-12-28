const os = require('os')
const path = require('path')
const { defineConfig, devices } = require('@playwright/test')

const browser = {
  ...devices['Desktop Chrome'],
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH
  }
}

const app = (port, env) => ({
  command: `npm run dev -- --port ${port}`,
  env,
  url: `http://localhost:${port}`,
  reuseExistingServer: !process.env.CI,
  timeout: 120 * 1000
})

module.exports = defineConfig({
  // Keep test artifacts outside the repo: webpack-dev-server serves the repo
  // root as static content, and writes under it during a run would trigger
  // spurious live-reloads mid-test.
  outputDir: path.join(os.tmpdir(), 'litewrite-playwright-results'),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  expect: {
    timeout: 10 * 1000
  },
  use: {
    trace: 'on-first-retry'
  },
  projects: [
    {
      name: 'smoke',
      testDir: './tests/smoke',
      use: { ...browser, baseURL: 'http://localhost:8000' }
    },
    {
      name: 'stub',
      testDir: './tests/stub',
      use: { ...browser, baseURL: 'http://localhost:8240', serviceWorkers: 'block' }
    }
  ],
  webServer: [
    app(8000),
    // RS_STUB replaces rs.js with tests/rs-stub, see scripts/webpack.config.js.
    app(8240, { RS_STUB: '1' })
  ]
})
