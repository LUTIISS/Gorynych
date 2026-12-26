import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { expect, ROUNDS, test } from "./setup.ts";
import { boxOf, lanes, leftBelow, messages, send, thread } from "./steps.ts";

// The chat goes with its end until the person themselves scrolls up. What this means moment by moment is in src/thread/follow.test.ts.

const down = (page: Page) => page.getByRole("button", { name: "Вниз", exact: true });
const news = (page: Page) => page.getByRole("button", { name: "Новое ниже", exact: true });

const isAtEnd = (page: Page, why = "the chat is at its end") => expect.poll(() => leftBelow(page), why).toBeLessThanOrEqual(1);
const placeOf = (page: Page) => thread(page).evaluate((view) => view.scrollTop);

async function open(page: Page, core: MockCore, place = "") {
  await page.goto(`${core.url}/chat/long${place}`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
}

let pieces = 0;

/** An agent goes on with its work, by about a third of a screen, and the page has it. */
async function goesOn(page: Page, core: MockCore, member = 0) {
  const name = `Кусок ${(pieces += 1)}.`;
  core.actor("long", member).say([name, ...Array.from({ length: 7 }, (_, line) => `Строка ${line} этого куска.`)].join("\n\n"));
  await expect(page.getByText(name, { exact: true })).toBeAttached();
}

/** The person scrolls with a wheel, and the page has heard of it. */
const scroll = (page: Page, by: number) =>
  thread(page).evaluate(async (view, by) => {
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: by }));
    view.scrollBy(0, by);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  }, by);

/** Nobody can take the focus from a window of a test, so the page is told. */
const goElsewhere = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("blur")));
const comeBack = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("focus")));

/** Six actions of one member, folded into a line, at the end of the chat. */
async function sixActions(page: Page, core: MockCore) {
  await send(page, "Сделай");
  for (const file of ["a", "b", "c", "d", "e", "f"]) core.actor("long", 0).tool("Чтение", `src/${file}.ts`, { detail: "текст" });
  const group = page.getByRole("button", { name: "Выполнил 6 действий" });
  await expect(group).toBeInViewport();
  return group;
}

