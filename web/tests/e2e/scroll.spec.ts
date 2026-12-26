import type { Locator, Page } from "@playwright/test";
import { expect, isWide, ROUNDS, test } from "./setup.ts";
import { boxOf, lanes, leftBelow, messageBox, messages, send, thread } from "./steps.ts";

/** Turns the wheel up like a person: a step, a look, another step. */
async function scrollUp(page: Page, steps: number, by = 600) {
  for (let step = 0; step < steps; step += 1) {
    await thread(page).evaluate((view, distance) => view.scrollBy(0, -distance), by);
    await page.waitForTimeout(30);
  }
}

/**
 * How far an element moves on the screen, in pixels, while the chat grows. Observers are called in the order they were
 * made, so this one sees every new layout after the page has corrected it and right before it is painted.
 */
async function watchMoves(page: Page, element: Locator): Promise<() => Promise<number>> {
  await element.evaluate((node) => {
    const watch = window as unknown as { largestMove: number };
    const start = node.getBoundingClientRect().top;
    watch.largestMove = 0;
    new ResizeObserver(() => {
      watch.largestMove = Math.max(watch.largestMove, Math.abs(node.getBoundingClientRect().top - start));
    }).observe(node.closest(".unanchored")!.children[1]!);
  });
  return () => page.evaluate(() => (window as unknown as { largestMove: number }).largestMove);
}

test("a long chat opens at its end", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  expect(await leftBelow(page)).toBeLessThanOrEqual(1);
  await expect(page.getByRole("button", { name: "Вниз" })).toHaveCount(0);
  expect(long.sent("/events")[0]!.path).toBe("/api/chats/long/events?limit=100");
});

test("older messages come in above without moving what is being read", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await expect.poll(() => long.sent("/events").length).toBe(1);

  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/events?*before=*", async (route) => {
    await held;
    await route.continue();
  });
  await thread(page).evaluate((view) => view.scrollTo(0, 700));
  await expect(page.getByRole("status", { name: "Загружаю" })).toHaveCount(1);
  // The answer that is being read right now, in the middle of the view.
  const words = await thread(page).evaluate((view) => {
    const { top, height } = view.getBoundingClientRect();
    const inView = [...view.querySelectorAll("article[aria-label='Твоё сообщение']")].find((one) => one.getBoundingClientRect().top > top + height / 3);
    return inView!.querySelector("p")!.innerText;
  });
  const largestMove = await watchMoves(page, messages(page).filter({ hasText: words }));
  const height = await thread(page).evaluate((view) => view.scrollHeight);
  answer();
  await expect.poll(() => thread(page).evaluate((view) => view.scrollHeight)).toBeGreaterThan(height + 1000);
  await page.waitForTimeout(200);
  expect(await largestMove()).toBeLessThanOrEqual(1);
  // One page was enough: the beginning is far away again.
  expect(long.sent("before=")).toHaveLength(1);
});

test("older messages that come in the middle of scrolling do not throw the person back", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  // Every frame moves by 30 pixels up, as under a finger, and by nothing else, whatever arrives meanwhile.
  const largest = await thread(page).evaluate(
    (view) =>
      new Promise<number>((resolve) => {
        const pieces = () =>
          new Map(
            [...view.querySelectorAll<HTMLElement>("article")]
              .map((one) => [one.innerText, one.getBoundingClientRect().top] as const)
              .filter(([, top]) => top > 0 && top < innerHeight),
          );
        let before = pieces();
        let most = 0;
        let frames = 0;
        const step = () => {
          const now = pieces();
          for (const [words, top] of now) {
            const last = before.get(words);
            if (last !== undefined) most = Math.max(most, Math.abs(top - last));
          }
          before = now;
          frames += 1;
          if (frames > 260) resolve(most);
          else {
            view.scrollBy(0, -30);
            // Looks after this frame has been painted.
            requestAnimationFrame(() => setTimeout(step));
          }
        };
        step();
      }),
  );
  expect(long.sent("before=").length).toBeGreaterThan(0);
  expect(largest).toBeLessThanOrEqual(32);
});

