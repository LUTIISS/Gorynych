import type { Page } from "@playwright/test";
import type { Why } from "../../src/api/types.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { allDrawn, DECK, deck, DESKTOP, type Finger, nameIn, panel, PROJECT, says, seenIn, slides, slowly, touch } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, commandKey, lanes, leftBelow, messageBox, messages, send } from "./steps.ts";

const answer = (page: Page) => lanes(page, "Claude").last();
/** What scrolls: the pages, or the text. */
const reading = (page: Page) => seenIn(page).getByRole("region");
const place = (page: Page, words: string) => seenIn(page).getByRole("status").filter({ hasText: words });
const top = (page: Page) => reading(page).evaluate((box) => Math.round(box.scrollTop));

test("a file that an agent has named opens beside the chat, and one goes on talking about it", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no room beside the chat");
  deck(core);
  says(core, `Файл: \`${DECK}\`. Добавить строку на слайд 9?`);
  await page.goto(`${core.url}/chat/safari`);
  const name = nameIn(page, "RU_AIK_Weekly");
  await expect(name).toHaveText("RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf");
  await name.click();
  await allDrawn(panel(page));
  await expect(panel(page).getByRole("heading")).toContainText("RU_AIK_Weekly_Design");
  await expect(panel(page)).toContainText("PDF2,4 МБтолько что");
  await expect(panel(page).getByRole("img", { name: "Страница 1 из 14" })).toBeVisible();
  // Nothing lies over the chat, and both can be read.
  const [chat, file] = [await boxOf(messageBox(page)), await boxOf(panel(page))];
  expect(chat.x + chat.width).toBeLessThanOrEqual(file.x);
  await send(page, "Да, добавь");
  await expect(messages(page).last()).toContainText("Да, добавь");
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await expect(panel(page)).toHaveCount(0);
});

test("the words about a file stay where they were when it takes its place beside them", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there the file lies over the words");
  deck(core);
  // One answer as wide as the chat: with less room it has more lines.
  const [chat, much] = ["video", "Слова, которых много, и в узком чате они занимают больше строк, чем в широком. ".repeat(12)];
  says(core, `${much}\n\n${much}\n\nФайл: ${DECK}\n\n${much}\n\n${much}`, chat);
  const claude = core.actor(chat);
  core.sayTo(chat, "Дальше", [claude.id]);
  core.wake([claude.id]);
  says(core, `${much}\n\nИ в конце ещё раз ${DECK}`, chat);
  await page.goto(`${core.url}/chat/${chat}`);
  const name = lanes(page, "Claude").nth(-2).getByRole("link", { name: "RU_AIK" });
  await name.scrollIntoViewIfNeeded();
  const [before, wide] = [await boxOf(name), await boxOf(lanes(page, "Claude").last())];
  await name.click();
  await expect(panel(page)).toBeVisible();
  expect((await boxOf(lanes(page, "Claude").last())).height).toBeGreaterThan(wide.height + 50);
  expect(Math.abs((await boxOf(name)).y - before.y)).toBeLessThan(3);
  // At its end the chat stays at its end, and what is new comes into sight.
  await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await page.getByRole("button", { name: "Вниз" }).click();
  await nameIn(page, "RU_AIK").click();
  await expect(panel(page)).toBeVisible();
  await expect(nameIn(page, "RU_AIK")).toBeInViewport();
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  core.sayTo(chat, "Спасибо", [claude.id]);
  await expect(messages(page).last()).toBeInViewport();
});

test("on a phone the file comes over everything, and a step back leads to the same place in the chat", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "there is room beside the chat");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK_Weekly").tap();
  const sheet = page.getByRole("dialog", { name: "RU_AIK_Weekly" });
  await allDrawn(sheet);
  const box = await boxOf(sheet);
  expect([box.x, box.width]).toEqual([0, page.viewportSize()!.width]);
  // A strip of the chat stays in sight, so that it is a sheet and no other page.
  expect(box.y).toBeGreaterThanOrEqual(8);
  expect(box.y).toBeLessThan(40);
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(nameIn(page, "RU_AIK_Weekly")).toBeInViewport();
  // It is in the address, and there after the page was loaded again.
  await nameIn(page, "RU_AIK_Weekly").tap();
  await page.reload();
  await allDrawn(sheet);
  await sheet.getByRole("button", { name: "Закрыть файл" }).tap();
  await expect(sheet).toHaveCount(0);
});

