import { defineConfig, devices } from "@playwright/test";
import { pretendMicrophone } from "./tests/mock/microphone.ts";

// The Chrome of this Mac as it is: the ready-made description of a desktop pretends to be Windows.
const chrome = { browserName: "chromium", channel: "chrome", launchOptions: { args: pretendMicrophone() } } as const;

// The machines of GitHub draw every frame without a graphics card, several times slower than any Mac.
const slow = process.env.CI ? 4 : 1;

// These walk through every screen in every look, and take longer than all others together. On GitHub they are parts of their own
// (.github/workflows/tests.yml): WALKS=only and WALKS=none. Without a word all of them run.
const walks = ["a11y.spec.ts", "layout.spec.ts"];
const pictures = "shots.spec.ts";
const { WALKS } = process.env;
const wanted = WALKS === "only" ? { testMatch: walks } : { testIgnore: WALKS === "none" ? [pictures, ...walks] : pictures };

// The tests live in the early afternoon, whenever and wherever they run: around midnight "two hours ago" is yesterday, and names of days stand
// where a test looks for a time. In the names of these zones the sign is the other way round.
const ahead = 14 - new Date().getUTCHours();
const timezoneId = `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`;

// Every worker has a pretend Mac of its own, on a port from 5290 to 5293 (tests/e2e/setup.ts).
// The projects run one after another (package.json), so there is never more than one kind of browser at a time.
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  fullyParallel: true,
  workers: 2,
  // There the names of the red ones stand on the page of the run as well.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: 30_000 * slow,
  expect: { timeout: 6000 * slow },
  // Once more there, and the report calls it flaky. On a Mac every failure counts.
  retries: process.env.CI ? 1 : 0,
  use: {
    locale: "ru-RU",
    timezoneId,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", ...wanted, use: { ...chrome, viewport: { width: 1280, height: 800 } } },
    { name: "iphone", ...wanted, use: { ...devices["iPhone 15"] } },
    {
      name: "shots-wide",
      testMatch: pictures,
      // A locked frame has a process of its own, and there Chrome does not know that the screen is only pretended to be so sharp.
      use: { ...chrome, launchOptions: { args: [...pretendMicrophone(), "--disable-features=IsolateSandboxedIframes"] }, deviceScaleFactor: 2 },
    },
    { name: "shots-touch", testMatch: pictures, use: { ...devices["iPhone 15"], deviceScaleFactor: 2 } },
  ],
});
