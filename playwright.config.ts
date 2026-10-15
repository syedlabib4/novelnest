import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests", timeout: 120000, fullyParallel: false, workers: 1,
  expect: { timeout: 15000 },
  use: { baseURL: "http://127.0.0.1:3000", channel: "chrome", viewport: { width: 1440, height: 1050 }, trace: "retain-on-failure" },
  reporter: "list",
  webServer: { command: "node node_modules/serve/build/main.js out -l 3000", url: "http://127.0.0.1:3000", reuseExistingServer: true, timeout: 30000 },
});