test("a scroll that is told about before new content has found its place does not lose the place", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await scrollUp(page, 5, 400);
  // Between two frames the browser may tell about a scroll when the content has grown and nobody has measured it yet.
  const move = await thread(page).evaluate(async (view) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const middle = view.getBoundingClientRect().top + view.clientHeight / 2;
    const seen = [...view.querySelectorAll("article")].find((one) => one.getBoundingClientRect().top > middle)!;
    const before = seen.getBoundingClientRect().top;
    const older = document.createElement("div");
    older.style.height = "900px";
    view.lastElementChild!.prepend(older);
    view.scrollTop -= 1;
    view.dispatchEvent(new Event("scroll"));
    await frame();
    await frame();
    return seen.getBoundingClientRect().top - before;
  });
  expect(Math.abs(move)).toBeLessThanOrEqual(2);
});

test("the beginning of the chat can be reached, every message once", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await expect(async () => {
    await scrollUp(page, 10, 2000);
    await expect(page.getByText("Вопрос 1", { exact: true })).toBeInViewport({ timeout: 200 });
  }).toPass({ timeout: 15_000 });
  await expect(messages(page)).toHaveCount(ROUNDS);
  await expect(page.getByRole("status", { name: "Загружаю" })).toHaveCount(0);
});

test("older messages come also when the browser tells of their place late, and of two looks in one word", async ({ page, long }) => {
  // As on a Mac with much to do: that it is far and that it is near arrive together.
  await page.addInitScript(() => {
    const Own = window.IntersectionObserver;
    window.IntersectionObserver = function (tell: IntersectionObserverCallback, how?: IntersectionObserverInit) {
      const looks: IntersectionObserverEntry[] = [];
      const own = new Own((more) => {
        if (looks.push(...more) === more.length) setTimeout(() => tell(looks.splice(0), own), 100);
      }, how);
      return own;
    } as unknown as typeof IntersectionObserver;
  });
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  // Whoever holds down the key is at the top again soon after some have come.
  await thread(page).evaluate((view) => void setInterval(() => view.scrollTo(0, 0), 50));
  await expect(page.getByText("Вопрос 1", { exact: true })).toBeAttached({ timeout: 10_000 });
});

test("a failure to load older messages is said in place and can be tried again", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  long.failures.push({ request: "/events", how: "drop", times: Number.POSITIVE_INFINITY });
  await scrollUp(page, 30, 1000);
  await expect(page.getByText("Более ранние сообщения не загрузились.")).toBeVisible();
  long.failures.length = 0;
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(messages(page).filter({ hasText: "Вопрос 100" })).toHaveCount(1);
});

test("new text is followed only while the person is at the end", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await send(page, "Пиши длинно");
  const claude = long.actor("long", 0);
  const down = page.getByRole("button", { name: "Вниз" });
  const paragraph = (n: number) => `Абзац ${n}. ${"Слова, слова, слова. ".repeat(12)}\n\n`;

  for (let n = 1; n <= 12; n += 1) claude.write(paragraph(n));
  await expect(lanes(page, "Claude").last()).toContainText("Абзац 12.");
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  await expect(down).toHaveCount(0);

  await scrollUp(page, 2, 200);
  await expect(down).toBeVisible();
  const place = await thread(page).evaluate((view) => view.scrollTop);
  for (let n = 13; n <= 24; n += 1) claude.write(paragraph(n));
  await expect(lanes(page, "Claude").last()).toContainText("Абзац 24.");
  expect(await thread(page).evaluate((view) => view.scrollTop)).toBe(place);

  const news = page.getByRole("button", { name: "Новое ниже" });
  await news.click();
  await expect(news).toHaveCount(0);
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  await expect(down).toHaveCount(0);
  claude.write(paragraph(25));
  await expect(lanes(page, "Claude").last()).toContainText("Абзац 25.");
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
});

