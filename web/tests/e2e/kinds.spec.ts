import type { Page } from "@playwright/test";
import { hindrances, pastTheEdge, tooSmall } from "./checks.ts";
import { allDrawn, DECK, deck, DESKTOP, nameIn, panel, PROJECT, says, seenIn, silence, slides } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";

const wide = (page: Page) => isWide(page.viewportSize()?.width);
const remark = (page: Page, words: string) => seenIn(page).getByRole("button", { name: words, exact: true });

/** The browser of an iPhone is WebKit, and on Linux that one plays what the machine around it happens to know. */
const isDeaf = (isMobile: boolean) => isMobile && process.platform !== "darwin";

/** WebKit misses the signs of a player that is gone before they were drawn, and says so. */
function letBrowserBe(complaints: string[]) {
  const others = complaints.filter((one) => !/^Button failed to load/.test(one));
  complaints.splice(0, complaints.length, ...others);
}

test("a table stands under its head, a press on a cell shows all of it, and one can write about that very place", async ({ page, core }) => {
  const long = "Согласовать с Антоном, что письма уходят после праздников, а не до них";
  core.papers.put(`${DESKTOP}/смета.csv`, {
    kind: "table",
    sheets: { "": [["Работа", "Часы", "Заметка"], ["Шапка", "12,5", ""], ["Письма", "8", long], ...Array.from({ length: 900 }, (_, at) => [`Строка ${at}`, `${at}`, ""])] },
  });
  says(core, `Смета: ${DESKTOP}/смета.csv`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "смета.csv").click();
  const table = seenIn(page).getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Заметка" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "12,5" })).toHaveCSS("text-align", /end|right/);
  expect(await table.getByRole("row").count()).toBeLessThan(400);
  await table.getByRole("cell", { name: long }).click();
  await expect(seenIn(page).getByRole("status").filter({ hasText: long })).toContainText("3");
  await seenIn(page).getByRole("region").evaluate((box) => (box.scrollTop = box.scrollHeight));
  await expect(table.getByRole("cell", { name: "Строка 899", exact: true })).toBeInViewport();
  // The head goes along.
  await expect(table.getByRole("columnheader", { name: "Работа" })).toBeInViewport();
  await remark(page, "Написать о строке 3").click();
  await expect(messageBox(page)).toHaveValue("«смета.csv», строка 3: ");
});

test("a table of Excel has its sheets, its colours and the names of its cells", async ({ page, core }) => {
  const total = { text: "20,5", bold: true, fill: "#ffe699", end: true };
  core.papers.put(`${DESKTOP}/Смета.xlsx`, {
    kind: "table",
    sheets: { Январь: [["Шапка", "12,5"], ["Письма", "8"], [{ text: "Итого", bold: true }, total]], Февраль: [["Пока пусто"]], Март: [] },
  });
  says(core, `Смета: ${DESKTOP}/Смета.xlsx`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "Смета.xlsx").click();
  const cell = seenIn(page).getByRole("cell", { name: "20,5" });
  await expect(cell).toHaveCSS("background-color", "rgb(255, 230, 153)");
  await expect(seenIn(page).getByRole("columnheader", { name: "B" })).toBeVisible();
  await cell.click();
  const sheets = seenIn(page).getByRole("group", { name: "Листы" });
  await remark(page, "Написать о ячейке B3").click();
  await expect(messageBox(page)).toHaveValue("«Смета.xlsx», лист «Январь», ячейка B3: ");
  if (!wide(page)) await nameIn(page, "Смета.xlsx").click();
  await sheets.getByRole("button", { name: "Февраль" }).click();
  await expect(seenIn(page).getByRole("cell", { name: "Пока пусто" })).toBeVisible();
  await expect(sheets.getByRole("button", { name: "Февраль" })).toHaveAttribute("aria-pressed", "true");
  await sheets.getByRole("button", { name: "Март" }).click();
  await expect(seenIn(page).getByText("На этом листе пусто")).toBeVisible();
});