test("a menu that is opened beside an answer does not stop the chat", async ({ page, long }) => {
  await open(page, long);
  await lanes(page, "Claude").last().getByRole("button", { name: "Действия с ответом: Claude" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await goesOn(page, long);
  await isAtEnd(page);
});

test("details that are opened at the end stay under the hand, and the chat goes on when they are folded", async ({ page, long }) => {
  await open(page, long);
  const group = await sixActions(page, long);
  const { y } = await boxOf(group);
  await group.click();
  await expect(page.getByRole("button", { name: "Чтение src/a.ts" })).toBeVisible();
  await goesOn(page, long);
  await expect(news(page)).toBeVisible();
  expect(Math.abs((await boxOf(group)).y - y)).toBeLessThanOrEqual(1);

  await group.click();
  await isAtEnd(page, "what has come meanwhile is in sight");
  await goesOn(page, long);
  await isAtEnd(page);
});

test("words that come in the very moment in which details are opened are told about as new", async ({ page, long }) => {
  await open(page, long);
  const group = await sixActions(page, long);
  // Before the page draws what comes next, the person has pressed.
  await group.evaluate((button: HTMLElement) => {
    const { requestAnimationFrame: soon } = window;
    window.requestAnimationFrame = (draw) => {
      window.requestAnimationFrame = soon;
      button.click();
      return soon.call(window, draw);
    };
  });
  await goesOn(page, long);
  await expect(page.getByRole("button", { name: "Чтение src/a.ts" })).toBeVisible();
  await expect(news(page)).toBeVisible();
  await expect(down(page)).toHaveCount(0);
});

test("details that are left open do not hold the chat for ever", async ({ page, long }) => {
  await page.clock.install();
  await open(page, long);
  await (await sixActions(page, long)).click();
  await goesOn(page, long);
  await expect(news(page)).toBeVisible();
  await page.clock.fastForward(16_000);
  await goesOn(page, long);
  await isAtEnd(page);
  await expect(news(page)).toHaveCount(0);
});

test("whoever has answered an ask sees what comes of it", async ({ page, long, isMobile }) => {
  await open(page, long);
  await send(page, "Сделайте");
  await expect(messages(page).last()).toContainText("Сделайте");
  long.actor("long", 0).ask({ tool: "Команда", title: "pnpm dev", detail: "pnpm dev" });
  // Codex, beside it or below it, has written much more meanwhile.
  for (let piece = 0; piece < 5; piece += 1) await goesOn(page, long, 1);
  await isAtEnd(page);
  // Beside the longer answer the ask goes along and stays in sight. On a phone it is further up by now.
  if (isMobile) await page.getByRole("button", { name: "Claude ждёт ответа" }).click();
  const allow = page.getByRole("button", { name: "Разрешить" });
  await expect(allow).toBeInViewport({ ratio: 1 });
  await allow.click();
  await expect(allow).toHaveCount(0);
  await goesOn(page, long, 1);
  await isAtEnd(page);
});

test("a chat that is opened at a message goes on with its end, when that is near and the person is elsewhere", async ({ page, long }) => {
  // As from the search: the message is in the middle of the view, and the end a little under it.
  const near = long.events.find(({ body }) => body.kind === "user" && body.text === `Вопрос ${ROUNDS - 1}`)!;
  await page.goto(`${long.url}/chat/long?at=${near.seq}`);
  await expect(page.getByText(`Вопрос ${ROUNDS - 1}`, { exact: true })).toBeInViewport();
  await goesOn(page, long);
  await expect(news(page)).toBeVisible();
  await expect(page.getByText(`Вопрос ${ROUNDS - 1}`, { exact: true })).toBeInViewport();
  await goElsewhere(page);
  await goesOn(page, long);
  await isAtEnd(page);
});

test("a chat that is read anew after a long break is at its end, also when it was opened at a message", async ({ page, long }) => {
  const question = long.events.find(({ body }) => body.kind === "user" && body.text === "Вопрос 130")!;
  await page.goto(`${long.url}/chat/long?at=${question.seq}`);
  await expect(page.getByText("Вопрос 130", { exact: true })).toBeInViewport();
  await down(page).click();
  await isAtEnd(page);
  // So much was missed that the Mac does not tell it one by one.
  const before = long.sent("/events").length;
  long.push({ type: "snapshot", state: { ...long.state, logins: [] }, live: [], lastSeq: long.lastSeq, anew: true });
  await expect.poll(() => long.sent("/events").length).toBeGreaterThan(before);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await goesOn(page, long);
  await isAtEnd(page);
});

test("a message that has to wait for its turn leads to the end as well", async ({ page, long }) => {
  await open(page, long);
  await send(page, "Первое");
  await expect(messages(page).last()).toContainText("Первое");
  await scroll(page, -3000);
  // The first one may have reached the Mac in this very moment, and that is news as well.
  const back = down(page).or(news(page));
  await expect(back).toBeVisible();
  await send(page, "Второе");
  await isAtEnd(page);
  await expect(back).toHaveCount(0);
});

test("a hand that only trembles at the end does not stop the chat", async ({ page, long }) => {
  await open(page, long);
  await send(page, "Пиши");
  const claude = long.actor("long", 0);
  claude.write("Начало.\n\n");
  await expect(lanes(page, "Claude").last()).toContainText("Начало.");
  await scroll(page, -5);
  // The text does not wait until the hand is still.
  for (let piece = 0; piece < 8; piece += 1) {
    claude.write("Ещё одна строка, и ещё одна.\n\n".repeat(3));
    await page.waitForTimeout(150);
  }
  await isAtEnd(page);
});

test("whoever goes to another window from near the end finds the newest in sight", async ({ page, long }) => {
  await open(page, long);
  await scroll(page, -300);
  await goesOn(page, long);
  await expect(news(page)).toBeVisible();
  await goElsewhere(page);
  await goesOn(page, long);
  await isAtEnd(page);
  await comeBack(page);
  await expect(news(page)).toHaveCount(0);
  await goesOn(page, long);
  await isAtEnd(page);
});

test("whoever reads far above keeps the place in every window, and the button says that there is something new", async ({ page, long }) => {
  await open(page, long);
  await scroll(page, -3000);
  await expect(down(page)).toBeVisible();
  const place = await placeOf(page);
  await goElsewhere(page);
  await goesOn(page, long);
  await expect(news(page)).toBeVisible();
  await comeBack(page);
  await goesOn(page, long);
  expect(await placeOf(page)).toBe(place);

  await news(page).click();
  await isAtEnd(page);
  await expect(news(page).or(down(page))).toHaveCount(0);
  await goesOn(page, long);
  await isAtEnd(page);
});

/** What a test may do to a window: cover it, and let the browser measure nothing. */
interface Cover {
  isCovered: boolean;
  measures: boolean;
}

test("a window that was covered shows the newest at once, before the browser measures anything again", async ({ page, long }) => {
  // While a window is covered WebKit draws nothing and measures nothing, and what it tells first afterwards is not known.
  await page.addInitScript(() => {
    const cover: Cover = { isCovered: false, measures: true };
    Object.assign(window, { cover });
    window.ResizeObserver = class extends ResizeObserver {
      constructor(tell: ResizeObserverCallback) {
        super((entries, observer) => {
          if (cover.measures) tell(entries, observer);
        });
      }
    };
    Object.defineProperty(document, "hidden", { get: () => cover.isCovered });
    Object.defineProperty(document, "visibilityState", { get: () => (cover.isCovered ? "hidden" : "visible") });
  });
  await open(page, long);
  // With the scrollbar. After a wheel the page looks once more when the hand is still, and nobody can say when that is.
  await thread(page).evaluate((view) => view.scrollBy(0, -300));
  await expect(down(page)).toBeVisible();
  await page.evaluate(() => {
    Object.assign((window as unknown as { cover: Cover }).cover, { isCovered: true, measures: false });
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await goesOn(page, long);
  await goesOn(page, long);
  await expect.poll(() => leftBelow(page), "both pieces are drawn, and nobody has followed them").toBeGreaterThan(500);
  const left = await thread(page).evaluate((view) => {
    (window as unknown as { cover: Cover }).cover.isCovered = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    return Math.round(view.scrollHeight - view.clientHeight - view.scrollTop);
  });
  expect(left).toBeLessThanOrEqual(1);
});

test("a finger stops the chat like a wheel, and only when it leads up", async ({ page, long }) => {
  await open(page, long);
  await send(page, "Пиши без остановки");
  const claude = long.actor("long", 0);
  claude.write("Строка.\n\n".repeat(20));
  await expect(lanes(page, "Claude").last()).toContainText("Строка.");
  await isAtEnd(page);
  /** More is written in the very moment in which the finger moves the chat. */
  const under = (from: number, to: number, by: number) =>
    thread(page).evaluate(
      async (view, [from, to, by]) => {
        const touch = (type: string, clientY: number) =>
          view.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientY }] }));
        touch("touchstart", from!);
        touch("touchmove", to!);
        view.scrollTop += by!;
        const more = document.createElement("div");
        more.style.height = "400px";
        view.children[1]!.append(more);
        view.dispatchEvent(new Event("scroll"));
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
        await frame();
        await frame();
        return Math.round(view.scrollHeight - view.clientHeight - view.scrollTop);
      },
      [from, to, by],
    );
  expect(await under(500, 300, 0), "it leads down, where there is nothing").toBeLessThanOrEqual(1);
  expect(await under(300, 500, -200), "it leads up").toBeGreaterThan(500);
});

