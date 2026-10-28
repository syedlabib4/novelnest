import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests", testMatch: "**/*.spec.ts", timeout: 120000, fullyParallel: false, workers: 1,
  expect: { timeout: 15000 },
  use: { baseURL: "http://127.0.0.1:3000", channel: "chrome", viewport: { width: 1440, height: 1050 }, trace: "retain-on-failure" },
  reporter: "list",
  webServer: { command: "node scripts/preview.mjs --local-only", url: "http://127.0.0.1:3000", reuseExistingServer: true, timeout: 30000 },
});
