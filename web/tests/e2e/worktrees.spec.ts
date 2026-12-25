import type { Page } from "@playwright/test";
import { manyCopies } from "../mock/from-above.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";

const TREES = "/Users/me/Projects/gorynych-trees";
const group = (page: Page, name: string) => page.getByRole("region", { name });
const copy = (page: Page, branch: string) => page.locator("main section li").filter({ has: page.getByRole("button", { name: branch, exact: true }) }).first();
const question = (page: Page) => page.getByRole("alertdialog");

test("all folders of a project stand in one picture: what is in work, what has to be saved first, and what may go", async ({ page, core }) => {
  manyCopies(core);
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await expect(page.getByRole("heading", { level: 1, name: "Рабочие копии" })).toBeVisible();
  await expect(page.getByText("Когда готовое попадает в main, папку можно убрать.")).toBeVisible();
  await expect(page.getByText("6 папок, вместе 6,5 ГБ")).toBeVisible();

  const working = group(page, "В работе").getByRole("listitem");
  await expect(working.first()).toContainText("limits-tabs");
  await expect(working.first()).toContainText("впереди main на 4, позади на 1, 2 файла изменено, 1 коммит только на этом Mac");
  await expect(working.first().getByRole("link", { name: "Подложка вкладки растягивается в Safari" })).toBeVisible();

  const turn = copy(page, "ipad-turn");
  await expect(group(page, "Сначала сохрани")).toContainText("Здесь есть то, чего больше нигде нет.");
  await expect(turn).toContainText("~/Projects/gorynych-trees/ipad-turn");
  await expect(turn).toContainText("874 МБ");
  const lost = turn.getByRole("list", { name: "Чего больше нигде нет" }).getByRole("listitem");
  await expect(lost).toHaveText([
    "Не в коммитах: web/src/index.css, web/src/lib/hooks.ts, web/src/shell/shell.tsx и ещё 2",
    "Только на этом Mac: «Поворот iPad не дёргает страницу», «Высота считается один раз»",
    "git этого не хранит: .env",
  ]);
  await expect(copy(page, "feature/voice")).toContainText("«Первый набросок»");

  await expect(group(page, "Можно убрать")).toContainText("Освободится до 2 ГБ. Ветки и коммиты останутся.");
  await expect(copy(page, "export-pdf")).toContainText("всё уже в main, всё в коммитах");
  await expect(group(page, "Можно убрать")).toContainText("папки больше нет");
});

test("one press lets everything go that may, one after another, and it can be stopped", async ({ page, core }) => {
  manyCopies(core);
  core.above.removing = 700;
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await page.getByRole("button", { name: "Убрать все: 3" }).click();
  await expect(question(page)).toContainText("Убрать 3 копии?");
  await expect(question(page)).toContainText("Уйдут: export-pdf, fix-login, try-svelte.");
  await question(page).getByRole("button", { name: "Убрать" }).click();
  await expect(page.getByText("Убираю 1 из 3")).toBeVisible();
  await expect(copy(page, "export-pdf")).toContainText("Убираю");
  await expect(page.getByText("Убираю 2 из 3")).toBeVisible();
  await expect(copy(page, "export-pdf")).toHaveCount(0);
  await page.getByRole("button", { name: "Хватит" }).click();
  await expect(page.getByText("Убраны 2 копии, освободилось до 2 ГБ.")).toBeVisible();
  // What was not begun stays, and nothing that has to be saved first was touched.
  await expect(group(page, "Можно убрать").getByRole("listitem")).toHaveCount(1);
  expect(core.above.trees.gorynych!.map(({ branch }) => branch)).toEqual(["main", "limits-tabs", "ipad-turn", "feature/voice", "try-svelte"]);
  // Their branches are still there.
  await page.getByText("Ветки без папки: 5").click();
  await expect(page.locator("details").getByRole("listitem").filter({ hasText: "export-pdf" })).toBeVisible();
});

