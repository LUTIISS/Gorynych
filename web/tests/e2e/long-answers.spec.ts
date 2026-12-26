import { expect, test } from "./setup.ts";

test.skip(({ browserName }) => browserName !== "chromium", "only Chrome tells how long the page was busy at a time");

test("a long table leaves the page time for whoever scrolls and types while it is written", async ({ page, context, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const member = core.actor("video");
  const row = (words: string) => `| ${words} | \`src/view.ts\` | 12 | 14 |\n`;
  const rows = Array.from({ length: 500 }, (_, place) => row(`строка ${place}`)).join("");
  member.write(`| Где | Файл | Было | Стало |\n| --- | --- | --- | --- |\n${rows}`);
  const last = page.getByRole("table").getByRole("row").last();
  await expect(last).toContainText("строка 499");
  await page.evaluate(() => {
    const busy = { ms: 0 };
    Object.assign(window, { busy });
    new PerformanceObserver((list) => list.getEntries().forEach(({ duration }) => (busy.ms += duration))).observe({ type: "longtask" });
  });
  // As slow as a phone, so that it is the same on every machine: to read all of it takes longer than the pause between two drawings.
  const tools = await context.newCDPSession(page);
  await tools.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const from = Date.now();
  for (let more = 0; more < 60; more += 1) {
    member.write(row(`ещё ${more}`));
    await new Promise((done) => setTimeout(done, 50));
  }
  const share = (await page.evaluate(() => (window as unknown as { busy: { ms: number } }).busy.ms)) / (Date.now() - from);
  await tools.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  expect(share, "of the time the page was busy with it").toBeLessThan(0.55);
  await expect(last).toContainText("ещё 59");
});