test("the reading place holds while an earlier answer above goes on growing", async ({ page, long }) => {
  const claude = long.actor("long", 0);
  await page.goto(`${long.url}/chat/long`);
  await send(page, "Первый большой");
  claude.write("Начало.\n\n");
  await send(page, "Второй, пока первый пишется");
  // Codex is quicker and already answers the second message, below the first one.
  const codex = long.actor("long", 1);
  codex.finish();
  await expect(messages(page).last()).toContainText("Второй, пока первый пишется");
  codex.say(Array.from({ length: 40 }, (_, line) => `Строка ${line}.`).join("\n\n"));
  await expect(page.getByText("Строка 39.")).toBeVisible();
  await scrollUp(page, 2, 150);
  const largestMove = await watchMoves(page, page.getByText("Строка 30."));
  const height = await thread(page).evaluate((view) => view.scrollHeight);
  for (let piece = 0; piece < 20; piece += 1) claude.write("Ещё текст. ".repeat(20));
  await expect.poll(() => thread(page).evaluate((view) => view.scrollHeight)).toBeGreaterThan(height + 200);
  await page.waitForTimeout(200);
  expect(await largestMove()).toBeLessThanOrEqual(1);
});

test("another width of the window leaves the person at what they are reading", async ({ page, long, viewport }) => {
  test.skip(!isWide(viewport?.width), "nobody pulls the window of a phone wider");
  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  // So near to the end that at twice the width, where everything is shorter, this place lies past it.
  await thread(page).hover();
  await page.mouse.wheel(0, -500);
  await expect.poll(() => leftBelow(page)).toBeGreaterThan(400);
  await page.waitForTimeout(800);
  const read = await thread(page).evaluate((view) => {
    const { top } = view.getBoundingClientRect();
    const first = [...view.querySelectorAll("[data-anchor]")].find((one) => one.getBoundingClientRect().top >= top)!;
    first.setAttribute("data-read", "");
    return first.getBoundingClientRect().top - top;
  });
  // From the top of the chat: the head over it is as high as the window allows.
  const top = () => page.locator("[data-read]").evaluate((one) => one.getBoundingClientRect().top - one.closest(".unanchored")!.getBoundingClientRect().top);
  for (const width of [1440, 900, 1600, 720]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(250);
    // It may only be lower where the chat has become too short to stand anywhere else.
    if ((await leftBelow(page)) > 1) expect(Math.abs((await top()) - read), `${width} px`).toBeLessThanOrEqual(2);
  }
  expect(Math.abs((await top()) - read), "back at the first width").toBeLessThanOrEqual(2);

  // And nobody is taken for somebody who wants to follow.
  long.actor("long", 0).say("Ещё одно слово.\n\n".repeat(12));
  await page.waitForTimeout(300);
  expect(Math.abs((await top()) - read), "after new words").toBeLessThanOrEqual(2);
});

test("the line one reads in an answer longer than the view stays there at every width", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "nobody pulls the window of a phone wider");
  await page.goto(`${core.url}/chat/video`);
  const much = "Слова, которых много, и в узком чате они занимают больше строк, чем в широком. ".repeat(4);
  core.actor("video").say(Array.from({ length: 40 }, (_, line) => `Абзац ${line}. ${much}`).join("\n\n"));
  core.actor("video").finish();
  await expect(page.getByText(/^Абзац 39\. /)).toBeInViewport();
  await thread(page).hover();
  await page.mouse.wheel(0, -2000);
  await expect.poll(() => leftBelow(page)).toBeGreaterThan(1900);
  await page.waitForTimeout(800);
  const top = () => page.locator("[data-read]").evaluate((one) => one.getBoundingClientRect().top);
  await thread(page).evaluate((view) => {
    const { top } = view.getBoundingClientRect();
    [...view.querySelectorAll("p")].find((one) => one.getBoundingClientRect().top >= top)!.setAttribute("data-read", "");
  });
  const read = await top();
  for (const width of [1500, 800, 1100, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(250);
    expect(Math.abs((await top()) - read), `${width} px`).toBeLessThanOrEqual(2);
  }
});

