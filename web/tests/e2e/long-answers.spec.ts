import { expect, test } from "./setup.ts";

test.skip(({ browserName }) => browserName !== "chromium", "only Chrome tells how long the page was busy at a time");

/** What the page was busy with at a time, in milliseconds from its opening. */
type Busy = { from: number; ms: number };

/** Whatever follows so soon after another belongs to the same drawing: reading the text, laying it out, painting it. */
const BREATH = 80;

test("a long table leaves the page time for whoever scrolls and types while it is written", async ({ page, context, core }) => {
  test.setTimeout(90_000);
  await page.goto(`${core.url}/chat/video`);
  const member = core.actor("video");
  const row = (words: string) => `| ${words} | \`src/view.ts\` | 12 | 14 |\n`;
  const rows = Array.from({ length: 500 }, (_, place) => row(`строка ${place}`)).join("");
  member.write(`| Где | Файл | Было | Стало |\n| --- | --- | --- | --- |\n${rows}`);
  const last = page.getByRole("table").getByRole("row").last();
  await expect(last).toContainText("строка 499");
  await page.evaluate(() => {
    const all: { from: number; ms: number }[] = [];
    Object.assign(window, { all });
    new PerformanceObserver((list) => list.getEntries().forEach(({ startTime, duration }) => all.push({ from: startTime, ms: duration }))).observe({
      type: "longtask",
    });
  });
  // As slow as a phone: to read all of it takes longer than the pause between two drawings.
  const tools = await context.newCDPSession(page);
  await tools.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  // Whole turns of drawing and resting are measured, so that it is the same on a slow machine, where each of them takes seconds.
  let all: Busy[] = [];
  const begins = () => {
    const found: number[] = [];
    let end = -BREATH;
    for (const { from, ms } of all) {
      if (from - end > BREATH) found.push(from);
      end = from + ms;
    }
    return found;
  };
  let more = 0;
  for (const until = Date.now() + 60_000; begins().length < 5 && Date.now() < until; more += 1) {
    member.write(row(`ещё ${more}`));
    await new Promise((done) => setTimeout(done, 50));
    if (more % 10 === 9) all = await page.evaluate(() => (window as unknown as { all: Busy[] }).all);
  }
  await tools.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const turns = begins();
  expect(turns.length, "it rests between two drawings").toBeGreaterThan(4);
  // The first one may have begun before anybody looked.
  const [, from = 0] = turns;
  const to = turns.at(-1) ?? 0;
  const busy = all.filter((one) => one.from >= from && one.from < to).reduce((sum, { ms }) => sum + ms, 0);
  expect(busy / (to - from), "of the time the page was busy with it").toBeLessThan(0.45);
  await expect(last).toContainText(`ещё ${more - 1}`);
});
