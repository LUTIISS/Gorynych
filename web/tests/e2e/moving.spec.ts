import type { Page } from "@playwright/test";
import { manyCopies } from "../mock/from-above.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";

const TITLE = "Подложка вкладки растягивается в Safari";
const wide = (page: Page) => isWide(page.viewportSize()?.width);
const question = (page: Page) => page.getByRole("dialog", { name: `Куда перенести «${TITLE}»` });

/** From the menu of its row, in the sidebar or, on a phone, in the list. */
async function askToMove(page: Page) {
  const row = page.locator("[data-chat]").filter({ hasText: TITLE }).first();
  await row.hover();
  await row.getByRole("button", { name: `Действия: ${TITLE}` }).click();
  await page.getByRole("menuitem", { name: "Перенести в проект" }).click();
  await expect(question(page)).toBeVisible();
}

async function choose(page: Page, project: string) {
  await question(page).getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: project }).click();
}

test("a chat goes to another project with everything that was said, and back with one press", async ({ page, core }) => {
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await askToMove(page);
  await expect(question(page)).toContainText("Переписка останется целой, а агенты продолжат в другой папке.");
  await expect(question(page).getByRole("listitem").first()).toHaveText("Claude помнит весь разговор");
  await expect(question(page).getByRole("button", { name: "Перенести" })).toBeDisabled();
  await choose(page, "video-editor");
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await expect(question(page)).toHaveCount(0);
  expect(core.sent("POST /api/chats/move").at(-1)!.body).toEqual({ moves: [{ chatId: "safari", projectId: "video-editor" }] });
  await expect(page.getByText(`«${TITLE}» теперь в проекте video-editor`)).toBeVisible();
  // It stands in the list where it is now, although the hand was in the list a moment ago.
  const list = page.locator("[data-chats] section").filter({ has: page.getByRole("link", { name: /^video-editor/ }) });
  if (wide(page)) await expect(list.locator('[data-chat="safari"]')).toBeVisible({ timeout: 1500 });
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => core.chat("safari").projectId).toBe("gorynych");
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByText("Чат переехал из gorynych в video-editor. Дальше агенты работают в ~/Projects/video-editor")).toBeAttached();
  await expect(page.locator("main header").getByRole("link", { name: "gorynych" })).toBeVisible();
});

test("dropped on a project, a chat asks the same question with the answer filled in", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no sidebar");
  await page.goto(`${core.url}/chat/safari`);
  const row = page.locator("[data-chat]").filter({ hasText: TITLE }).first();
  await row.dragTo(page.getByRole("complementary").getByRole("link", { name: /^video-editor/ }));
  await expect(question(page).getByRole("combobox", { name: "Проект" })).toHaveText("video-editor");
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await expect(page.locator("main header").getByRole("link", { name: "video-editor" })).toBeVisible();
});

test("a chat goes into a working copy of its own project as well", async ({ page, core }) => {
  manyCopies(core);
  core.chat("safari").folder = undefined;
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await askToMove(page);
  await choose(page, "gorynych");
  await expect(question(page).getByRole("button", { name: "Перенести" })).toBeDisabled();
  await question(page).getByRole("combobox", { name: "Рабочая копия" }).click();
  await page.getByRole("option", { name: /ipad-turn/ }).click();
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await expect.poll(() => core.chat("safari").folder).toBe("/Users/me/Projects/gorynych-trees/ipad-turn");
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("link", { name: "копия ipad-turn" })).toBeVisible();
});

test("while somebody answers the chat stays, and follows by itself as soon as they are done", async ({ page, core }) => {
  core.setMember(core.actor("safari").id, { state: "working" });
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await askToMove(page);
  await choose(page, "video-editor");
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await expect(page.getByText(`«${TITLE}» переедет в video-editor, как только там закончат отвечать`)).toBeVisible();
  expect(core.chat("safari").projectId).toBe("gorynych");
  core.setMember(core.actor("safari").id, { state: "idle" });
  await expect.poll(() => core.chat("safari").projectId).toBe("video-editor");
});

test("a chat that is told to follow can be told to stay", async ({ page, core }) => {
  core.setMember(core.actor("safari").id, { state: "working" });
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await askToMove(page);
  await choose(page, "video-editor");
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(page.getByText("Всё снова на прежних местах")).toBeVisible();
  core.setMember(core.actor("safari").id, { state: "idle" });
  await page.waitForTimeout(300);
  expect(core.chat("safari").projectId).toBe("gorynych");
});

test("a chat that cannot go says why in the question itself", async ({ page, core }) => {
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await askToMove(page);
  await choose(page, "video-editor");
  core.state.projects = core.state.projects.filter(({ id }) => id !== "video-editor");
  await question(page).getByRole("button", { name: "Перенести" }).click();
  await expect(question(page).getByRole("alert")).toContainText("Такого проекта нет");
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("the question is within reach of everybody", async ({ page, core, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
      for (const theme of ["light", "dark"] as const) {
        core.putSettings({ theme });
        await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
        const row = page.locator('[data-chat="safari"]').first();
        await row.hover();
        await row.getByRole("button").last().click();
        await page.getByRole("menuitem", { name: /^(Перенести в проект|Move to a project)$/ }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.waitForTimeout(300);
        expect(await hindrances(page), theme).toEqual([]);
        expect((await pastTheEdge(page)).past).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
        if (language === "en") expect(await inRussian(page)).toEqual([]);
      }
    });
  });
}