test("only what is there becomes a file, and what is not to be opened says why", async ({ page, core }) => {
  deck(core);
  core.papers.put(`${PROJECT}/src/tabs.tsx`, { kind: "code", text: "const a = 1;" });
  core.papers.made.add(`${PROJECT}/docs/черновик.md`);
  core.papers.closed.set("/Users/me/.ssh/config", "secret");
  says(
    core,
    `Готово: ${DECK}, код в \`src/tabs.tsx:40\` и [вот он](src/tabs.tsx). Нет такого: \`src/other.tsx\`. ` +
      `Убрал docs/черновик.md, вход в ~/.ssh/config.\n\n\`\`\`sh\ncat src/tabs.tsx\n\`\`\``,
  );
  await page.goto(`${core.url}/chat/safari`);
  const names = answer(page).locator(".paper-name");
  await expect(names).toHaveText(["RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf", "tabs.tsx:40", "вот он"]);
  await expect(answer(page).locator("code", { hasText: "src/other.tsx" })).toBeVisible();
  await expect(answer(page).locator("pre", { hasText: "cat src/tabs.tsx" })).toBeVisible();
  // What has gone and what is never shown stay the words that they were.
  for (const [words, title] of [
    ["docs/черновик.md", "Файла нет на месте"],
    ["~/.ssh/config", "Ключи и пароли не показываю"],
  ] as const) {
    const quiet = answer(page).getByRole("button", { name: words });
    await expect(quiet).toHaveAttribute("title", new RegExp(title));
    await quiet.click();
    await expect(page.getByText(title)).toBeVisible();
    await expect(seenIn(page)).toHaveCount(0);
  }
  // The person names files as well.
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  core.sayTo("safari", "Посмотри src/tabs.tsx, там ошибка", [core.actor("safari", 1).id]);
  const said = messages(page).last();
  await expect(said).toContainText("там ошибка");
  // Names are looked up for what is in sight, and on a phone it is further down.
  await said.scrollIntoViewIfNeeded();
  await expect(said.getByRole("link", { name: "tabs.tsx" })).toBeVisible();
  await expect(said).toContainText("Посмотри tabs.tsx, там ошибка");
});

