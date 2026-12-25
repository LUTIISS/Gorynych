import type { Page } from "@playwright/test";
import { hindrances, inRussian } from "./checks.ts";
import { allDrawn, DECK, deck, DESKTOP, nameIn, panel, PROJECT, says, seenIn } from "./paper-steps.ts";
import { expect, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";

test.skip(({ isMobile }) => isMobile, "a finger does not point");

const preview = (page: Page) => page.locator("[data-preview]");
const seen = (page: Page, words: string) => preview(page).getByRole("status").filter({ hasText: words });

/** The hand comes from beside, goes to the name and rests there. */
async function pointAt(page: Page, name: string) {
  const box = await boxOf(nameIn(page, name));
  await page.mouse.move(box.x + 20, box.y + 60);
  await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 4 });
  return box;
}

/** The hand has gone elsewhere, and nothing lies over the words. */
async function away(page: Page) {
  await page.mouse.move(8, 400);
  await expect(preview(page)).toHaveCount(0);
}

test("whoever points at a file sees its first page, leafs right there, and opens it at the page they are at", async ({ page, core }) => {
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "RU_AIK")).toBeVisible();
  const name = await pointAt(page, "RU_AIK");
  await allDrawn(preview(page));
  await expect(preview(page).getByRole("img", { name: "Страница 1 из 14" })).toBeVisible();
  await expect(preview(page)).toContainText(DECK);
  // It is large enough to know a slide by it, and never lies on the line that is read.
  const card = await boxOf(preview(page));
  expect(card.width).toBeGreaterThan(340);
  expect(card.y + card.height <= name.y || card.y >= name.y + name.height).toBe(true);
  await expect(seen(page, "1 из 14")).toBeVisible();

  await page.mouse.move(card.x + 200, card.y + 100, { steps: 8 });
  await page.mouse.wheel(0, 120);
  await expect(seen(page, "2 из 14")).toBeVisible();
  await expect(preview(page).getByRole("img", { name: "Страница 2 из 14" })).toBeVisible();
  await expect(preview(page).getByRole("img", { name: "Страница 1 из 14" })).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(seen(page, "3 из 14")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await preview(page).getByRole("button", { name: "Следующая страница" }).click();
  await expect(seen(page, "3 из 14")).toBeVisible();
  await expect(preview(page).getByRole("button", { name: "Предыдущая страница" })).toHaveAttribute("aria-disabled", "false");
  await page.mouse.click(card.x + 200, card.y + 100);
  await allDrawn(panel(page));
  await expect(panel(page).getByRole("status").filter({ hasText: "Страница 3 из 14" })).toBeAttached();
  await expect(panel(page).getByRole("img", { name: "Страница 3 из 14" })).toBeInViewport({ ratio: 0.9 });
  await expect(preview(page)).toHaveCount(0);
  // It stands beside the words now, and nobody needs a small one of it.
  await pointAt(page, "RU_AIK");
  await page.waitForTimeout(700);
  await expect(preview(page)).toHaveCount(0);
});

