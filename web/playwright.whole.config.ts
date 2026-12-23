import { defineConfig, devices } from "@playwright/test";

const chrome = { browserName: "chromium", channel: "chrome" } as const;

// The real service with programs that only pretend, on ports 5296 and 5297 (tests/whole/desk.ts).
export default defineConfig({
  testDir: "tests/whole",
  outputDir: "test-results",
  globalSetup: "./tests/whole/build.ts",
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: { locale: "ru-RU", timezoneId: "Europe/Moscow", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...chrome, viewport: { width: 1280, height: 800 } } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
