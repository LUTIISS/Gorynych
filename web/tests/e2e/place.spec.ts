import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { expect, ROUNDS, test } from "./setup.ts";
import { boxOf, lanes, leftBelow, messages, send, thread } from "./steps.ts";

const down = (page: Page) => page.getByRole("button", { name: "Вниз", exact: true });
const news = (page: Page) => page.getByRole("button", { name: "Новое ниже", exact: true });
const isAtEnd = (page: Page) => expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
const placeOf = (page: Page) => thread(page).evaluate((view) => view.scrollTop);

const lines = (count: number, word: string, more = "") =>
  Array.from({ length: count }, (_, line) => `${word} ${line}.${more}`).join("\n\n");

async function open(page: Page, core: MockCore) {
  await page.goto(`${core.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
}

/** The person scrolls with a wheel, and the page has heard of it. */
const scroll = (page: Page, by: number) =>
  thread(page).evaluate(async (view, by) => {
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: by }));
    view.scrollBy(0, by);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  }, by);

/** One question, a short answer to it and a long one. */
async function shortAndLong(page: Page, core: MockCore, short: string, long: string) {
  await open(page, core);
  await send(page, "Сравните");
  await expect(messages(page).last()).toContainText("Сравните");
  const [claude, codex] = [core.actor("long", 0), core.actor("long", 1)];
  claude.say(short);
  claude.finish();
  codex.say(long);
  codex.finish();
  // At its end the chat is before anything has come as well.
  for (const words of [short, long]) await expect(page.getByText(words.split("\n\n").at(-1)!, { exact: true })).toBeAttached();
  await isAtEnd(page);
}

test.describe("beside a longer answer", () => {
  test.skip(({ isMobile }) => isMobile, "on a phone the answers stand one under another");

  test("a short one stays in sight until the longer one is over", async ({ page, long }) => {
    await shortAndLong(page, long, "Коротко: берём второй вариант.", lines(90, "Строка"));
    const [short, longer] = [lanes(page, "Claude").last(), lanes(page, "Codex").last()];
    const words = page.getByText("Коротко: берём второй вариант.");
    await expect(words).toBeInViewport({ ratio: 1 });
    // The names stand in one line, like the heads of a table.
    const head = async (lane: typeof short) => (await boxOf(lane.getByRole("heading"))).y;
    expect(Math.abs((await head(short)) - (await head(longer)))).toBeLessThanOrEqual(1);
    // A card as long as its words, and no empty one.
    expect((await boxOf(short)).height).toBeLessThan(200);

    // The chat moves by as much as the person scrolls, and the answer stands.
    const { y } = await boxOf(words);
    for (const by of [-700, -400, 300]) {
      const before = await placeOf(page);
      await scroll(page, by);
      expect(Math.abs((await placeOf(page)) - before - by)).toBeLessThanOrEqual(1);
      expect(Math.abs((await boxOf(words)).y - y)).toBeLessThanOrEqual(1);
    }

    // Under its question it stands where it was written, and with the longer one it goes.
    await scroll(page, -3000);
    await thread(page).evaluate((view) => {
      const asked = [...view.querySelectorAll("article")].find((one) => one.innerText.includes("Сравните"))!;
      view.scrollTop += asked.getBoundingClientRect().top - view.getBoundingClientRect().top - 100;
    });
    expect(Math.abs((await boxOf(short)).y - (await boxOf(longer)).y)).toBeLessThanOrEqual(1);
    await down(page).click();
    await send(page, "Дальше");
    long.actor("long", 0).say(lines(60, "Ещё"));
    await isAtEnd(page);
    await expect(words).not.toBeInViewport();
  });

  test("one that is taller than the view goes with the scroll, up to its beginning and down to its end", async ({ page, long }) => {
    await shortAndLong(page, long, lines(40, "Коротко"), lines(140, "Строка"));
    const [first, last] = [0, 39].map((line) => page.getByText(`Коротко ${line}.`, { exact: true })) as [Locator, Locator];
    const { height } = await boxOf(lanes(page, "Claude").last());
    const placeIn = async (line: Locator) => Math.round((await boxOf(line)).y);
    await expect(last).toBeInViewport();
    const end = await placeIn(last);
    await scroll(page, -200);
    expect(await placeIn(last)).toBe(end + 200);
    await scroll(page, -height);
    await expect(first).toBeInViewport({ ratio: 1 });
    // There it waits, while the longer one goes by.
    const beginning = await placeIn(first);
    await scroll(page, -600);
    expect(await placeIn(first)).toBe(beginning);

    await scroll(page, 150);
    expect(await placeIn(first)).toBe(beginning - 150);
    await scroll(page, height);
    await expect(last).toBeInViewport({ ratio: 1 });
    await scroll(page, 200);
    await expect(last).toBeInViewport({ ratio: 1 });
    await down(page).click();
    expect(await placeIn(last)).toBe(end);

    // One press leads there as well, and the longer one goes no further than that.
    const before = await placeOf(page);
    await lanes(page, "Claude").last().getByRole("button", { name: "К началу ответа: Claude" }).click();
    await expect(first).toBeInViewport({ ratio: 1 });
    expect(await placeIn(first)).toBe(beginning);
    expect(before - (await placeOf(page))).toBeLessThan(height);

    // From the end the way up is the same every time.
    await down(page).click();
    await scroll(page, -200);
    expect(await placeIn(last)).toBe(end + 200);
  });

  test("whoever comes up to it from below finds its end, and it goes with the scroll at once", async ({ page, long }) => {
    await shortAndLong(page, long, lines(40, "Коротко"), lines(140, "Строка"));
    await send(page, "Дальше");
    long.actor("long", 0).say(lines(60, "Ещё"));
    await expect(page.getByText("Ещё 59.", { exact: true })).toBeInViewport();
    const last = page.getByText("Коротко 39.", { exact: true });
    const place = async () => Math.round((await boxOf(last)).y);
    const { y: edge } = await boxOf(thread(page));
    for (let step = 0; step < 40 && (await place()) < edge + 60; step += 1) await scroll(page, -100);
    const before = await place();
    expect(before).toBeGreaterThanOrEqual(edge + 60);
    await scroll(page, -120);
    expect(await place()).toBe(before + 120);
  });

  test("the line one reads in it stays, while more is written to it and in a window of any width", async ({ page, long }) => {
    const more = " Ещё слова, чтобы в узком окне строк было больше, чем в широком.".repeat(3);
    await open(page, long);
    await send(page, "Сравните");
    await expect(messages(page).last()).toContainText("Сравните");
    const [claude, codex] = [long.actor("long", 0), long.actor("long", 1)];
    claude.say(lines(20, "Коротко", more));
    codex.say(lines(60, "Строка", more));
    codex.finish();
    await isAtEnd(page);
    await scroll(page, -900);
    const read = await thread(page).evaluate((view) => {
      const { top } = view.getBoundingClientRect();
      const all = [...view.querySelectorAll("p")].filter((one) => one.innerText.startsWith("Коротко"));
      return all.find((one) => one.getBoundingClientRect().top >= top)!.innerText.split(".")[0]!;
    });
    const line = page.getByText(new RegExp(`^${read}\\.`));
    const { y } = await boxOf(line);
    const moved = async () => Math.abs((await boxOf(line)).y - y);
    claude.say(lines(12, "Добавлю"));
    claude.finish();
    await expect(page.getByText("Добавлю 11.", { exact: true })).toBeAttached();
    expect(await moved()).toBeLessThanOrEqual(1);

    for (const width of [1060, 1400, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(250);
      expect(await moved(), `${width} px`).toBeLessThanOrEqual(2);
    }
    // Where they stand one under another there is no room for any of this, and nothing is left of it.
    await page.setViewportSize({ width: 560, height: 800 });
    const gap = () =>
      lanes(page, "Claude")
        .last()
        .evaluate((lane) => lane.getBoundingClientRect().top - lane.parentElement!.getBoundingClientRect().top);
    await expect.poll(gap).toBe(0);
  });

  test("one that is taller than the view can be read to its last line", async ({ page, long }) => {
    await shortAndLong(page, long, lines(40, "Коротко"), lines(140, "Строка"));
    await expect(page.getByText("Коротко 39.", { exact: true })).toBeInViewport();
    const seen = new Set<string>();
    await scroll(page, -9000);
    await thread(page).evaluate((view) => {
      const asked = [...view.querySelectorAll("article")].find((one) => one.innerText.includes("Сравните"))!;
      view.scrollTop += asked.getBoundingClientRect().top - view.getBoundingClientRect().top;
    });
    for (let step = 0; step < 40; step += 1) {
      const inSight = await thread(page).evaluate((view) => {
        const { top, bottom } = view.getBoundingClientRect();
        return [...view.querySelectorAll("p")]
          .filter((one) => {
            const box = one.getBoundingClientRect();
            // The head of an answer covers what goes by under it.
            return box.top >= top + 36 && box.bottom <= bottom;
          })
          .map((one) => one.innerText);
      });
      for (const words of inSight) seen.add(words);
      await scroll(page, 200);
    }
    expect(Array.from({ length: 40 }, (_, line) => `Коротко ${line}.`).filter((line) => !seen.has(line))).toEqual([]);
  });
});

test("where the answers stand one under another, one touch in the head of each leads to the others", async ({ page, long, isMobile }) => {
  await shortAndLong(page, long, lines(40, "Коротко"), lines(60, "Строка"));
  const way = (from: string, to: string) => lanes(page, from).last().getByRole("button", { name: `К ответу: ${to}` });
  if (!isMobile) return expect(way("Codex", "Claude")).toHaveCount(0);
  const [first, other] = [page.getByText("Коротко 0.", { exact: true }), page.getByText("Строка 0.", { exact: true })];
  await expect(first).not.toBeInViewport();
  await way("Codex", "Claude").tap();
  await expect(first).toBeInViewport({ ratio: 1 });
  await way("Claude", "Codex").tap();
  await expect(other).toBeInViewport({ ratio: 1 });
  await expect(first).not.toBeInViewport();
});

/** To another page and back, as from the menu of the app: the page is not loaded anew. */
const goTo = (page: Page, path: string) => page.evaluate((path) => history.pushState(null, "", path), path);

async function leaveAndComeBack(page: Page, meanwhile = () => {}) {
  await goTo(page, "/accounts");
  await expect(thread(page)).toHaveCount(0);
  meanwhile();
  await goTo(page, "/chat/long");
  await expect(thread(page)).toBeVisible();
}

/** The question that begins highest in sight, and where. */
const readsAt = (page: Page) =>
  thread(page).evaluate((view) => {
    const { top } = view.getBoundingClientRect();
    const first = [...view.querySelectorAll<HTMLElement>("article")].find((one) => one.getBoundingClientRect().top >= top)!;
    return { words: first.innerText, top: Math.round(first.getBoundingClientRect().top - top) };
  });

test("whoever was reading above comes back to the same line, also when something new has come", async ({ page, long }) => {
  await open(page, long);
  await scroll(page, -3000);
  const place = await readsAt(page);
  await leaveAndComeBack(page);
  expect(await readsAt(page)).toEqual(place);
  await expect(down(page)).toBeVisible();

  await leaveAndComeBack(page, () => long.actor("long", 0).say(lines(20, "Новое")));
  await expect(news(page)).toBeVisible();
  expect(await readsAt(page)).toEqual(place);
  await news(page).click();
  await isAtEnd(page);
  await expect(page.getByText("Новое 19.", { exact: true })).toBeInViewport();
});

test("a place that is far above is kept as well, and nothing has to be loaded for it", async ({ page, long }) => {
  await open(page, long);
  await expect(async () => {
    await scroll(page, -6000);
    await expect(page.getByText("Вопрос 1", { exact: true })).toBeInViewport({ timeout: 200 });
  }).toPass({ timeout: 20_000 });
  await scroll(page, 2500);
  const place = await readsAt(page);
  const asked = long.sent("/events").length;
  await leaveAndComeBack(page);
  expect(await readsAt(page)).toEqual(place);
  expect(long.sent("/events").length).toBe(asked);
});

test("whoever was at the end comes back to the end, with all that was written meanwhile", async ({ page, long }) => {
  await open(page, long);
  await leaveAndComeBack(page, () => long.actor("long", 0).say(lines(30, "Новое")));
  await isAtEnd(page);
  await expect(page.getByText("Новое 29.", { exact: true })).toBeInViewport();
  await expect(news(page).or(down(page))).toHaveCount(0);
});

test("a long answer that is over can be read from its first word with one press, and nothing goes there by itself", async ({ page, long }) => {
  await open(page, long);
  // A short one has its beginning in sight, and nothing to press for it.
  const up = lanes(page, "Claude").last().getByRole("button", { name: "К началу ответа: Claude" });
  await expect(up).toBeHidden();
  await send(page, "Подробно");
  const claude = long.actor("long", 0);
  claude.say(lines(60, "Строка"));
  claude.finish();
  long.actor("long", 1).finish();
  await isAtEnd(page);
  await up.click();
  await expect(page.getByText("Строка 0.", { exact: true })).toBeInViewport({ ratio: 1 });
  const [view, answer] = [await boxOf(thread(page)), await boxOf(lanes(page, "Claude").last())];
  expect(Math.abs(answer.y - view.y - 16)).toBeLessThanOrEqual(1);
  // Whoever listens is there as well.
  await expect(lanes(page, "Claude").last()).toBeFocused();
  await down(page).click();
  await isAtEnd(page);
});