test("the preview stays while the hand is on it or on its way there, and goes when the hand has gone", async ({ page, core }) => {
  deck(core);
  core.papers.put(`${PROJECT}/a.md`, { kind: "markdown", text: "# Привет" });
  says(core, `Готово:\n\n- ${DECK}\n- a.md`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "RU_AIK")).toBeVisible();
  const name = await pointAt(page, "RU_AIK");
  await expect(preview(page)).toBeVisible();
  const card = await boxOf(preview(page));
  // Slowly, along the edge between the two.
  const edge = card.y > name.y ? card.y - 3 : card.y + card.height + 3;
  await page.mouse.move(name.x + 60, edge, { steps: 6 });
  await page.waitForTimeout(400);
  await expect(preview(page)).toBeVisible();
  await page.mouse.move(card.x + 50, card.y + 50, { steps: 6 });
  await page.waitForTimeout(400);
  await expect(preview(page)).toBeVisible();
  await page.mouse.move(card.x + card.width + 80, card.y + 20, { steps: 4 });
  await expect(preview(page)).toHaveCount(0);
  // From name to name the next one comes at once, also when it stands right under the first and the hand is still from then on.
  await pointAt(page, "RU_AIK");
  await expect(preview(page)).toBeVisible();
  const next = await boxOf(nameIn(page, "a.md"));
  const rest = async () => {
    await page.mouse.move(next.x + 10, next.y + 10, { steps: 2 });
    await page.waitForTimeout(700);
  };
  await rest();
  await expect(preview(page).getByRole("heading", { name: "Привет" })).toBeVisible();
  await page.keyboard.press("Escape");
  // The same on a way around, while the first one is just about to go.
  await pointAt(page, "RU_AIK");
  await expect(preview(page)).toBeVisible();
  await page.mouse.move(next.x - 12, next.y + 160);
  await page.waitForTimeout(100);
  await rest();
  await expect(preview(page).getByRole("heading", { name: "Привет" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview(page)).toHaveCount(0);
});

test("a hand that only passes by sees nothing, and nobody asks the Mac for it", async ({ page, core }) => {
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "RU_AIK")).toBeVisible();
  const box = await boxOf(nameIn(page, "RU_AIK"));
  await page.mouse.move(box.x + 30, box.y + 70);
  await page.mouse.move(box.x + 30, box.y - 70, { steps: 6 });
  await page.waitForTimeout(600);
  await expect(preview(page)).toHaveCount(0);
  expect(core.sent("/papers/look")).toEqual([]);
  // The text moves under a hand that is still: nobody has pointed at anything.
  await page.mouse.move(box.x + 30, box.y - 120);
  await page.evaluate(() => document.querySelector(".unanchored")!.scrollBy(0, -130));
  await page.waitForTimeout(600);
  await expect(preview(page)).toHaveCount(0);
});

test("with the keyboard it is a space, as in the Finder", async ({ page, core }) => {
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  const name = nameIn(page, "RU_AIK");
  await name.focus();
  await page.keyboard.press("Space");
  await allDrawn(preview(page));
  for (const [key, words] of [["ArrowRight", "2 из 14"], ["ArrowDown", "3 из 14"], ["ArrowUp", "2 из 14"]] as const) {
    await page.keyboard.press(key);
    await expect(seen(page, words)).toBeVisible();
  }
  await expect(name).toBeFocused();
  await page.keyboard.press("Space");
  await expect(preview(page)).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview(page)).toHaveCount(0);
  await expect(name).toBeFocused();
  // Enter opens it for good, at the page that is seen.
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect(seen(page, "2 из 14")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(panel(page).getByRole("status").filter({ hasText: "Страница 2 из 14" })).toBeAttached();
  await expect(preview(page)).toHaveCount(0);
});

