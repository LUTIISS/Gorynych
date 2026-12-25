import type { Page } from "@playwright/test";
import { manyThings } from "../mock/from-above.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";

const wide = (page: Page) => isWide(page.viewportSize()?.width);
/** The list: in the sidebar, and on a phone the page itself. */
const list = (page: Page) => page.locator(wide(page) ? "aside" : "main").first();
const row = (page: Page, id: string) => list(page).locator(`[data-chat="${id}"]`);
const tick = (page: Page, id: string) => row(page, id).getByRole("checkbox");
const bar = (page: Page) => page.getByRole("group", { name: "Выбранные чаты" });

/** From the menu of one chat, by its three dots. */
async function beginWith(page: Page, id: string) {
  await row(page, id).hover();
  await row(page, id).getByRole("button", { name: /^Действия: / }).click();
  await page.getByRole("menuitem", { name: "Выбрать несколько" }).click();
  await expect(tick(page, id)).toBeChecked();
}

test("many chats go into the archive with one press, and all of them come back with another", async ({ page, core }) => {
  manyThings(core);
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await beginWith(page, "video");
  await expect(tick(page, "video")).toBeFocused();
  await expect(bar(page)).toContainText("Выбрано: 1");
  await tick(page, "toast").click();
  await list(page).getByRole("button", { name: "Все чаты проекта me" }).click();
  // Also those that were folded away are seen before something happens to them.
  await expect(tick(page, "keys")).toBeChecked();
  await expect(bar(page)).toContainText("Выбрано: 14");
  await tick(page, "keys").click();
  await expect(bar(page)).toContainText("Выбрано: 13");
  await bar(page).getByRole("button", { name: "В архив" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByText("13 чатов в архиве.")).toBeVisible();
  expect(core.state.chats.filter(({ archived }) => archived)).toHaveLength(14);
  expect(core.chat("keys").archived).toBe(false);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(page.getByText("Вернулись 13 чатов.")).toBeVisible();
  expect(core.state.chats.filter(({ archived }) => archived).map(({ id }) => id)).toEqual(["old"]);
});

test("Shift takes everything from the open chat to this one, and Escape lets go of all", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no Shift");
  manyThings(core);
  await page.goto(`${core.url}/chat/search`);
  await row(page, "photos").getByRole("link").click({ modifiers: ["Shift"] });
  await expect(page).toHaveURL(`${core.url}/chat/search`);
  for (const id of ["search", "card", "photos"]) await expect(tick(page, id)).toBeChecked();
  await expect(bar(page)).toContainText("Выбрано: 3");
  // From the last one that was pressed, also upwards.
  await tick(page, "twice").click();
  await tick(page, "shopping").click({ modifiers: ["Shift"] });
  await expect(bar(page)).toContainText("Выбрано: 5");
  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveCount(0);
  await expect(row(page, "shopping").getByRole("link")).toBeFocused();
  // Far below in another project it is only that one.
  await row(page, "toast").getByRole("link").click({ modifiers: ["Shift"] });
  await expect(bar(page)).toContainText("Выбрано: 1");
});

test("many chats go to another project at once, and what nobody can move now follows", async ({ page, core }) => {
  manyThings(core);
  core.setMember(core.actor("card").id, { state: "working" });
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await beginWith(page, "search");
  for (const id of ["card", "photos"]) await tick(page, id).click();
  await bar(page).getByRole("button", { name: "Перенести" }).click();
  const question = page.getByRole("dialog", { name: "Куда перенести 3 чата" });
  await expect(question.getByRole("listitem").first()).toHaveText("Claude помнит весь разговор");
  await question.getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: "video-editor" }).click();
  await question.getByRole("button", { name: "Перенести" }).click();
  await expect(page.getByText("2 чата теперь в проекте video-editor. Ещё 1 переедет, как только там закончат отвечать.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  expect(core.sent("POST /api/chats/move").at(-1)!.body.moves).toEqual(["search", "card", "photos"].map((chatId) => ({ chatId, projectId: "video-editor" })));
  const places = () => ["search", "card", "photos"].map((id) => core.chat(id).projectId);
  expect(places()).toEqual(["video-editor", "me", "video-editor"]);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(places).toEqual(["me", "me", "me"]);
  core.setMember(core.actor("card").id, { state: "idle" });
  await page.waitForTimeout(300);
  expect(places()).toEqual(["me", "me", "me"]);
});

test("whoever drags one of them takes all along", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no sidebar");
  manyThings(core);
  await page.goto(`${core.url}/chat/safari`);
  await beginWith(page, "search");
  await tick(page, "card").click();
  // What can be done with them lies over the end of the list, and there nothing can be dropped.
  await row(page, "card").evaluate((one) => one.closest(".scroller")!.scrollBy(0, 120));
  await row(page, "card").dragTo(page.getByRole("complementary").getByRole("link", { name: /^studio-site/ }));
  const question = page.getByRole("dialog", { name: "Куда перенести 2 чата" });
  await expect(question.getByRole("combobox", { name: "Проект" })).toHaveText("studio-site");
  await question.getByRole("button", { name: "Перенести" }).click();
  await expect.poll(() => [core.chat("search").projectId, core.chat("card").projectId]).toEqual(["studio-site", "studio-site"]);
});

test("nobody is cut off without a question, and out of the trash all of them come back or go for good", async ({ page, core }) => {
  manyThings(core);
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await beginWith(page, "video");
  await tick(page, "toast").click();
  await bar(page).getByRole("button", { name: "Удалить" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Удалить 2 чата?");
  await expect(question).toContainText("В 1 чате ещё работают, и там всё остановится.");
  await question.getByRole("button", { name: "Остановить и удалить" }).click();
  await expect(page.getByText("2 чата в корзине.")).toBeVisible();

  await page.goto(`${core.url}/chats?tab=trash`);
  const thrown = page.locator('main [data-chat="video"]');
  await thrown.getByRole("link").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Выбрать несколько" }).click();
  await bar(page).getByRole("button", { name: "Все в этом списке" }).click();
  await expect(bar(page)).toContainText("Выбрано: 3");
  await page.locator('main [data-chat="thrown"]').getByRole("checkbox").click();
  await bar(page).getByRole("button", { name: "Вернуть" }).click();
  await expect(page.getByText("Вернулись 2 чата.")).toBeVisible();
  expect([core.chat("video").deletedAt, core.chat("toast").deletedAt]).toEqual([undefined, undefined]);
  await page.locator('main [data-chat="thrown"]').getByRole("link").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Выбрать несколько" }).click();
  await bar(page).getByRole("button", { name: "Стереть" }).click();
  await expect(question).toContainText("Стереть 1 чат навсегда?");
  await question.getByRole("button", { name: "Стереть" }).click();
  await expect.poll(() => core.state.chats.some(({ id }) => id === "thrown")).toBe(false);
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("choosing is within reach of everybody", async ({ page, core, isMobile }) => {
      manyThings(core);
      if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
      for (const theme of ["light", "dark"] as const) {
        core.putSettings({ theme });
        await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
        await row(page, "search").hover();
        await row(page, "search").getByRole("button").last().click();
        await page.getByRole("menuitem", { name: /^(Выбрать несколько|Select several)$/ }).click();
        await tick(page, "card").click();
        expect(await hindrances(page), theme).toEqual([]);
        expect((await pastTheEdge(page)).past).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
        if (language === "en") expect(await inRussian(page)).toEqual([]);
      }
    });
  });
}
