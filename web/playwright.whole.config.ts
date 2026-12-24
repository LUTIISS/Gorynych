import { defineConfig, devices } from "@playwright/test";

const chrome = {
  browserName: "chromium" as const,
  channel: "chrome",
  // The address outside has a certificate of our own. A service worker is not started there otherwise.
  launchOptions: { args: ["--ignore-certificate-errors"] },
};

// The machines of GitHub draw every frame without a graphics card, several times slower than any Mac.
const slow = process.env.CI ? 4 : 1;

// The real service with programs that only pretend, on ports 5296 and 5297 (tests/whole/desk.ts).
export default defineConfig({
  testDir: "tests/whole",
  outputDir: "test-results",
  globalSetup: "./tests/whole/build.ts",
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  timeout: 45_000 * slow,
  expect: { timeout: 10_000 * slow },
  // Once more there, and the report calls it flaky. On a Mac every failure counts.
  retries: process.env.CI ? 1 : 0,
  use: { locale: "ru-RU", timezoneId: "Europe/Moscow", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...chrome, viewport: { width: 1280, height: 800 } } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