test("a copy says by name what would be lost with it, and its chats go on in the folder of the project", async ({ page, core }) => {
  manyCopies(core);
  core.above.trees.gorynych![5]!.changed = 0;
  core.above.copies[`${TREES}/fix-login`]!.unknown = [".env", "uploads/"];
  core.chat("safari").folder = `${TREES}/fix-login`;
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await copy(page, "fix-login").getByRole("button", { name: "Действия с копией fix-login" }).click();
  await page.getByRole("menuitem", { name: "Убрать" }).click();
  await expect(question(page)).toContainText("Убрать копию fix-login?");
  await expect(question(page)).toContainText("освободится до 843 МБ");
  await expect(question(page)).toContainText("Ветка fix-login и её коммиты останутся в проекте.");
  await expect(question(page)).toContainText("Вместе с папкой пропадёт то, чего больше нигде нет: .env, uploads.");
  await expect(question(page)).toContainText("Чат отсюда продолжит в папке проекта.");
  await question(page).getByRole("button", { name: "Убрать" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(copy(page, "fix-login")).toHaveCount(0);
  expect(core.sent(`DELETE /api/projects/gorynych/trees?path=${encodeURIComponent(`${TREES}/fix-login`)}`)[0]!.body).toEqual({ lose: [".env", "uploads/"] });
  expect(core.chat("safari").folder).toBeUndefined();
  // What is in no commit cannot be thrown away at all, and one press asks for it to be saved.
  await copy(page, "ipad-turn").getByRole("button", { name: "Действия с копией ipad-turn" }).click();
  await page.getByRole("menuitem", { name: "Убрать" }).click();
  await expect(question(page)).toContainText("Копию ipad-turn убирать рано");
  await question(page).getByRole("button", { name: "Попросить сохранить" }).click();
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(/ещё не сохранено/);
  expect(core.above.trees.gorynych!.some(({ branch }) => branch === "ipad-turn")).toBe(true);
});

test("whoever has worked in a copy is asked to save it, and nothing is sent by itself", async ({ page, core }) => {
  manyCopies(core);
  const chat = core.chat("safari");
  Object.assign(chat, { folder: `${TREES}/ipad-turn`, updatedAt: new Date(Date.now() - 6 * 24 * 60 * 60_000).toISOString() });
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  const words = "Посмотри, что в этой рабочей копии ещё не сохранено, и разложи по понятным коммитам. Потом отправь ветку";
  await copy(page, "ipad-turn").getByRole("button", { name: "Попросить сохранить" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
  await expect(page.getByRole("textbox", { name: "Сообщение" })).toHaveValue(`${words} ipad-turn на сервер.`);
  // Where nobody has worked a new chat begins in that very folder.
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await copy(page, "feature/voice").getByRole("button", { name: "Попросить сохранить" }).click();
  await expect(page.getByRole("combobox", { name: "Рабочая копия" })).toContainText("feature/voice");
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(`${words} feature/voice на сервер.`);
  expect(core.sent("POST /api/chats").filter(({ path }) => path === "/api/chats")).toEqual([]);
});

test("a branch that lies in no folder gets one, and from there its files are one press away", async ({ page, core }) => {
  manyCopies(core);
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await page.getByText("Ветки без папки: 3").click();
  const branch = page.locator("details").getByRole("listitem").filter({ hasText: "sidebar-width" });
  await expect(branch).toContainText("только на этом Mac, Ширина списка запоминается");
  await branch.hover();
  await branch.getByRole("button", { name: "Действия с копией sidebar-width" }).click();
  await page.getByRole("menuitem", { name: "Открыть в своей папке" }).click();
  await expect(page.getByText("Копия sidebar-width готова")).toBeVisible();
  await expect(copy(page, "sidebar-width")).toContainText("своих коммитов нет");
  await expect(page.getByText("Ветки без папки: 2")).toBeVisible();
  await copy(page, "sidebar-width").getByRole("button", { name: "sidebar-width", exact: true }).click();
  if (isWide(page.viewportSize()?.width)) await expect(page.getByRole("radio", { name: "Файлы" })).toBeChecked();
  else await expect(page).toHaveURL(`${core.url}/files`);
  await expect(page.getByRole("button", { name: /gorynych.*sidebar-width/ })).toBeVisible();
});

test("the files of a copy come up also where the sidebar is folded away, and where there is no room for one", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has a screen for them");
  manyCopies(core);
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await page.getByRole("button", { name: "Свернуть панель" }).click();
  await copy(page, "ipad-turn").getByRole("button", { name: "ipad-turn", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Файлы" })).toBeChecked();
  // An iPad that stands upright has only a strip there, and it leads to the same.
  await page.setViewportSize({ width: 834, height: 1000 });
  await copy(page, "limits-tabs").getByRole("button", { name: "limits-tabs", exact: true }).click();
  await expect(page).toHaveURL(`${core.url}/files`);
  await expect(page.getByRole("button", { name: /gorynych.*limits-tabs/ })).toBeVisible();
  await page.goto(`${core.url}/chats`);
  await page.getByRole("link", { name: "Файлы", exact: true }).click();
  await expect(page).toHaveURL(`${core.url}/files`);
});

test("a new copy is begun right where one looks for the others", async ({ page, core }) => {
  manyCopies(core);
  await page.goto(`${core.url}/${isWide(page.viewportSize()?.width) ? "chat/safari" : "files"}`);
  if (isWide(page.viewportSize()?.width)) await page.getByRole("radio", { name: "Файлы" }).click();
  await page.getByRole("button", { name: "Показать другую папку" }).click();
  await page.getByRole("link", { name: "Новая копия" }).click();
  await expect(page.getByRole("textbox", { name: "Название ветки" })).toBeFocused();
  // Whoever has changed their mind is left with the page itself.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Название ветки" })).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/project/gorynych/worktrees`);
});

test("one gets there from the chat that works in a copy, and from the page of the project", async ({ page, core }) => {
  manyCopies(core);
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("link", { name: "копия limits-tabs" }).click();
  await expect(page).toHaveURL(`${core.url}/project/gorynych/worktrees`);
  await page.goto(`${core.url}/project/gorynych`);
  await page.getByRole("link", { name: "Сколько они занимают и что можно убрать" }).click();
  await expect(group(page, "Можно убрать")).toBeVisible();
  await page.getByRole("button", { name: "Новая копия" }).click();
  await page.getByRole("textbox", { name: "Название ветки" }).fill("feature/board");
  await page.getByRole("button", { name: "Создать" }).click();
  await expect(group(page, "В работе")).toContainText("feature/board");
});

test("a project that lies in one folder says what a second one would be good for", async ({ page, core }) => {
  core.above.trees.gorynych = [{ path: "/Users/me/Projects/gorynych", branch: "main", main: true, changed: 0, subject: "Первый шаг" }];
  await page.goto(`${core.url}/project/gorynych/worktrees`);
  await expect(page.getByText("Можно завести рядом ещё одну, с тем же проектом и своей веткой")).toBeVisible();
  await expect(page.getByText("Считаю, сколько они занимают")).toBeVisible();
  core.above.copies["/Users/me/Projects/gorynych"] = { size: 12_000_000 };
  await expect(page.getByText("1 папка, вместе 12 МБ")).toBeVisible();
  await page.goto(`${core.url}/project/video-editor/worktrees`);
  await expect(page.getByText("В этой папке нет git, поэтому и копий нет.")).toBeVisible();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("the picture is within reach of everybody", async ({ page, core, isMobile }) => {
      manyCopies(core);
      if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
      for (const theme of ["light", "dark"] as const) {
        core.putSettings({ theme });
        await page.goto(`${core.url}/project/gorynych/worktrees`);
        await expect(page.locator("main section").nth(2)).toBeVisible();
        await page.locator("details summary").click();
        expect(await hindrances(page), theme).toEqual([]);
        expect((await pastTheEdge(page)).past).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
        if (language === "en") expect(await inRussian(page)).toEqual([]);
      }
    });
  });
}
