import { randomUUID } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

process.env.AETHER_TEST_INVITE ??= randomUUID();
const baseURL = "http://localhost:3174";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: true,
  timeout: 90_000,
  use: { baseURL, actionTimeout: 10_000, screenshot: "only-on-failure" },
  webServer: {
    command: "tsx e2e/server.ts",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "phone",
      use: {
        ...devices["iPhone 13"],
        reducedMotion: "reduce",
        baseURL: "https://localhost:3175",
        ignoreHTTPSErrors: true,
      },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1024, height: 768 } } },
  ],
});
