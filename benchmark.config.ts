import { defineConfig } from "@playwright/test"

const baseURL = "http://127.0.0.1:45373/"
export default defineConfig({
  testDir: "tests/benchmark",
  timeout: 360000,
  workers: 1,
  reporter: "list",
  use: { baseURL, browserName: "chromium", serviceWorkers: "block" },
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 45373 --strictPort",
    url: baseURL,
  },
})