test("the sign of a file goes with its name, wherever a line ends", async ({ page, core }) => {
  deck(core);
  core.papers.closed.set("/Users/me/.ssh/config", "secret");
  says(core, `Файл: ${DECK}, и \`~/.ssh/config\`, и ещё раз ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "RU_AIK")).toHaveCount(2);
  const alone = await answer(page).evaluate(async (lane) => {
    const wrong: string[] = [];
    for (let width = 200; width <= 700; width += 7) {
      lane.style.width = `${width}px`;
      for (const sign of lane.querySelectorAll(".paper-sign svg")) {
        const words = document.createRange();
        words.setStart(sign.parentElement!.nextSibling!, 0);
        words.setEnd(sign.parentElement!.nextSibling!, 1);
        const [one, other] = [sign.getBoundingClientRect(), words.getClientRects()[0]!];
        const isBeside = Math.abs((one.top + one.bottom - other.top - other.bottom) / 2) < 3 && other.left - one.right >= 0 && other.left - one.right < 8;
        if (!isBeside) wrong.push(`${width}: ${JSON.stringify([one, other])}`);
      }
    }
    return wrong;
  });
  expect(alone).toEqual([]);
});

test("a chat with hundreds of files asks once, and only for what is in sight", async ({ page, core }) => {
  const claude = core.actor("safari");
  for (let round = 0; round < 60; round += 1) {
    const names = Array.from({ length: 10 }, (_, at) => `src/part-${round}/file-${at}.ts`);
    for (const name of names) core.papers.put(`${PROJECT}/${name}`, { kind: "code", text: name });
    core.keep("safari", { kind: "user", text: `Дальше ${round}`, to: [claude.id] });
    core.keep("safari", { kind: "answer", text: `Правил ${names.join(", ")}.\n\n${"И ещё немного слов. ".repeat(20)}` }, claude.id);
    core.keep("safari", { kind: "turn", status: "done" }, claude.id);
  }
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "file-9.ts")).toBeVisible();
  const asked = core.sent("POST /api/chats/safari/papers").map(({ body }) => body.seqs.length);
  expect(asked.length).toBeLessThanOrEqual(2);
  expect(asked[0]).toBeLessThan(20);
  // Further up they become files as they come into sight.
  await page.evaluate(() => (document.querySelector(".unanchored")!.scrollTop = 400));
  const inSight = () =>
    page.locator(".paper-name").evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().bottom > 0 && one.getBoundingClientRect().top < innerHeight).length);
  await expect.poll(inSight).toBeGreaterThan(3);
  // What is known already is not asked for once more.
  const seqs = () => core.sent("POST /api/chats/safari/papers").flatMap(({ body }) => body.seqs as number[]);
  await expect.poll(() => seqs().length).toBeGreaterThan(asked[0]);
  expect(new Set(seqs()).size).toBe(seqs().length);
});

test("what comes into sight while the Mac still looks for the first files is asked for alone", async ({ page, core }) => {
  const claude = core.actor("safari");
  for (let round = 0; round < 60; round += 1) {
    core.keep("safari", { kind: "user", text: `Дальше ${round}`, to: [claude.id] });
    core.keep("safari", { kind: "answer", text: `Правил src/file-${round}.ts.\n\n${"И ещё немного слов. ".repeat(20)}` }, claude.id);
    core.keep("safari", { kind: "turn", status: "done" }, claude.id);
  }
  const letGo = core.hold("POST /api/chats/safari/papers");
  const questions = () => core.sent("POST /api/chats/safari/papers").map(({ body }) => body.seqs as number[]);
  await page.goto(`${core.url}/chat/safari`);
  await expect.poll(() => questions().length).toBe(1);
  await page.evaluate(() => (document.querySelector(".unanchored")!.scrollTop -= 700));
  await expect.poll(() => questions().length).toBeGreaterThan(1);
  letGo();
  const all = questions().flat();
  expect(new Set(all).size).toBe(all.length);
});

test("one leafs with the buttons and with the keys, and only pages near by are drawn", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has fingers");
  deck(core, DECK, 200);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  expect(core.sent("/papers/page").length).toBeLessThan(8);
  const [next, before] = [panel(page).getByRole("button", { name: "Следующая страница" }), panel(page).getByRole("button", { name: "Предыдущая страница" })];
  // At the beginning it is the first page, although two are in sight.
  await expect(place(page, "Страница 1 из 200")).toBeAttached();
  await expect(before).toHaveAttribute("aria-disabled", "true");
  await next.click();
  await expect(place(page, "Страница 2 из 200")).toBeAttached();
  await expect(panel(page).getByRole("img", { name: "Страница 2 из 200" })).toBeInViewport({ ratio: 1 });
  await before.click();
  await expect(place(page, "Страница 1 из 200")).toBeAttached();
  await reading(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(place(page, "Страница 3 из 200")).toBeAttached();
  // One that is pressed is the one that is meant.
  await panel(page).getByRole("img", { name: "Страница 4 из 200" }).click();
  await expect(place(page, "Страница 4 из 200")).toBeAttached();
  await page.keyboard.press("End");
  await expect(place(page, "Страница 200 из 200")).toBeAttached();
  await allDrawn(panel(page));
  await expect(panel(page).getByRole("img", { name: "Страница 200 из 200" })).toBeVisible();
  // Those that nobody sees are not even there.
  expect(await panel(page).getByRole("img").count()).toBeLessThan(12);
});

test("pages that only fly by are not drawn", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the same on every screen");
  deck(core, DECK, 200);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  // A clock of our own that stands still, or a busy Mac would decide how long each page was in sight.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  const height = await reading(page).evaluate((box) => box.scrollHeight);
  for (let step = 1; step <= 20; step += 1) {
    await reading(page).evaluate(
      (box, top) =>
        new Promise((resolve) => {
          box.addEventListener("scroll", resolve, { once: true });
          box.scrollTop = top;
        }),
      (height * step) / 20,
    );
    await page.clock.runFor(30);
  }
  await page.clock.runFor(200);
  await expect(panel(page).getByRole("img", { name: "Страница 200 из 200" })).toBeVisible();
  const drawn = core.sent("/papers/page").map(({ path }) => Number(/page=(\d+)/.exec(path)![1]));
  expect(drawn.filter((number) => number > 12 && number < 185)).toEqual([]);
});

test("a page becomes larger under the pointer, and stays where it was read", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has fingers");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  const sheet = panel(page).getByRole("img", { name: "Страница 2 из 14" });
  const before = await boxOf(sheet);
  const at = { x: before.x + before.width * 0.25, y: before.y + before.height * 0.5 };
  await page.mouse.dblclick(at.x, at.y);
  const after = await boxOf(sheet);
  expect(after.width / before.width).toBeCloseTo(2.2, 1);
  // What was under the pointer is there still.
  expect((at.x - after.x) / after.width).toBeCloseTo(0.25, 2);
  expect((at.y - after.y) / after.height).toBeCloseTo(0.5, 2);
  // A sharper picture comes by itself, once it has settled.
  await expect.poll(() => core.sent("page=2&").map(({ path }) => /width=(\d+)/.exec(path)![1])).toContain("1400");
  await page.mouse.dblclick(at.x, at.y);
  expect((await boxOf(sheet)).width).toBeCloseTo(before.width, 0);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -40);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await boxOf(sheet)).width / before.width).toBeCloseTo(Math.exp(0.4), 1);
  await panel(page).getByRole("button", { name: "Мельче" }).click();
  await panel(page).getByRole("button", { name: "Мельче" }).click();
  await expect(panel(page).getByRole("button", { name: "Мельче" })).toHaveAttribute("aria-disabled", "true");
});

test("two fingers make a page larger, two taps as well, and one finger moves what is there", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a mouse has other ways");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").tap();
  await allDrawn(seenIn(page));
  const sheet = seenIn(page).getByRole("img", { name: "Страница 2 из 14" });
  const before = await boxOf(sheet);
  const [x, y] = [before.width / 2, before.height / 2];
  await touch(sheet, [[x - 40, y], [x + 40, y]], [[x - 60, y], [x + 60, y]], [[x - 100, y + 30], [x + 100, y + 30]]);
  const after = await boxOf(sheet);
  expect(after.width / before.width).toBeCloseTo(2.5, 1);
  // What was between the fingers went with them.
  expect(after.y + after.height / 2).toBeCloseTo(before.y + y + 30, -1);
  expect(after.x + after.width / 2).toBeCloseTo(before.x + x, -1);
  // Larger than the screen, it is moved and not put away.
  await touch(sheet, [[after.width / 2, 100]], [[after.width / 2, 200]], [[after.width / 2, 400]]);
  await expect(sheet).toBeVisible();
  for (const width of [before.width, before.width * 2.2]) {
    // On a slow machine there may be too long a pause between the two, and then they are two single ones.
    await expect(async () => {
      await touch(sheet, [[60, 60]]);
      await touch(sheet, [[60, 60]]);
      await expect.poll(async () => (await boxOf(sheet)).width, { timeout: 3000 }).toBeCloseTo(width, 0);
    }).toPass();
  }
});

test("a finger that moves down puts the file away, but not while one reads in the middle of it", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a panel is closed with its button");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  const open = async () => {
    await nameIn(page, "RU_AIK").tap();
    await allDrawn(seenIn(page));
  };
  const down = (length: number) => Array.from({ length: 8 }, (_, step): Finger[] => [[180, 100 + (step * length) / 7]]);
  await open();
  // Only a little, and up again.
  await touch(reading(page), ...down(50));
  await touch(reading(page), ...down(-300));
  await expect.poll(async () => (await boxOf(seenIn(page))).y).toBeLessThan(40);
  // It comes along with the finger: far, or not so far and quickly.
  await slowly(reading(page), ...down(260));
  await expect(seenIn(page)).toHaveCount(0);
  await open();
  await touch(reading(page), [[180, 100]], [[180, 130]], [[180, 180]]);
  await expect(seenIn(page)).toHaveCount(0);
  await open();
  await reading(page).evaluate((box) => (box.scrollTop = 900));
  await touch(reading(page), ...down(260));
  await page.waitForTimeout(400);
  await expect(seenIn(page)).toBeVisible();
  // By its head it always comes along.
  await touch(seenIn(page).locator("[data-grip]"), ...down(260));
  await expect(seenIn(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("several files stay at hand, each where it was read, and every chat keeps its own", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "on a phone one file is open at a time");
  deck(core);
  core.papers.put(`${PROJECT}/docs/план.md`, { kind: "markdown", text: `# План\n\n${"Строка.\n\n".repeat(200)}` });
  core.papers.put(`${PROJECT}/src/long.ts`, { kind: "code", text: "const a = 1;\n".repeat(900) });
  says(core, `Файл: ${DECK}, план в docs/план.md, код в src/long.ts:500`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  const tabs = panel(page).getByRole("list", { name: "Открытые файлы" });
  await expect(tabs).toHaveCount(0);
  await nameIn(page, "план.md").click();
  await expect(panel(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
  await nameIn(page, "long.ts").click();
  await expect(panel(page).locator('[data-line="500"]')).toBeInViewport();
  await expect(tabs.getByRole("listitem")).toHaveCount(3);
  const all = [[/^RU_AIK/, 1500], [/^план/, 700], [/^long/, 4000]] as const;
  for (const [name, height] of all) {
    await tabs.getByRole("button", { name }).click();
    await expect(reading(page)).toBeVisible();
    await reading(page).evaluate((box, height) => (box.scrollTop = height), height);
  }
  const asked = core.sent("/papers/text").length;
  for (const [name, height] of all) {
    await tabs.getByRole("button", { name }).click();
    await expect.poll(async () => Math.abs((await top(page)) - height), String(name)).toBeLessThan(3);
  }
  // What was read a moment ago is there at once, and nobody asks the Mac for it.
  expect(core.sent("/papers/text").length).toBe(asked);
  // Pressed once more, it is the line again.
  await nameIn(page, "long.ts").click();
  await expect(panel(page).locator('[data-line="500"]')).toBeInViewport();

  // They are at hand after a reload as well, and another chat knows nothing of them.
  await page.reload();
  await expect(tabs.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("link", { name: /Порядок лимитов/ }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Порядок лимитов");
  await expect(panel(page)).toHaveCount(0);
  await page.goBack();
  await expect(panel(page)).toBeVisible();
  for (let left = all.length; left > 0; left -= 1) await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await expect(panel(page)).toHaveCount(0);
});

test("when an agent writes the file anew, it is seen anew at the same page, and that is said", async ({ page, core }) => {
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(seenIn(page));
  await expect(place(page, "Страница 1 из 14")).toBeAttached();
  await reading(page).evaluate((box) => (box.scrollTop = box.scrollHeight / 2));
  await expect(place(page, "Страница 8 из 14")).toBeAttached();
  const before = await top(page);
  // While it is being written it cannot be read for a moment. What was seen before stays.
  core.papers.put(DECK, { kind: "pdf", but: "broken" });
  await page.waitForTimeout(3000);
  await expect(reading(page)).toBeVisible();
  await expect(seenIn(page).getByText("Обновился только что")).toHaveCount(0);
  core.papers.put(DECK, { kind: "pdf", pages: slides(15), size: 2_500_000 });
  await expect(seenIn(page).getByText("Обновился только что")).toBeVisible();
  await expect(place(page, "Страница 8 из 15")).toBeAttached();
  expect(Math.abs((await top(page)) - before)).toBeLessThan(3);
  await allDrawn(seenIn(page));
  // It goes, says so, and is there again when it comes back.
  core.papers.drop(DECK);
  await expect(seenIn(page).getByText("Файла нет на месте")).toBeVisible();
  deck(core);
  await allDrawn(seenIn(page));
});

test("whatever stands in the way of a file is said in words, and goes away by itself", async ({ page, core }) => {
  const path = `${DESKTOP}/a.pdf`;
  deck(core, path);
  says(core, `Файл: ${path}`);
  await page.goto(`${core.url}/chat/safari`);
  core.papers.closed.set(path, "asks");
  await nameIn(page, "a.pdf").click();
  await expect(seenIn(page).getByRole("heading", { name: "macOS спрашивает на Mac" })).toBeVisible();
  // Somebody has answered on the screen of the Mac.
  core.papers.closed.delete(path);
  await allDrawn(seenIn(page));
  for (const [why, title] of [
    ["locked", "Нужен пароль"],
    ["too_much", "Файл слишком большой"],
    ["too_long", "Mac не успел его нарисовать"],
    ["not_drawn", "Такой файл здесь не показать"],
  ] satisfies [Why, string][]) {
    core.papers.put(path, { kind: "pdf", but: why });
    await expect(seenIn(page).getByRole("heading", { name: title })).toBeVisible();
  }
  core.papers.closed.set(path, "closed");
  await expect(seenIn(page).getByText("Системные настройки, Конфиденциальность и безопасность, Файлы и папки")).toBeVisible();
});

test("without a way to the Mac what was open stays, and a new one waits for it", async ({ page, core, complaints }) => {
  deck(core);
  core.papers.put(`${PROJECT}/a.md`, { kind: "markdown", text: "Слова" });
  says(core, `Файл: ${DECK} и a.md`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(seenIn(page));
  await core.stop();
  await page.waitForTimeout(3000);
  await expect(reading(page)).toBeVisible();
  if (!isWide(page.viewportSize()?.width)) await page.goBack();
  await nameIn(page, "a.md").click();
  await expect(seenIn(page).getByRole("heading", { name: "Нет связи с Mac" })).toBeVisible();
  await core.wakeUp();
  await expect(seenIn(page).getByText("Слова")).toBeVisible();
  complaints.length = 0;
});

test("a program is read in colours and opens at the line that was meant", async ({ page, core }) => {
  const lines = Array.from({ length: 3000 }, (_, at) => (at === 1999 ? 'export const answer = "сорок два";' : `// строка ${at + 1}`));
  core.papers.put(`${PROJECT}/src/long.ts`, { kind: "code", text: `${lines.join("\n")}\n` });
  says(core, "Ответ в `src/long.ts:2000`.");
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "long.ts:2000").click();
  const line = seenIn(page).locator('[data-line="2000"]');
  await expect(line).toBeInViewport();
  await expect(line).toHaveText('2000export const answer = "сорок два";');
  await expect(line.locator(".text-code-string")).toHaveText('"сорок два"');
  expect(await seenIn(page).locator("[data-line]").count()).toBeLessThan(500);
  await expect(seenIn(page).locator('[data-line="3001"]')).toHaveCount(0);
  await reading(page).evaluate((box) => (box.scrollTop = box.scrollHeight));
  await expect(seenIn(page).locator('[data-line="3000"]')).toBeInViewport();
});

test("a text in Markdown is read as one, and nothing in it becomes a part of the page", async ({ page, core }) => {
  core.papers.put(`${PROJECT}/план.md`, {
    kind: "markdown",
    text: "# План\n\n<img src=x onerror=\"document.title='взломано'\">\n\n- [x] Шапка\n\n[ссылка](javascript:alert(1)) и ![вид](https://example.com/a.png)\n",
  });
  says(core, "План в план.md");
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "план.md").click();
  await expect(seenIn(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
  await expect(seenIn(page).getByRole("img", { name: "Сделано" })).toBeVisible();
  await expect(seenIn(page)).toContainText("<img src=x");
  await expect(seenIn(page).getByRole("link", { name: "ссылка" })).toHaveCount(0);
  expect(await seenIn(page).locator("img").count()).toBe(0);
  expect(await page.title()).not.toContain("взломано");
});

test("a picture is shown as a whole, and a very large one as a copy that fits", async ({ page, core }) => {
  deck(core);
  core.papers.put(`${DESKTOP}/макет.png`, { kind: "picture", picture: { width: 1600, height: 900, plain: true } });
  core.papers.put(`${DESKTOP}/фото.heic`, { kind: "picture", picture: { width: 8000, height: 6000, plain: false } });
  says(core, `${DESKTOP}/макет.png и ${DESKTOP}/фото.heic`);
  await page.goto(`${core.url}/chat/safari`);
  for (const [name, ratio, address] of [
    ["макет.png", 16 / 9, "/papers/file"],
    ["фото.heic", 4 / 3, "/papers/page"],
  ] as const) {
    await nameIn(page, name).click();
    const image = seenIn(page).getByRole("img", { name });
    await allDrawn(seenIn(page));
    const [box, around] = [await boxOf(image), await boxOf(seenIn(page))];
    expect(box.width / box.height).toBeCloseTo(ratio, 1);
    expect(box.x).toBeGreaterThanOrEqual(around.x - 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(around.x + around.width + 0.5);
    expect(core.sent(address).some(({ path }) => decodeURIComponent(path).includes(name))).toBe(true);
    if (!isWide(page.viewportSize()?.width)) await page.goBack();
  }
});

test("a file is saved, its path is copied, and the Mac itself opens it", async ({ page, core, context, isMobile }) => {
  test.skip(isMobile, "a phone has the sheet of iOS for it");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  deck(core);
  core.papers.put(`${PROJECT}/run.sh`, { kind: "code", text: "echo 1" });
  says(core, `Файл: ${DECK}, запуск в run.sh`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  const download = page.waitForEvent("download");
  await panel(page).getByRole("button", { name: "Сохранить" }).click();
  expect((await download).suggestedFilename()).toBe("RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf");
  const more = () => panel(page).getByRole("button", { name: /^Что сделать с файлом/ }).click();
  await more();
  await expect(page.getByRole("menuitem")).toHaveText(["Скопировать путь", "В отдельном окне"]);
  await page.getByRole("menuitem", { name: "Скопировать путь" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(DECK);

  // In a window of the app there is the Mac behind it. A script is only shown there and never opened: that would run it.
  core.app = { atLogin: false };
  await page.reload();
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  await more();
  await page.getByRole("menuitem", { name: "Открыть в своей программе" }).click();
  await nameIn(page, "run.sh").click();
  await expect(panel(page).locator("[data-line]")).toHaveCount(1);
  await more();
  await expect(page.getByRole("menuitem")).toHaveText(["Показать среди файлов", "Скопировать путь", "В отдельном окне", "Показать в Finder"]);
  await page.getByRole("menuitem", { name: "Показать в Finder" }).click();
  await expect.poll(() => core.papers.opened).toEqual([
    { path: DECK, show: false },
    { path: `${PROJECT}/run.sh`, show: true },
  ]);
});

test("the edge of the file is pulled, and in a narrower window the list of chats makes room", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there is nothing to pull");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  const edge = page.getByRole("separator", { name: "Ширина файла" });
  const [line, before] = [await boxOf(edge), await boxOf(panel(page))];
  await page.mouse.move(line.x + line.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(line.x + 100, 400, { steps: 5 });
  await page.mouse.up();
  const after = await boxOf(panel(page));
  expect(before.width - after.width).toBeCloseTo(94, -1);
  await expect.poll(() => core.state.settings.papers).toEqual({ width: after.width });
  await edge.press("ArrowLeft");
  await expect.poll(async () => (await boxOf(panel(page))).width).toBe(after.width + 16);

  await expect(page.getByText("video-editor", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 760 });
  await expect(page.getByText("video-editor", { exact: true })).toHaveCount(0);
  const chat = await boxOf(messageBox(page));
  expect(chat.width).toBeGreaterThan(330);
  await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await expect(page.getByText("video-editor", { exact: true })).toBeVisible();
  // Held upright, a tablet has no room for both.
  await nameIn(page, "RU_AIK").click();
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(page.getByRole("dialog", { name: "RU_AIK" })).toBeVisible();
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
});

test("a file takes the place of the overview, and gives it back", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone shows one thing at a time");
  deck(core);
  says(core, `Файл: ${DECK}`);
  core.putSettings({ overview: { shown: true, face: "project" } });
  await page.goto(`${core.url}/chat/safari`);
  const overview = page.getByRole("complementary", { name: "Сводка" });
  await expect(overview).toBeVisible();
  await nameIn(page, "RU_AIK").click();
  await expect(panel(page)).toBeVisible();
  await expect(overview).toHaveCount(0);
  await page.getByRole("button", { name: "Показать сводку" }).click();
  await expect(overview).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await nameIn(page, "RU_AIK").click();
  await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await expect(overview).toBeVisible();
});

test("the keyboard opens a file, leafs in it, and comes back to its name", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").focus();
  await page.keyboard.press("Enter");
  await allDrawn(panel(page));
  await expect.poll(() => panel(page).evaluate((one) => one.contains(document.activeElement))).toBe(true);
  await reading(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(place(page, "Страница 2 из 14")).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(nameIn(page, "RU_AIK")).toBeFocused();
});

test("the list of chats that has made room for a file stays away in the next chat, until it is called or the file is closed", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has the list on a page of its own");
  await page.setViewportSize({ width: 1180, height: 760 });
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  const list = page.getByRole("navigation", { name: "Чаты" });
  await expect(list).toBeVisible();
  await nameIn(page, "RU_AIK").click();
  await expect(panel(page)).toBeVisible();
  await expect(list).toHaveCount(0);

  await page.keyboard.press(`${await commandKey(page)}+Alt+ArrowDown`);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /Подложка вкладки/ })).toHaveCount(0);
  await expect(list).toHaveCount(0);
  await page.getByRole("button", { name: "Развернуть панель" }).click();
  await expect(list).toBeVisible();

  await page.goBack();
  await expect(panel(page)).toBeVisible();
  await expect(list).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Закрыть файл" }).click();
  await expect(list).toBeVisible();
});

test("Escape closes the file after a press with the mouse as well, and whoever writes goes on writing", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  await messageBox(page).click();
  // A list over the field is closed first.
  await page.keyboard.type("/");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
  await expect(messageBox(page)).toHaveValue("/");

  // Twice in the empty field leads to one's own messages, and the press that has closed the file is none of the two.
  await messageBox(page).fill("");
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  await messageBox(page).click();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(messageBox(page)).toBeFocused();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("a file is within reach of everybody, on every ground", async ({ page, core, isMobile }) => {
      // Eight times a page is opened and read whole. On a busy Mac that needs more than half a minute.
      test.slow();
      const word = (ru: string, en: string) => (language === "ru" ? ru : en);
      const desk = "/Users/me/Desktop/deck.pdf";
      deck(core, desk);
      core.papers.put(`${PROJECT}/src/app.ts`, { kind: "code", text: '// Note\nexport const answer: number = 42;\nconst words = "text";\n' });
      core.papers.closed.set("/Users/me/.ssh/config", "secret");
      says(core, `${word("Файл", "File")}: ${desk}, \`src/app.ts:2\`, ~/.ssh/config`);
      const lane = page.getByRole("article", { name: word("Ответ: Claude", "Answer: Claude"), exact: true }).last();
      for (const [theme, palette] of [["light", "graphite"], ["dark", "plum"], ["light", "sand"], ["dark", "night"]] as const) {
        core.putSettings({ theme, palette });
        await page.goto(`${core.url}/chat/safari`);
        for (const name of ["deck.pdf", "app.ts:2"]) {
          await lane.getByRole("link", { name }).click();
          await expect(seenIn(page).getByRole("region")).toBeVisible();
          if (name === "deck.pdf") await allDrawn(seenIn(page));
          await page.waitForTimeout(300);
          expect(await hindrances(page), `${theme} ${palette} ${name}`).toEqual([]);
          if (language === "en") expect((await inRussian(page)).filter((one) => !/Подложка|Файл/.test(one))).toEqual([]);
          if (isMobile) {
            expect(await tooSmall(page)).toEqual([]);
            await page.goBack();
          }
        }
      }
    });
  });
}

test("on the narrowest phone nothing of a file goes past the edge", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "the narrowest");
  deck(core);
  core.papers.closed.set(`${DESKTOP}/б.pdf`, "asks");
  says(core, `Файл: ${DECK} и ${DESKTOP}/б.pdf`);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").tap();
  await allDrawn(seenIn(page));
  expect(await pastTheEdge(page)).toEqual({ past: [], sideways: [] });
  await page.goBack();
  await nameIn(page, "б.pdf").tap();
  await expect(seenIn(page).getByText("macOS спрашивает на Mac")).toBeVisible();
  expect(await pastTheEdge(page)).toEqual({ past: [], sideways: [] });
});
