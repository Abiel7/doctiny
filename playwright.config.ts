import { defineConfig } from "@playwright/test"

const baseURL = "http://127.0.0.1:45371/local/"

export default defineConfig({
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 45371 --strictPort --base /local/",
    url: baseURL,
    reuseExistingServer: false,
  },
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 45000 },
  reporter: "list",
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
})