test("a sound waits until somebody wants to hear it, goes to any place, and one writes about that place", async ({ page, core, isMobile, complaints }) => {
  test.skip(isDeaf(isMobile), "nothing plays there");
  core.papers.put(`${DESKTOP}/запись.wav`, { kind: "sound", media: { type: "audio/wav", bytes: silence() } });
  core.papers.put(`${DESKTOP}/ролик.mov`, { kind: "film", media: { type: "video/quicktime", bytes: Buffer.from("nothing that plays") } });
  says(core, `Запись: ${DESKTOP}/запись.wav, ролик ${DESKTOP}/ролик.mov`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "запись.wav").click();
  const player = seenIn(page).locator("audio");
  await expect.poll(() => player.evaluate((one: HTMLAudioElement) => one.duration)).toBeCloseTo(2, 1);
  expect(await player.evaluate((one: HTMLAudioElement) => one.paused)).toBe(true);
  await player.evaluate((one: HTMLAudioElement) => {
    one.muted = true;
    one.currentTime = 1.2;
  });
  await remark(page, "Написать о месте 0:01").click();
  await expect(messageBox(page)).toHaveValue("«запись.wav», 0:01: ");
  await nameIn(page, "ролик.mov").click();
  await expect(seenIn(page).getByRole("heading", { name: "Такой файл здесь не показать" })).toBeVisible();
  letBrowserBe(complaints);
});

test("a page in HTML is seen as it looks and as it is written, and nothing in it runs", async ({ page, core }) => {
  const html = `<h1>Привет</h1><script>top.document.title = "взломано"</script><a href="https://example.com">Дальше</a>`;
  core.papers.put(`${PROJECT}/лендинг.html`, { kind: "page", text: html });
  says(core, "Страница в лендинг.html");
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "лендинг.html").click();
  const frame = seenIn(page).locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "");
  await expect(frame.contentFrame().getByRole("heading", { name: "Привет" })).toBeVisible();
  expect((await boxOf(frame.contentFrame().locator("html"))).width).toBeCloseTo((await boxOf(frame)).width, 0);
  await expect(seenIn(page)).toContainText("Скрипты и всё, что приходит из сети, здесь выключены");
  await seenIn(page).getByRole("button", { name: "Код", exact: true }).click();
  await expect(seenIn(page).locator('[data-line="1"]')).toContainText("<h1>Привет</h1>");
  await seenIn(page).getByRole("button", { name: "Вид", exact: true }).click();
  await expect(frame).toBeVisible();
  expect(await page.title()).not.toContain("взломано");
});

