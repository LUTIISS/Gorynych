import { defineConfig, devices } from "@playwright/test";

/** The tests look at the built page: `pnpm build` first. */
const PORT = 5701;

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: "list",
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: { command: `node serve.ts ${PORT}`, url: `http://localhost:${PORT}` },
  projects: [
    { name: "chrome", use: { channel: "chrome", viewport: { width: 1440, height: 810 } } },
    { name: "safari", use: { browserName: "webkit", viewport: { width: 1440, height: 810 } } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
