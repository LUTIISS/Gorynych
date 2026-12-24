import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { folderWith } from "../mock/folders.ts";
import { findField, folderDialog, openFolder, pathField, takeButton } from "./folder-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

const HOME = "/Users/me";

async function open(page: Page, core: MockCore) {
  await page.goto(`${core.url}/projects?open=folders`);
  await expect(folderDialog(page).getByText("Documents")).toBeVisible();
}

const column = (page: Page, name: string) => folderDialog(page).getByRole("listbox", { name: `Папки в «${name}»` });
const option = (page: Page, name: string) => folderDialog(page).getByRole("option", { name });
const item = (page: Page, name: string) => folderDialog(page).getByRole("treeitem", { name });
const chooseView = (page: Page, name: string) => folderDialog(page).getByRole("radio", { name }).click();
/** The path of the row that has the focus. */
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-path"));
/** What the page has asked to look into, and how often. */
const looked = (core: MockCore, path: string) => core.sent(`GET /api/folders?path=${path}`).length;

test("columns open one beside the other, and the last one stays in sight", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has room for one folder at a time");
  await open(page, core);
  await option(page, "Projects").click();
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await expect(pathField(page)).toHaveValue("~/Projects");
  await option(page, "gorynych").click();
  await option(page, "web").click();
  await option(page, "src").click();
  await option(page, "components").click();
  await expect(pathField(page)).toHaveValue("~/Projects/gorynych/web/src/components");
  await expect(column(page, "components").getByRole("option")).toHaveText(["ui"]);
  await expect(option(page, "ui")).toBeInViewport({ ratio: 1 });
  await expect(option(page, "components")).toHaveAttribute("aria-selected", "true");
  await expect(option(page, "components")).toBeInViewport({ ratio: 1 });

  // Another one in an earlier column takes the place of everything after it.
  await option(page, "docs").click();
  await expect(column(page, "web")).toHaveCount(0);
  await expect(folderDialog(page).getByText("macOS не пускает Горыныча в эту папку.")).toBeVisible();
  // Wide enough for the longest name, and no wider than a hand can take in.
  const widths = await folderDialog(page).getByRole("listbox").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().width));
  for (const width of widths) expect(width).toBeGreaterThanOrEqual(176);
  for (const width of widths) expect(width).toBeLessThanOrEqual(320);

  await option(page, "recipes").click();
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: `${HOME}/Projects/recipes` });
  await expect(page.getByText("~/Projects/recipes")).toBeVisible();
});

test("a long column stays where it was scrolled when a folder in it is chosen", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has room for one folder at a time");
  const many = Array.from({ length: 60 }, (_, place) => `папка ${String(place + 1).padStart(2, "0")}`);
  core.folders = {
    ...core.folders,
    [`${HOME}/Projects`]: folderWith(`${HOME}/Projects`, many),
    ...Object.fromEntries(many.map((name) => [`${HOME}/Projects/${name}`, folderWith(`${HOME}/Projects/${name}`, ["внутри"])])),
  };
  await open(page, core);
  await option(page, "Projects").click();
  const far = option(page, "папка 40");
  await far.scrollIntoViewIfNeeded();
  await column(page, "Projects").evaluate((view) => view.scrollBy(0, 80));
  const before = await boxOf(far);
  await far.click();
  await expect(column(page, "папка 40")).toBeVisible();
  expect((await boxOf(far)).y).toBeCloseTo(before.y, 0);
  await option(page, "папка 41").click();
  await expect(column(page, "папка 41")).toBeVisible();
  expect((await boxOf(far)).y).toBeCloseTo(before.y, 0);
});

