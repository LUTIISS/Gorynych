import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { expect, ROUNDS, test } from "./setup.ts";
import { boxOf, lanes, leftBelow, messages, send, thread } from "./steps.ts";

const down = (page: Page) => page.getByRole("button", { name: "Вниз", exact: true });
const news = (page: Page) => page.getByRole("button", { name: "Новое ниже", exact: true });
const isAtEnd = (page: Page) => expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
const placeOf = (page: Page) => thread(page).evaluate((view) => view.scrollTop);

const lines = (count: number, word: string) => Array.from({ length: count }, (_, line) => `${word} ${line}.`).join("\n\n");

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
      const asked = [...view.querySelectorAll("article")].find((one) => one.innerText.startsWith("Сравните"))!;
      view.scrollTop += asked.getBoundingClientRect().top - view.getBoundingClientRect().top - 100;
    });
    expect(Math.abs((await boxOf(short)).y - (await boxOf(longer)).y)).toBeLessThanOrEqual(1);
    await down(page).click();
    await send(page, "Дальше");
    long.actor("long", 0).say(lines(60, "Ещё"));
    await isAtEnd(page);
    await expect(words).not.toBeInViewport();
  });

  test("one that is taller than the view can be read to its last line", async ({ page, long }) => {
    await shortAndLong(page, long, lines(40, "Коротко"), lines(140, "Строка"));
    await expect(page.getByText("Коротко 39.", { exact: true })).toBeInViewport();
    const seen = new Set<string>();
    await scroll(page, -9000);
    await thread(page).evaluate((view) => {
      const asked = [...view.querySelectorAll("article")].find((one) => one.innerText.startsWith("Сравните"))!;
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