test("words that are selected stay where they are and stay selected, also when the agent has finished the piece", async ({ page, long }) => {
  await open(page, long);
  await send(page, "Расскажи подробно");
  const claude = long.actor("long", 0);
  claude.write("Причина в том, что список перерисовывается целиком.\n\n");
  const words = page.getByText("Причина в том, что список перерисовывается целиком.");
  await expect(words).toBeInViewport();
  const selected = () => page.evaluate(() => document.getSelection()?.toString().trim());
  await words.evaluate((one) => document.getSelection()!.selectAllChildren(one));
  const { y } = await boxOf(words);

  claude.write("Строка.\n\n".repeat(40));
  await expect(news(page)).toBeVisible();
  expect(await selected()).toBe("Причина в том, что список перерисовывается целиком.");
  // The piece is over: what was being written is drawn anew as an answer.
  claude.endBlock();
  claude.write("Дальше.\n\n");
  await expect(page.getByText("Дальше.")).toBeAttached();
  expect(await selected()).toBe("Причина в том, что список перерисовывается целиком.");
  expect(Math.abs((await boxOf(words)).y - y)).toBeLessThanOrEqual(1);

  // Copied, and nothing is selected any more: the chat goes on.
  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await goesOn(page, long);
  await isAtEnd(page);
});