test("the keyboard walks through the columns as in the Finder, and the focus is always seen", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  await open(page, core);
  // Right after opening nothing is chosen, so Enter does not take the home folder by mistake.
  await page.keyboard.press("Enter");
  expect(core.sent("POST /api/projects")).toHaveLength(0);

  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe(`${HOME}/Desktop`);
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toBe(`${HOME}/Desktop`);
  await page.keyboard.press("End");
  expect(await focused(page)).toBe("/Volumes/HDD");
  await expect(takeButton(page)).toHaveText("Добавить «Диск HDD»");
  // Letters jump to a name, and the same letter goes on to the next one with it.
  await page.keyboard.type("d");
  expect(await focused(page)).toBe(`${HOME}/Desktop`);
  await page.waitForTimeout(900);
  await page.keyboard.type("do");
  expect(await focused(page)).toBe(`${HOME}/Documents`);
  await page.waitForTimeout(900);
  await page.keyboard.type("pro");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(ring).toBe("solid");

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects/archive`);
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe(`${HOME}/Projects/recipes`);
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  // At the first column there is nothing at the left, and Command with up still leads home.
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  await page.keyboard.press("Meta+ArrowUp");
  await expect(takeButton(page)).toHaveText("Добавить «me»");
  await expect(column(page, "me")).toBeFocused();

  await page.keyboard.type("pro");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects/archive`);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: `${HOME}/Projects/recipes` });
});

