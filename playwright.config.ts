import { defineConfig } from '@playwright/test'

const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'chrome'
const externalBaseURL = process.env.PLAYWRIGHT_BASE_URL
const baseURL = externalBaseURL ?? 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    channel,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer:
    externalBaseURL === undefined
      ? {
          command: 'npm run preview -- --port 4173 --strictPort',
          url: 'http://127.0.0.1:4173',
          reuseExistingServer: false,
          timeout: 120_000,
        }
      : undefined,
  projects: [
    {
      name: 'desktop-chrome',
      use: { viewport: { width: 1280, height: 900 } },
    },
    {
      name: 'mobile-chrome',
      use: {
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})
