import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { allDrawn, DECK, deck, DESKTOP, PROJECT, says, seenIn } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";

const button = (page: Page) => page.getByRole("button", { name: "Файлы чата" });
const list = (page: Page) => page.getByRole("dialog", { name: "Файлы чата" });
const row = (page: Page, name: string) => list(page).getByRole("button", { name });
const wide = (page: Page) => isWide(page.viewportSize()?.width);

/** Claude has made two files, Codex has changed one of them, and the person has given one. */
function work(core: MockCore) {
  deck(core);
  core.papers.put(`${PROJECT}/план.md`, { kind: "markdown", text: "# План" });
  core.papers.put(`${DESKTOP}/бриф.docx`, { kind: "document" });
  core.papers.put(`${PROJECT}/лишнее.md`, { kind: "markdown", text: "Никто о нём не говорил" });
  const [claude, codex] = [core.actor("safari", 0), core.actor("safari", 1)];
  core.sayTo("safari", `Бриф лежит в ${DESKTOP}/бриф.docx`, [claude.id, codex.id]);
  says(core, `Файл: ${DECK}, план в план.md`);
  codex.say("Дописал план.md");
  codex.finish();
}

test("everything that was made in a chat is one press away, and says who has made it", async ({ page, core }) => {
  work(core);
  await page.goto(`${core.url}/chat/safari`);
  await button(page).click();
  await expect(list(page).getByRole("heading", { name: "Сегодня" })).toBeVisible();
  await expect(list(page).getByRole("listitem")).toHaveText([/план\.md.*Codex изменил, /, /для_Антона\.pdf.*Claude сделал, /]);
  await row(page, "RU_AIK").click();
  await allDrawn(seenIn(page));
  if (wide(page)) {
    await expect(list(page)).toHaveCount(0);
    return;
  }
  // On a phone a step back leads to the list again, and one more to the chat.
  await page.goBack();
  await expect(row(page, "план.md")).toBeVisible();
  await page.goBack();
  await expect(list(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeVisible();
  // And a remark goes past both of them.
  await button(page).click();
  await row(page, "план.md").click();
  await seenIn(page).getByRole("button", { name: "Написать о файле" }).click();
  await expect(messageBox(page)).toHaveValue("«план.md»: ");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("what the person has attached, what agents have read and what they have made are three things, in the panel as well", async ({ page, core }) => {
  work(core);
  const [claude, codex] = [core.actor("safari", 0).id, core.actor("safari", 1).id];
  core.papers.put(`${PROJECT}/созвон.md`, { kind: "markdown", text: "Созвон" });
  core.papers.put(`${PROJECT}/web/app.ts`, { kind: "code", text: "1" });
  core.papers.looks.set("safari", new Map([[`${PROJECT}/созвон.md`, [claude, codex]], [`${PROJECT}/web/app.ts`, [claude]]]));
  await page.goto(`${core.url}/chat/safari`);
  await button(page).click();
  const group = (name: string) => list(page).getByRole("radio", { name });
  await expect(group("Сделали 2")).toBeChecked();
  await group("От тебя 1").check();
  await expect(list(page).getByRole("listitem")).toHaveText([/бриф\.docx.*От тебя, /]);
  await group("Читали 2").check();
  await expect(list(page).getByRole("listitem")).toHaveText([/созвон\.md.*Читали Claude и Codex, /]);
  await list(page).getByRole("button", { name: "Код: 1" }).click();
  await expect(row(page, "app.ts")).toBeVisible();

  if (!wide(page)) return;
  await page.setViewportSize({ width: 1440, height: 900 });
  core.state.settings = { ...core.state.settings, overview: { shown: true, face: "chat" } };
  await page.goto(`${core.url}/chat/safari`);
  const files = page.getByRole("complementary", { name: "Сводка" }).getByRole("region", { name: "Файлы чата" });
  await expect(files.getByRole("listitem")).toHaveText([/Прикреплено тобой1бриф\.docx/, /Читали агенты2созвон\.md/, /Сделали агенты2план\.md/]);
  await files.getByRole("button", { name: /Читали агенты/ }).click();
  await expect(group("Читали 2")).toBeChecked();
});

test("the list shows the same preview, beside itself, and the keyboard walks through it", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a finger does not point");
  work(core);
  await page.goto(`${core.url}/chat/safari`);
  await button(page).click();
  const own = await boxOf(row(page, "RU_AIK"));
  await page.mouse.move(own.x + 40, own.y + 60);
  await page.mouse.move(own.x + 60, own.y + 20, { steps: 4 });
  const preview = page.locator("[data-preview]");
  await allDrawn(preview);
  const [card, whole] = [await boxOf(preview), await boxOf(list(page))];
  expect(card.x + card.width).toBeLessThanOrEqual(whole.x);
  // Its buttons are part of the list, and do not close it.
  await page.mouse.move(card.x + 100, card.y + 100, { steps: 5 });
  await preview.getByRole("button", { name: "Следующая страница" }).click();
  await expect(preview.getByRole("status").filter({ hasText: "2 из 14" })).toBeVisible();
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(list(page)).toBeVisible();

  await row(page, "план.md").focus();
  await page.keyboard.press("Space");
  await expect(preview.getByRole("heading", { name: "План" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "RU_AIK")).toBeFocused();
  await expect(preview.getByRole("img", { name: "Страница 1 из 14" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(preview.getByRole("status").filter({ hasText: "2 из 14" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(seenIn(page).getByRole("status").filter({ hasText: "Страница 2 из 14" })).toBeAttached();
});

test("a list that is open goes on with the work, and one without files says what will be there", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await button(page).click();
  await expect(list(page)).toContainText("Здесь собираются файлы, которые агенты сделали или изменили");
  core.papers.put(`${DESKTOP}/ролик.md`, { kind: "markdown", text: "Сценарий" });
  core.actor("video").say(`Готово: ${DESKTOP}/ролик.md`);
  await expect(row(page, "ролик.md")).toBeVisible();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("the list is within reach of everybody", async ({ page, core, isMobile }) => {
      deck(core, "/Users/me/Desktop/deck.pdf");
      says(core, "/Users/me/Desktop/deck.pdf");
      if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
      for (const theme of ["light", "dark"] as const) {
        core.putSettings({ theme });
        await page.goto(`${core.url}/chat/safari?open=papers`);
        await expect(page.getByRole("button", { name: /deck\.pdf/ }).last()).toBeVisible();
        await page.waitForTimeout(300);
        expect(await hindrances(page), theme).toEqual([]);
        expect(await pastTheEdge(page)).toEqual({ past: [], sideways: [] });
        if (language === "en") expect((await inRussian(page)).filter((one) => !/Подложка/.test(one))).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
      }
    });
  });
}