test("folders with Latin names are found by their letters with the Russian layout on too", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  await open(page, core);
  for (const [key, code] of [["з", "KeyP"], ["к", "KeyR"]] as const) {
    await page.evaluate(
      ([key, code]) =>
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true })),
      [key, code] as const,
    );
  }
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects`);
});

test("a folder that is only passed by is not looked into, so macOS asks nothing for nothing", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  await open(page, core);
  for (let step = 0; step < 5; step += 1) await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  await expect(option(page, "recipes")).toBeVisible();
  for (const name of ["Desktop", "Documents", "Downloads", "Movies"]) expect(looked(core, `${HOME}/${name}`), name).toBe(0);
});

test("a folder unfolds in its place, and stays so until the dialog is closed", async ({ page, core, viewport, isMobile }) => {
  test.skip(!isWide(viewport?.width) || isMobile, "a phone has room for one folder at a time");
  await open(page, core);
  await chooseView(page, "Дерево");
  const names = () => folderDialog(page).getByRole("treeitem").allInnerTexts();
  await expect(item(page, "Projects")).toHaveAttribute("aria-expanded", "false");
  // One press chooses, two unfold.
  await item(page, "Projects").click();
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await expect(item(page, "recipes")).toHaveCount(0);
  await item(page, "Projects").dblclick();
  await expect(item(page, "Projects")).toHaveAttribute("aria-expanded", "true");
  await expect(item(page, "recipes")).toHaveAttribute("aria-level", "2");
  await expect(item(page, "recipes")).toHaveAttribute("aria-posinset", "2");
  await expect(item(page, "recipes")).toHaveAttribute("aria-setsize", "5");
  // The triangle unfolds without choosing.
  await item(page, "gorynych").locator("[data-triangle]").click();
  await expect(item(page, "crates")).toBeVisible();
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");

  // The keyboard: right unfolds and goes in, left goes out and folds.
  await item(page, "gorynych").click();
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe(`${HOME}/Projects/gorynych/apps`);
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe(`${HOME}/Projects/gorynych`);
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, "crates")).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  await page.keyboard.type("vi");
  expect(await focused(page)).toBe(`${HOME}/Projects/video-editor`);
  await page.keyboard.press("ArrowRight");
  await expect(item(page, "packages")).toBeVisible();

  // Folded around the chosen one, it is not lost: the outer folder is chosen instead.
  await item(page, "Projects").locator("[data-triangle]").click();
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await item(page, "Projects").locator("[data-triangle]").click();
  const before = await names();
  expect(before.join()).toContain("packages");
  await chooseView(page, "Колонки");
  await expect(column(page, "Projects")).toBeVisible();
  await chooseView(page, "Дерево");
  expect(await names()).toEqual(before);

  await page.keyboard.press("Escape");
  await page.goto(`${core.url}/projects?open=folders`);
  // The view is kept on the Mac, and what was unfolded is not.
  await expect(item(page, "Projects")).toHaveAttribute("aria-expanded", "false");
  expect(core.state.settings).toMatchObject({ folderView: "tree" });
});

test("one folder at a time: a press goes in, and the way up leads back to the same place", async ({ page, core, isMobile }) => {
  const many = Array.from({ length: 40 }, (_, place) => `папка ${String(place + 1).padStart(2, "0")}`);
  core.folders = {
    ...core.folders,
    [`${HOME}/Projects/archive`]: folderWith(`${HOME}/Projects/archive`, many),
    [`${HOME}/Projects/archive/папка 30`]: folderWith(`${HOME}/Projects/archive/папка 30`, []),
  };
  await open(page, core);
  if (!isMobile) await chooseView(page, "Список");
  else await expect(folderDialog(page).getByRole("radio")).toHaveCount(0);
  const into = (name: string) =>
    folderDialog(page).getByRole("listitem").filter({ hasText: name }).getByRole("button").first().click();
  await expect(folderDialog(page).getByRole("button", { name: "Выше" })).toBeDisabled();
  await into("Projects");
  // A project is taken right from its row.
  await expect(folderDialog(page).getByRole("listitem").filter({ hasText: "gorynych" })).toContainText("Уже в списке");
  await expect(folderDialog(page).getByRole("button", { name: "Добавить проект recipes" })).toBeVisible();
  await into("archive");
  const last = folderDialog(page).getByRole("listitem").filter({ hasText: "папка 30" });
  await last.scrollIntoViewIfNeeded();
  const place = (await boxOf(last)).y;
  await into("папка 30");
  await expect(folderDialog(page).getByText("В этой папке нет других папок.")).toBeVisible();
  await expect(pathField(page)).toHaveValue("~/Projects/archive/папка 30");
  await folderDialog(page).getByRole("button", { name: "Выше" }).click();
  await expect(last).toBeInViewport();
  expect(Math.abs((await boxOf(last)).y - place)).toBeLessThan(2);
  await takeButton(page).click();
  await expect.poll(() => core.sent("POST /api/projects")[0]?.body).toEqual({ path: `${HOME}/Projects/archive` });
});

test("the list is led with the keyboard too", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  core.state.settings = { folderView: "list" };
  await open(page, core);
  await page.keyboard.type("pro");
  expect(await focused(page)).toBe(`${HOME}/Projects`);
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects/archive`);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects`);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => focused(page)).toBe(`${HOME}/Projects/archive`);
  // Come to with Tab, a button of its own means itself.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(folderDialog(page).getByRole("button", { name: "Добавить проект recipes" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: `${HOME}/Projects/recipes` });
});

test("a path is typed or pasted the way it is written anywhere, and a wrong one leaves everything as it was", async ({
  page,
  core,
}) => {
  core.folders = {
    ...core.folders,
    [HOME]: folderWith(HOME, ["Projects", "Мои проекты"]),
    [`${HOME}/Мои проекты`]: folderWith(`${HOME}/Мои проекты`, ["сайт*"]),
    [`${HOME}/.config`]: folderWith(`${HOME}/.config`, ["nvim"]),
  };
  await page.goto(`${core.url}/projects?open=folders`);
  const field = pathField(page);
  await expect(field).toHaveValue("~");
  for (const written of ["~/Мои\\ проекты", '"~/Мои проекты/"', `${HOME}/Мои проекты`, "Мои проекты"]) {
    await field.fill(written);
    await field.press("Enter");
    await expect(field, written).toHaveValue("~/Мои проекты");
    await expect(takeButton(page)).toHaveText("Добавить «Мои проекты»");
    await expect(folderDialog(page).getByText("сайт")).toBeVisible();
    await field.fill("~");
    await field.press("Enter");
    await expect(takeButton(page)).toHaveText("Добавить «me»");
  }

  await field.fill("~/Мои проекты");
  await field.press("Enter");
  await expect(folderDialog(page).getByText("сайт")).toBeVisible();
  await field.fill("~/Мои проекты/сйат");
  await field.press("Enter");
  await expect(field).toHaveAccessibleDescription("Такой папки нет");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveValue("~/Мои проекты/сйат");
  await expect(folderDialog(page).getByText("сайт")).toBeVisible();
  await expect(takeButton(page)).toHaveText("Добавить «Мои проекты»");
  await field.fill("/etc");
  await field.press("Enter");
  await expect(field).toHaveAccessibleDescription("Показываю только папки внутри /Users/me и на дисках");
  // Escape gives the field its path back, and closes only then.
  await field.press("Escape");
  await expect(field).toHaveValue("~/Мои проекты");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");

  // A hidden folder is in no list, and one may still go there.
  await field.fill("~/.config");
  await field.press("Enter");
  await expect(takeButton(page)).toHaveText("Добавить «.config»");
  await expect(folderDialog(page).getByText("nvim")).toBeVisible();
  await field.press("Escape");
  await expect(folderDialog(page)).toHaveCount(0);
});

test("the path gives way to what is typed next, and a slash begins one from anywhere", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  await open(page, core);
  await option(page, "Projects").click();
  await pathField(page).click();
  await page.keyboard.type("~/Movies");
  await expect(pathField(page)).toHaveValue("~/Movies");
  await page.keyboard.press("Enter");
  // The next Enter takes the folder one has come to.
  await expect.poll(() => focused(page)).toBe(`${HOME}/Movies`);
  await expect(folderDialog(page).getByText("Других папок внутри нет")).toBeVisible();
  await page.keyboard.type("/Volumes/HDD");
  await expect(pathField(page)).toBeFocused();
  await expect(pathField(page)).toHaveValue("/Volumes/HDD");
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("/Volumes/HDD");
  await page.keyboard.press("Enter");
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: "/Volumes/HDD" });
});

test("folders are found by words from anywhere, and the found letters are marked", async ({ page, core, isMobile }) => {
  await open(page, core);
  await findField(page).fill("ракета");
  await expect(folderDialog(page).getByText("Папок с таким названием нет")).toBeVisible();
  await findField(page).fill("");
  await expect(folderDialog(page).getByText("Documents")).toBeVisible();

  await findField(page).pressSequentially("site stu", { delay: 20 });
  const found = isMobile
    ? folderDialog(page).getByRole("list", { name: "Найти папку" }).getByRole("listitem")
    : folderDialog(page).getByRole("listbox", { name: "Найти папку" }).getByRole("option");
  await expect(found).toHaveCount(1);
  await expect(found).toContainText("~/Projects/studio-site");
  await expect(found.locator("mark")).toHaveText(["stu", "site"]);
  // Asked when the typing has stopped, not at every letter.
  expect(core.sent("/api/folders/find?q=").map(({ path }) => decodeURIComponent(path))).toEqual([
    "/api/folders/find?q=ракета",
    "/api/folders/find?q=site stu",
  ]);

  await findField(page).fill("arch");
  // One is a folder, the other lies on a drive.
  await expect(found).toHaveCount(2);
  if (isMobile) {
    // A tap goes in, and the search is over.
    await found.filter({ hasText: "/Volumes/HDD/archive" }).getByRole("button", { name: "Открыть папку archive" }).click();
    await expect(pathField(page)).toHaveValue("/Volumes/HDD/archive");
    await expect(takeButton(page)).toHaveText("Добавить «archive»");
    return;
  }
  await expect(findField(page)).toHaveAttribute("aria-activedescendant", (await found.first().getAttribute("id"))!);
  await page.keyboard.press("ArrowDown");
  await expect(found.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(found.first()).toHaveAttribute("aria-selected", "true");
  // A press chooses and leaves the words where they are, two go in.
  await found.nth(1).click();
  await expect(takeButton(page)).toHaveText("Добавить «archive»");
  await expect(findField(page)).toBeFocused();
  const path = (await found.nth(1).innerText()).split("\n").at(-1)!.trim();
  await found.nth(1).dblclick();
  await expect(pathField(page)).toHaveValue(path);
  await expect(findField(page)).toHaveValue("");
});

test("an answer to earlier words never takes the place of a newer one, and what fits already stays meanwhile", async ({ page, core }) => {
  await open(page, core);
  const names = folderDialog(page).locator("mark");
  const letGo = core.hold("find?q=рец");
  await findField(page).fill("рец");
  await expect(folderDialog(page).getByText("Ищу папки")).toBeVisible();
  await expect.poll(() => core.sent("find?q=рец").length).toBe(1);
  await findField(page).fill("s");
  await expect(names.first()).toBeVisible();
  letGo();
  await page.waitForTimeout(200);
  await expect(folderDialog(page).getByText("Папок с таким названием нет")).toHaveCount(0);

  // The next letter narrows what is there at once, before the Mac has answered.
  core.hold("find?q=si");
  await findField(page).fill("si");
  await expect(names).toHaveText(["si"]);
  await expect(folderDialog(page).getByText("Ищу папки")).toBeVisible();
  await expect(folderDialog(page).getByText("~/Projects/studio-site")).toBeVisible();
});

test("a search that has failed says why, and asks again when the connection is back", async ({ page, core }) => {
  await open(page, core);
  core.failures.push({ request: "/api/folders/find", how: "refuse", problem: "Диск занят." });
  await findField(page).fill("site");
  await expect(folderDialog(page).getByRole("alert")).toHaveText("Поискать не получилось. Диск занят.");
  await folderDialog(page).getByRole("button", { name: "Повторить" }).click();
  await expect(folderDialog(page).getByText("~/Projects/studio-site")).toBeVisible();

  await core.stop();
  await findField(page).fill("rec");
  await expect(folderDialog(page).getByRole("alert")).toContainText("Нет связи с Mac.");
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeAttached();
  await core.wakeUp();
  await expect(folderDialog(page).getByText("~/Projects/recipes")).toBeVisible({ timeout: 15_000 });
});

test("Escape clears the search first, and closes then", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no Escape");
  await open(page, core);
  await findField(page).fill("site");
  await expect(option(page, "studio-site")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(findField(page)).toHaveValue("");
  await expect(option(page, "Documents")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(folderDialog(page)).toHaveCount(0);
});

test("on a phone the search takes the place of everything else, and gives it back", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a wide screen has room for both");
  await open(page, core);
  const before = (await boxOf(findField(page))).y;
  await findField(page).tap();
  await expect(pathField(page)).toHaveCount(0);
  await expect(takeButton(page)).toHaveCount(0);
  expect((await boxOf(findField(page))).y).toBeLessThan(before);
  await expect(findField(page)).toBeFocused();
  await findField(page).fill("rec");
  await expect(folderDialog(page).getByText("~/Projects/recipes")).toBeVisible();
  await folderDialog(page).getByRole("button", { name: "Отмена" }).tap();
  await expect(pathField(page)).toHaveValue("~");
  await expect(findField(page)).toHaveValue("");
  await openFolder(page, "Projects");
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
});

test("the home folder can be taken, with a calm word about what that means", async ({ page, core }) => {
  await open(page, core);
  const words = folderDialog(page).getByText("Агенты увидят всю домашнюю папку. Настройки Mac и ключи без тебя не тронут.");
  await expect(words).toBeVisible();
  await openFolder(page, "Projects");
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await expect(words).toHaveCount(0);
  await folderDialog(page).getByRole("button", { name: "Домашняя папка" }).click();
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: HOME });
});

test("shortcuts lead home, to the drives and to where the projects lie", async ({ page, core }) => {
  core.state.projects.push(
    { id: "a", name: "a", path: "/Volumes/HDD/work/a" },
    { id: "b", name: "b", path: "/Volumes/Gone/work/b" },
  );
  core.folders = { ...core.folders, "/Volumes/HDD/work": folderWith("/Volumes/HDD/work", ["a*", "c*"]) };
  await open(page, core);
  const places = folderDialog(page).getByRole("navigation", { name: "Места" }).getByRole("button");
  await expect(places).toHaveText(["Домашняя папка", "Диск HDD", "Projects", "work"]);
  await expect(places.first()).toHaveAttribute("aria-current", "true");
  await places.filter({ hasText: "work" }).click();
  await expect(pathField(page)).toHaveValue("/Volumes/HDD/work");
  await expect(places.filter({ hasText: "work" })).toHaveAttribute("aria-current", "true");
  await expect(folderDialog(page).getByText("Уже в списке")).toBeVisible();
  await places.filter({ hasText: "HDD" }).click();
  // A drive keeps the name it has in the list, and the way up from it leads home.
  await expect(takeButton(page)).toHaveText("Добавить «Диск HDD»");
});

test("a drive of the Mac is walked like a folder, keeps its name, and the way up from it leads home", async ({ page, core, isMobile }) => {
  core.state.settings = { folderView: "list" };
  await open(page, core);
  const into = (name: string, asked: string) =>
    folderDialog(page).getByRole("button", { name: isMobile ? asked : name, exact: true }).last().click();
  await into("Диск HDD", "Открыть Диск HDD");
  await expect(pathField(page)).toHaveValue("/Volumes/HDD");
  await expect(takeButton(page)).toHaveText("Добавить «Диск HDD»");
  await into("archive", "Открыть папку archive");
  await expect(takeButton(page)).toHaveText("Добавить «archive»");
  for (const [path, name] of [["/Volumes/HDD", "Диск HDD"], ["~", "me"]] as const) {
    await folderDialog(page).getByRole("button", { name: "Выше" }).click();
    await expect(pathField(page)).toHaveValue(path);
    await expect(takeButton(page)).toHaveText(`Добавить «${name}»`);
  }
});

test("a folder that is in the list already opens a new chat with it", async ({ page, core }) => {
  await page.goto(`${core.url}/projects`);
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "studio-site");
  await expect(takeButton(page)).toHaveText("Новый чат в «studio-site»");
  await takeButton(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Новый чат" })).toBeVisible();
  await expect(folderDialog(page)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Проект", exact: true })).toHaveText("studio-site");
  expect(core.sent("POST /api/projects")).toHaveLength(0);
  // The dialog is not a step in the history when it has led somewhere.
  await page.goBack();
  await expect(page).toHaveURL(`${core.url}/projects`);

  // From the form itself nothing of it gets lost.
  await page.goto(`${core.url}/new?project=gorynych`);
  const words = page.getByRole("textbox", { name: "С чего начать" });
  await words.fill("Не потеряйся");
  await page.getByRole("combobox", { name: "Проект", exact: true }).click();
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "video-editor");
  await takeButton(page).click();
  await expect(page.getByRole("combobox", { name: "Проект", exact: true })).toHaveText("video-editor");
  await expect(words).toHaveValue("Не потеряйся");
});

test("a folder that cannot be added says why, and the dialog stays", async ({ page, core }) => {
  await open(page, core);
  core.failures.push({ request: "POST /api/projects", how: "refuse", problem: "Эту папку проектом сделать нельзя" });
  await openFolder(page, "Movies");
  await takeButton(page).click();
  await expect(folderDialog(page).getByRole("alert")).toHaveText("Эту папку проектом сделать нельзя");
  // The words were about that one, and not about the next.
  await folderDialog(page).getByRole("button", { name: "Домашняя папка" }).click();
  await expect(folderDialog(page).getByRole("alert")).toHaveCount(0);
  await openFolder(page, "Movies");
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
});

test("a folder that macOS does not open says so in its place, and can be tried again", async ({ page, core, isMobile }) => {
  await open(page, core);
  await openFolder(page, "Documents");
  const words = folderDialog(page).getByRole("alert");
  await expect(words).toContainText("macOS не пускает Горыныча в эту папку. Разреши доступ в настройках");
  await expect(folderDialog(page).getByText("Downloads")).toBeVisible();
  // Allowed meanwhile.
  core.folders = { ...core.folders, [`${HOME}/Documents`]: folderWith(`${HOME}/Documents`, ["Договоры"]) };
  if (isMobile) await openFolder(page, "Documents");
  else await words.getByRole("button", { name: "Повторить" }).click();
  await expect(folderDialog(page).getByText("Договоры")).toBeVisible();
  await expect(words).toHaveCount(0);
});

test("in the tree the reason stands under the folder", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has room for one folder at a time");
  core.state.settings = { folderView: "tree" };
  await open(page, core);
  await item(page, "Documents").locator("[data-triangle]").click();
  const words = folderDialog(page).getByRole("alert");
  await expect(words).toContainText("macOS не пускает Горыныча в эту папку.");
  const [above, reason, below] = [await boxOf(item(page, "Documents").first()), await boxOf(words), await boxOf(item(page, "Downloads"))];
  expect(reason.y).toBeGreaterThanOrEqual(above.y + above.height);
  expect(below.y).toBeGreaterThanOrEqual(reason.y + reason.height);
  core.folders = { ...core.folders, [`${HOME}/Documents`]: folderWith(`${HOME}/Documents`, ["Договоры"]) };
  await folderDialog(page).getByRole("button", { name: "Повторить" }).click();
  await expect(item(page, "Договоры")).toBeVisible();
});

test("a slow folder shows that it is being read, and a quick one does not flicker", async ({ page, core, isMobile }) => {
  await open(page, core);
  const waits = folderDialog(page).getByRole("status", { name: "Загружаю" });
  // Everything that has ever stood in the dialog with this name.
  await folderDialog(page).evaluate((dialog) => {
    new MutationObserver(() => {
      if (dialog.querySelector('[role=status][aria-label="Загружаю"]')) (window as { flicker?: boolean }).flicker = true;
    }).observe(dialog, { childList: true, subtree: true });
  });
  await openFolder(page, "Projects");
  await expect(folderDialog(page).getByText("recipes")).toBeVisible();
  expect(await page.evaluate(() => (window as { flicker?: boolean }).flicker)).toBeUndefined();

  const letGo = core.hold(`path=${HOME}/Projects/archive`);
  await openFolder(page, "archive");
  await expect(waits).toBeVisible();
  // One may go on without waiting for it.
  if (isMobile) await folderDialog(page).getByRole("button", { name: "Выше" }).click();
  else await option(page, "Movies").click();
  await expect(waits).toHaveCount(0);
  letGo();
  await page.waitForTimeout(200);
  await expect(pathField(page)).toHaveValue(isMobile ? "~" : "~/Movies");
});

test("a folder that is taken before the Mac has opened it is that one, and not the one before it", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "in the columns one stands on a folder at once");
  await open(page, core);
  core.hold(`path=${HOME}/Projects`);
  await openFolder(page, "Projects");
  await expect(takeButton(page)).toHaveText("Добавить «Projects»");
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects").map(({ body }) => body)).toEqual([{ path: `${HOME}/Projects` }]);
});

test("without a connection the dialog says so, and goes on by itself when it is back", async ({ page, core }) => {
  await page.goto(`${core.url}/projects`);
  await expect(page.getByRole("button", { name: "Добавить проект" })).toBeVisible();
  await core.stop();
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await expect(folderDialog(page).getByText("Папка не открылась")).toBeVisible();
  await expect(folderDialog(page).getByText("Нет связи с Mac.")).toBeVisible();
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeAttached();
  await core.wakeUp();
  await expect(folderDialog(page).getByText("Documents")).toBeVisible({ timeout: 15_000 });
});

test("in the app a folder is taken in the window of macOS", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the app is on the Mac");
  await open(page, core);
  await expect(folderDialog(page).getByRole("button", { name: "Выбрать в окне macOS" })).toHaveCount(0);

  // As the service marks the page for a window of the app.
  core.app = { atLogin: false };
  await page.route(`${core.url}/**`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace("<html", "<html data-app") });
  });
  await open(page, core);
  const button = folderDialog(page).getByRole("button", { name: "Выбрать в окне macOS" });
  // Closed without a choice: nothing has happened.
  await button.click();
  await expect(button).toBeEnabled();
  await expect(folderDialog(page)).toBeVisible();

  const letGo = core.hold("POST /api/folders/choose");
  await button.click();
  await expect(folderDialog(page).getByRole("button", { name: "Жду выбора в окне macOS" })).toBeDisabled();
  await expect(takeButton(page)).toBeDisabled();
  core.chosenInMac = `${HOME}/Projects/recipes`;
  letGo();
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("POST /api/projects").at(-1)!.body).toEqual({ path: `${HOME}/Projects/recipes` });

  // One that is in the list already leads to a new chat, as everywhere.
  await page.getByRole("button", { name: "Добавить проект" }).click();
  core.chosenInMac = `${HOME}/Projects/gorynych`;
  await button.click();
  await expect(page.getByRole("combobox", { name: "Проект", exact: true })).toHaveText("gorynych");
});

test("on a tablet a tap goes in, in every view", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a mouse has two ways to press");
  await page.setViewportSize({ width: 834, height: 1112 });
  await open(page, core);
  await option(page, "Projects").tap();
  await expect(option(page, "recipes")).toBeVisible();
  await chooseView(page, "Дерево");
  // The same folder is chosen, and a tap shows what is inside.
  await expect(item(page, "Projects")).toHaveAttribute("aria-selected", "true");
  await item(page, "Projects").tap();
  await item(page, "gorynych").tap();
  await expect(item(page, "crates")).toBeVisible();
  await expect(takeButton(page)).toHaveText("Новый чат в «gorynych»");
  // The next tap at the same folder folds it again.
  await item(page, "gorynych").tap();
  await expect(item(page, "crates")).toHaveCount(0);
  await expect(takeButton(page)).toHaveText("Новый чат в «gorynych»");
  await chooseView(page, "Список");
  await expect(folderDialog(page).getByRole("button", { name: "Открыть папку crates" })).toBeVisible();
  expect(core.state.settings).toMatchObject({ folderView: "list" });
});