test("whoever is writing keeps the arrows for the words", async ({ page, core }) => {
  deck(core);
  says(core, `Файл: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Добавь iPad");
  await pointAt(page, "RU_AIK");
  await allDrawn(preview(page));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("-");
  await expect(messageBox(page)).toHaveValue("Добавь iPa-d");
  await expect(seen(page, "1 из 14")).toBeVisible();
  // An empty field needs none of them.
  await messageBox(page).fill("");
  await page.keyboard.press("ArrowRight");
  await expect(seen(page, "2 из 14")).toBeVisible();
});

test("a text shows how it begins, a program the line that was meant, a picture itself, and anything else what it is", async ({ page, core }) => {
  deck(core);
  const lines = Array.from({ length: 300 }, (_, at) => `const a${at + 1} = ${at + 1};`);
  core.papers.put(`${PROJECT}/src/long.ts`, { kind: "code", text: lines.join("\n") });
  core.papers.put(`${PROJECT}/план.md`, { kind: "markdown", text: "# План\n\nСначала шапка" });
  core.papers.put(`${DESKTOP}/макет.png`, { kind: "picture", picture: { width: 900, height: 1600, plain: true } });
  core.papers.put(`${DESKTOP}/модель.blend`, { kind: "other", size: 4_200_000 });
  core.papers.put(`${DESKTOP}/договор.pdf`, { kind: "pdf", but: "locked" });
  says(core, `src/long.ts:200, план.md, ${DESKTOP}/макет.png, ${DESKTOP}/модель.blend и ${DESKTOP}/договор.pdf`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "long.ts:200")).toBeVisible();
  await pointAt(page, "long.ts:200");
  await expect(preview(page).locator('[data-line="200"]')).toBeInViewport();
  await away(page);
  await pointAt(page, "план.md");
  await expect(preview(page).getByRole("heading", { name: "План" })).toBeVisible();
  await away(page);
  await pointAt(page, "макет.png");
  await allDrawn(preview(page));
  const picture = await boxOf(preview(page).getByRole("img", { name: "макет.png" }));
  expect(picture.width / picture.height).toBeCloseTo(9 / 16, 1);
  await away(page);
  await pointAt(page, "модель.blend");
  await expect(preview(page)).toContainText("Файл, 4,2 МБ");
  await away(page);
  await pointAt(page, "договор.pdf");
  await expect(preview(page).getByRole("heading", { name: "Нужен пароль" })).toBeVisible();
  await away(page);
  // A press does not need the preview at all.
  await nameIn(page, "план.md").click();
  await expect(preview(page)).toHaveCount(0);
  await expect(seenIn(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
});

test("a table, a page of the web and a folder show what is in them, and a file of the folder opens from there", async ({ page, core }) => {
  core.papers.put(`${PROJECT}/смета.csv`, { kind: "table", sheets: { "": [["Работа", "Часы"], ["Шапка", "12"]] } });
  core.papers.put(`${PROJECT}/страница.html`, { kind: "page", text: "<h1>Привет</h1>" });
  core.papers.put(`${PROJECT}/выпуск/план.md`, { kind: "markdown", text: "# План" });
  core.papers.put(`${PROJECT}/выпуск`, { kind: "folder", inside: [{ name: "план.md", kind: "markdown", size: 120, path: `${PROJECT}/выпуск/план.md` }] });
  says(core, "смета.csv, страница.html и выпуск/");
  await page.goto(`${core.url}/chat/safari`);
  await expect(nameIn(page, "смета.csv")).toBeVisible();
  await pointAt(page, "смета.csv");
  await expect(preview(page).getByRole("cell", { name: "Шапка" })).toBeVisible();
  await away(page);
  await pointAt(page, "страница.html");
  const small = preview(page).locator("iframe");
  await expect(small.contentFrame().getByRole("heading", { name: "Привет" })).toBeVisible();
  // As on a screen, and all of its width is seen.
  expect(await small.evaluate((frame) => frame.clientWidth)).toBe(1024);
  expect((await boxOf(small)).width).toBeLessThanOrEqual((await boxOf(preview(page))).width);
  await away(page);
  await pointAt(page, "выпуск");
  await preview(page).getByRole("button", { name: "план.md" }).click();
  await expect(preview(page)).toHaveCount(0);
  await expect(panel(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("a preview is within reach of everybody, on every ground", async ({ page, core }) => {
      const desk = "/Users/me/Desktop/deck.pdf";
      deck(core, desk);
      core.papers.put(`${PROJECT}/src/app.ts`, { kind: "code", text: '// Note\nexport const answer: number = 42;\n' });
      says(core, `${desk}, \`src/app.ts:2\``);
      for (const [theme, palette] of [["light", "graphite"], ["dark", "plum"], ["light", "sand"], ["dark", "night"]] as const) {
        core.putSettings({ theme, palette });
        await page.goto(`${core.url}/chat/safari`);
        for (const name of ["deck.pdf", "app.ts:2"]) {
          const lane = page.getByRole("article", { name: language === "ru" ? "Ответ: Claude" : "Answer: Claude", exact: true }).last();
          await lane.getByRole("link", { name }).focus();
          await page.keyboard.press("Space");
          await expect(preview(page)).toBeVisible();
          await page.waitForTimeout(300);
          expect(await hindrances(page), `${theme} ${palette} ${name}`).toEqual([]);
          if (language === "en") expect((await inRussian(page)).filter((one) => !/Подложка/.test(one))).toEqual([]);
          await page.keyboard.press("Escape");
        }
      }
    });
  });
}