test("the details of the last action open in place", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await send(page, "Сделай");
  const claude = long.actor("long", 0);
  for (const file of ["a", "b", "c", "d", "e", "f"]) claude.tool("Чтение", `src/${file}.ts`, { detail: "текст" });
  const group = page.getByRole("button", { name: "Выполнил 6 действий" });
  await expect(group).toBeInViewport();
  const before = (await boxOf(group)).y;
  await group.click();
  await expect(page.getByRole("button", { name: "Чтение src/a.ts" })).toBeVisible();
  expect(Math.abs((await boxOf(group)).y - before)).toBeLessThanOrEqual(1);
});

test("typing moves the chat neither at its end nor in the middle", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await messageBox(page).pressSequentially("Раз два три");
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  await expect(page.getByRole("button", { name: "Вниз" })).toHaveCount(0);

  await scrollUp(page, 3, 300);
  const place = await thread(page).evaluate((view) => view.scrollTop);
  await messageBox(page).pressSequentially(" четыре пять");
  expect(await thread(page).evaluate((view) => view.scrollTop)).toBe(place);
});

/**
 * What may happen between two frames: the content and the position have changed, the browser tells about a scroll, and
 * nobody has measured anything yet. Returns how far from the end the chat is once everything has settled.
 */
async function betweenFrames(
  page: Page,
  change: "shrinks and grows" | "shrinks and grows under a press" | "grows under the wheel",
): Promise<number> {
  return thread(page).evaluate(async (view, what) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const block = (height: number) => {
      const one = document.createElement("div");
      one.style.height = `${height}px`;
      view.children[1]!.append(one);
      return one;
    };
    const tail = block(300);
    await frame();
    await frame();
    if (what === "grows under the wheel") {
      view.dispatchEvent(new WheelEvent("wheel", { deltaY: -200 }));
      view.scrollTop -= 200;
    } else {
      if (what === "shrinks and grows under a press") {
        view.dispatchEvent(new PointerEvent("pointerdown"));
        view.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
      }
      tail.remove();
      // Asking for the position makes the browser move up to the new end at once.
      void view.scrollTop;
    }
    block(500);
    view.dispatchEvent(new Event("scroll"));
    await frame();
    await frame();
    return Math.round(view.scrollHeight - view.clientHeight - view.scrollTop);
  }, change);
}

test("only the person can stop following: the browser's own step up does not count", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  expect(await betweenFrames(page, "shrinks and grows")).toBeLessThanOrEqual(1);
});

test("a press or a letter in the same moment does not make a scroll of it", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  expect(await betweenFrames(page, "shrinks and grows under a press")).toBeLessThanOrEqual(1);
});

test("a turn of the wheel stops following even in the same moment as new text", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  expect(await betweenFrames(page, "grows under the wheel")).toBeGreaterThan(600);
});

test("a turn of the wheel stops following even while text is pouring in", async ({ page, long, isMobile }) => {
  test.skip(isMobile, "there is no wheel on a phone");
  await page.goto(`${long.url}/chat/long`);
  await send(page, "Пиши без остановки");
  const claude = long.actor("long", 0);
  const pour = setInterval(() => claude.write("Ещё одна строка текста, и ещё одна.\n\n"), 15);
  try {
    await expect(lanes(page, "Claude").last()).toContainText("Ещё одна строка");
    await page.waitForTimeout(400);
    await thread(page).hover();
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(700);
    const place = await thread(page).evaluate((view) => view.scrollTop);
    await page.waitForTimeout(500);
    expect(await thread(page).evaluate((view) => view.scrollTop)).toBe(place);
    await expect(page.getByRole("button", { name: "Новое ниже" })).toBeVisible();
  } finally {
    clearInterval(pour);
  }
});
