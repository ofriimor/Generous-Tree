import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3200);
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  use: { actionTimeout: 20_000, baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${port}`, locale: "he-IL", timezoneId: "Asia/Jerusalem", launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : undefined },
  projects: [
    { name: "mobile", use: { ...devices["iPhone 13"], browserName: "chromium" } },
    { name: "desktop", use: { viewport: { width: 1360, height: 900 } } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npm run start -- -p ${port}`, port, reuseExistingServer: true, timeout: 120_000, env: { DEMO_MODE: "true" } },
});