test("a folder and an archive show what is in them, and a file of the folder opens from there", async ({ page, core }) => {
  const folder = `${PROJECT}/выпуск`;
  core.papers.put(`${folder}/план.md`, { kind: "markdown", text: "# План" });
  core.papers.put(folder, {
    kind: "folder",
    inside: [
      { name: "картинки", kind: "folder", path: `${folder}/картинки` },
      { name: "план.md", kind: "markdown", size: 120, path: `${folder}/план.md` },
    ],
  });
  core.papers.put(`${DESKTOP}/сайт.zip`, { kind: "archive", inside: [{ name: "site/index.html", kind: "page", size: 4100 }, { name: "site/app.js", kind: "code", size: 900 }] });
  core.papers.put(DESKTOP, { kind: "folder" });
  says(core, `Всё в выпуск/, архив ${DESKTOP}/сайт.zip, лежит в ~/Desktop`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "выпуск").click();
  await expect(seenIn(page).getByRole("listitem").filter({ hasText: "план.md" })).toContainText("120 Б");
  await seenIn(page).getByRole("button", { name: "план.md" }).click();
  await expect(seenIn(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
  if (!wide(page)) {
    // A step back leads to the folder, and one more to the chat.
    await page.goBack();
    await expect(seenIn(page).getByRole("button", { name: "план.md" })).toBeVisible();
    await page.goBack();
  }
  await nameIn(page, "сайт.zip").click();
  await expect(seenIn(page).getByRole("list", { name: "Что внутри" }).getByRole("listitem")).toHaveText([/site\/.*index\.html.*4 КБ/, /site\/.*app\.js.*900 Б/]);
  await expect(seenIn(page).getByRole("list", { name: "Что внутри" }).getByRole("button")).toHaveCount(0);
  if (!wide(page)) await page.goBack();
  await nameIn(page, "Desktop").click();
  await expect(seenIn(page).getByRole("heading", { name: "Эту папку целиком не показываю" })).toBeVisible();
});

test("what was not drawn by its own program says so", async ({ page, core }) => {
  deck(core);
  core.papers.put(`${DESKTOP}/обзор.pptx`, { kind: "slides", pages: slides(3) });
  core.papers.put(`${DESKTOP}/обзор.key`, { kind: "slides", picture: { width: 960, height: 540, plain: false }, onlyFirst: true });
  says(core, `${DESKTOP}/обзор.pptx и ${DESKTOP}/обзор.key`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "обзор.pptx").click();
  await allDrawn(seenIn(page));
  await expect(seenIn(page)).toContainText("Нарисовано без PowerPoint. Шрифты и отступы там могут отличаться.");
  await expect(remark(page, "Написать о странице 1")).toBeVisible();
  if (!wide(page)) await page.goBack();
  await nameIn(page, "обзор.key").click();
  await expect(seenIn(page).getByRole("img", { name: "обзор.key" })).toBeVisible();
  await expect(seenIn(page)).toContainText("Видна только первая страница.");
});

test("a file moves into a window of its own, and what is said there goes to the chat", async ({ page, core, context, isMobile }) => {
  test.skip(isMobile, "a phone has one window");
  const codex = core.actor("safari", 1).id;
  deck(core);
  core.papers.put(DECK, { kind: "pdf", pages: slides(14), by: codex });
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await allDrawn(panel(page));
  await panel(page).getByRole("img", { name: "Страница 2 из 14" }).click();
  await panel(page).getByRole("button", { name: /^Что сделать с файлом/ }).click();
  const opening = context.waitForEvent("page");
  await page.getByRole("menuitem", { name: "В отдельном окне" }).click();
  const own = await opening;
  await expect(panel(page)).toHaveCount(0);
  await expect(own).toHaveURL(/\/f\/safari\/[\w-]+\?at=2$/);
  await expect(own).toHaveTitle(/^RU_AIK_Weekly_Design/);
  await expect(own.getByRole("status").filter({ hasText: "Страница 2 из 14" })).toBeAttached();
  await expect(own.getByRole("navigation")).toHaveCount(0);
  await own.getByRole("button", { name: "Написать о странице 2" }).click();
  const field = own.getByRole("textbox", { name: "Сообщение для Codex" });
  await expect(field).toBeFocused();
  await own.keyboard.type("крупнее");
  await own.keyboard.press("Enter");
  await expect.poll(() => core.sent("POST /api/chats/safari/messages").at(-1)?.body).toMatchObject({
    text: "«RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf», стр. 2: крупнее",
    to: [codex],
  });
  await expect(own.getByText("Сообщение ушло в чат: Codex")).toBeVisible();
  await expect(field).toHaveCount(0);
  await own.close();
});

test("every kind of file is within reach of everybody, on every ground", async ({ page, core, isMobile, complaints }) => {
  test.slow();
  core.papers.put(`${PROJECT}/смета.csv`, { kind: "table", sheets: { "": [["Работа", "Часы"], ["Шапка", "12"], ["Письма", "8"]] } });
  core.papers.put(`${PROJECT}/Смета.xlsx`, { kind: "table", sheets: { Январь: [["Шапка", { text: "12", fill: "#1f3864", ink: "#ffffff" }]], Февраль: [["а"]] } });
  core.papers.put(`${PROJECT}/страница.html`, { kind: "page", text: "<h1>Привет</h1>" });
  core.papers.put(`${PROJECT}/запись.wav`, { kind: "sound", media: { type: "audio/wav", bytes: silence() } });
  core.papers.put(`${PROJECT}/сайт.zip`, { kind: "archive", inside: [{ name: "site/index.html", kind: "page", size: 4100 }] });
  const names = ["смета.csv", "Смета.xlsx", "страница.html", "запись.wav", "сайт.zip"].filter((name) => !isDeaf(isMobile) || !name.endsWith(".wav"));
  says(core, names.join(", "));
  for (const theme of ["light", "dark"] as const) {
    core.putSettings({ theme });
    await page.goto(`${core.url}/chat/safari`);
    for (const name of names) {
      await nameIn(page, name).click();
      await expect(seenIn(page).getByRole("button", { name: /^Написать/ })).toBeVisible();
      await page.waitForTimeout(300);
      expect(await hindrances(page), `${theme} ${name}`).toEqual([]);
      if (!isMobile) continue;
      expect(await tooSmall(page), name).toEqual([]);
      expect((await pastTheEdge(page)).past, name).toEqual([]);
      await page.goBack();
    }
  }
  letBrowserBe(complaints);
});
