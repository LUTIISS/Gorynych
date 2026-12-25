import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromAbove } from "../mock/from-above.ts";
import { fromLibrary } from "../mock/from-library.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
import { word } from "../mock/language.ts";
import { cutWords, hindrances, pastTheEdge, tooSmall } from "./checks.ts";
import { type Finger, slowly, touch } from "./paper-steps.ts";
import { expect, isWide, SLOWER, test } from "./setup.ts";
import { boxOf, chip, chips, filter, filterOption, openFilters } from "./steps.ts";

// The funnel beside every list that can be narrowed: skills, chats, the board, conversations from a terminal.

const main = (page: Page) => page.getByRole("main");
const funnel = (page: Page) => main(page).getByRole("button", { name: word("Фильтры", "Filters"), exact: true });
const field = (page: Page) => main(page).getByRole("searchbox");
const PARTS = "main header, main [role=search], main [aria-label=Выбрано], main [aria-label='Filtered by'], [role=menu], [role=dialog]";

/** A name as somebody may give it, too long for any chip. */
const LONG = "Weekly design presentations for the northern region";

/** Something to choose from on every page, with everything chosen that can be. */
const pages = (): { name: string; path: string; chosen: string }[] => [
  { name: "skills", path: "/skills", chosen: "?kind=apart&program=antigravity&of=gorynych" },
  { name: "chats", path: "/chats", chosen: "?state=needs&account=antigravity%2Fown&project=gorynych&q=limits" },
  { name: "the board", path: "/board", chosen: "?by=project&account=antigravity%2Fown&project=gorynych&q=limits" },
  { name: "conversations", path: "/sessions", chosen: "?program=antigravity&project=gorynych" },
];

function fill(core: MockCore) {
  fromAbove(core);
  fromLibrary(core);
  fromTerminal(core);
}

test("nothing chosen takes no room, and what is chosen is one small word that a press takes away", async ({ page, core, viewport }) => {
  fill(core);
  await page.goto(`${core.url}/skills`);
  const list = main(page).getByRole("list", { name: "Скиллы" });
  await expect(list).toBeVisible();
  await expect(chips(page)).toHaveCount(0);
  await expect(main(page).getByRole("combobox")).toHaveCount(0);
  // The list begins right under the field.
  const under = async () => (await boxOf(list)).y - ((await boxOf(field(page))).y + (await boxOf(field(page))).height);
  expect(await under()).toBeLessThanOrEqual(12);

  const [before, place] = [await boxOf(funnel(page)), await boxOf(field(page))];
  await openFilters(page);
  await expect(page.getByRole(isWide(viewport?.width) ? "menu" : "dialog")).toBeVisible();
  // Every group is told by its name, to the eye and to the ear.
  for (const name of ["Какие", "Программа", "Где лежат", "Порядок"]) await expect(page.getByRole("group", { name })).toContainText(name);
  await expect(filterOption(page, "По имени")).toHaveAttribute(isWide(viewport?.width) ? "aria-checked" : "aria-pressed", "true");
  await filterOption(page, "Разошлись").click();
  await expect(chips(page)).toHaveText(["Разошлись"]);
  await expect(list.getByRole("link")).toHaveText([/design-critique/]);
  // Neither the funnel nor the field has moved.
  expect(await boxOf(funnel(page))).toEqual(before);
  expect(await boxOf(field(page))).toEqual(place);
  await openFilters(page);
  await expect(filterOption(page, "Разошлись")).toHaveAttribute(isWide(viewport?.width) ? "aria-checked" : "aria-pressed", "true");
  await page.keyboard.press("Escape");
  await chip(page, "Разошлись").click();
  await expect(chips(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/skills`);
  expect(await under()).toBeLessThanOrEqual(12);
});

test("on a wide screen what is chosen stands beside the field, and nothing moves", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no room beside it");
  fill(core);
  for (const [path, one] of [["/chats", "Свободные"], ["/board", "Codex Основная"], ["/sessions", "Codex"]] as const) {
    await page.goto(core.url + path);
    await expect(funnel(page)).toBeVisible();
    const places = async () => [await boxOf(field(page)), await boxOf(funnel(page))];
    const before = await places();
    await filter(page, one);
    await expect(chip(page, one)).toBeVisible();
    expect(await places(), path).toEqual(before);
    const [own, line] = [await boxOf(chip(page, one)), before[0]!];
    expect(Math.abs(own.y + own.height / 2 - (line.y + line.height / 2)), `${path}: in one line with the field`).toBeLessThan(1);
  }
});

test("with the keyboard everything is chosen and taken away, and the focus is never lost", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  fill(core);
  await page.goto(`${core.url}/skills`);
  await funnel(page).focus();
  await page.keyboard.press("Enter");
  await expect(filterOption(page, "Разошлись")).toBeFocused();
  // The first letters of a word lead to it.
  await page.keyboard.type("cod");
  await expect(filterOption(page, "Codex")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(funnel(page)).toBeFocused();
  await filter(page, "Разошлись");
  await expect(chips(page)).toHaveText(["Разошлись", "Codex"]);
  await chip(page, "Разошлись").focus();
  await page.keyboard.press("Enter");
  await expect(chip(page, "Codex")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(chips(page)).toHaveCount(0);
  await expect(funnel(page)).toBeFocused();
});

test("on a phone the choices come from below, with the field where the page has none, and one touch is enough", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a wide screen has a menu");
  fill(core);
  await page.goto(`${core.url}/chats`);
  await expect(field(page)).toHaveCount(0);
  await openFilters(page);
  const sheet = page.getByRole("dialog", { name: "Фильтры" });
  await expect(sheet.getByRole("searchbox", { name: "Название чата" })).toBeVisible();
  // The keyboard of the phone does not come before somebody wants to type.
  await expect(sheet.getByRole("searchbox")).not.toBeFocused();
  expect(await tooSmall(page)).toEqual([]);
  await filterOption(page, "Нужен я").click();
  await expect(sheet).toHaveCount(0);
  await expect(chips(page)).toHaveText(["Нужен я"]);
  expect((await boxOf(chip(page, "Нужен я"))).height).toBeGreaterThanOrEqual(43.5);
  // Where the page has a field, there is no second one.
  await page.goto(`${core.url}/skills`);
  await openFilters(page);
  await expect(page.getByRole("dialog", { name: "Фильтры" }).getByRole("searchbox")).toHaveCount(0);
});

test("a sheet from below goes away with a finger that moves down, and what is scrolled in it goes back first", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a wide screen has a menu");
  fill(core);
  await page.goto(`${core.url}/chats`);
  const sheet = page.getByRole("dialog", { name: "Фильтры" });
  const inside = sheet.locator(".scroller");
  const down = (length: number) => Array.from({ length: 8 }, (_, step): Finger[] => [[180, 20 + (step * length) / 7]]);
  await openFilters(page);
  // It is still coming up.
  await sheet.evaluate((one) => Promise.all(one.getAnimations().map(({ finished }) => finished)));
  const { y } = await boxOf(sheet);
  await touch(inside, ...down(50));
  await expect.poll(async () => Math.abs((await boxOf(sheet)).y - y)).toBeLessThanOrEqual(1);
  await slowly(inside, ...down(200));
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/chats`);

  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  const settings = page.getByRole("dialog", { name: "Участники и настройки" });
  const rest = settings.locator(".scroller");
  await rest.evaluate((box) => (box.scrollTop = 80));
  await slowly(rest, ...down(200));
  await page.waitForTimeout(300);
  await expect(settings).toBeVisible();
  // In a field a finger chooses letters.
  await rest.evaluate((box) => (box.scrollTop = 0));
  await slowly(settings.getByLabel("Название чата"), ...down(200));
  await page.waitForTimeout(300);
  await expect(settings).toBeVisible();
  await slowly(settings.getByRole("heading", { name: "Участники и настройки" }), ...down(200));
  await expect(settings).toHaveCount(0);
});

test("a choice of one is no choice, and the name of a project is never cut, however long it is", async ({ page, core }) => {
  fill(core);
  core.state.projects.find(({ id }) => id === "gorynych")!.name = LONG;
  await page.goto(`${core.url}/chats`);
  await filter(page, LONG);
  await expect(chip(page, LONG)).toBeVisible();
  expect(await cutWords(page, PARTS)).toEqual([]);
  // With one subscription and one project everything would stay in the list.
  core.state.accounts.splice(1);
  core.state.projects.splice(1);
  await page.goto(`${core.url}/chats`);
  await openFilters(page);
  await expect(page.getByRole("group", { name: "Состояние" })).toBeVisible();
  await expect(page.getByRole("group")).toHaveCount(1);
});

test("in both themes the choices are readable for everyone", async ({ page, core }) => {
  fill(core);
  // Every ground with every letter in every theme is counted in src/themes/themes.test.ts.
  for (const settings of [{ theme: "light" }, { theme: "dark" }]) {
    core.state.settings = settings;
    await page.goto(`${core.url}/skills?kind=apart&program=claude`);
    await expect(chips(page)).toHaveCount(2);
    expect.soft(await hindrances(page, "main"), settings.theme).toEqual([]);
    await openFilters(page);
    expect.soft(await hindrances(page, "[role=menu], [role=dialog]"), `${settings.theme}, open`).toEqual([]);
  }
});

/** What is wrong when the page has come to rest. After a new width it takes a few frames until everything has its place. */
async function wrong(page: Page): Promise<string[]> {
  let found: string[] = [];
  for (let round = 0; round < 20; round += 1) {
    const { past, sideways } = await pastTheEdge(page);
    // A name that has no room at all is not cut off, it is gone.
    const name = await page.evaluate(() => document.querySelector("main h1")?.clientWidth ?? 0);
    found = [...(await cutWords(page, PARTS)), ...past, ...sideways, ...(name <= 1 ? ["the page has lost its name"] : [])];
    if (found.length === 0) break;
    await page.waitForTimeout(50);
  }
  return found;
}

for (const language of ["ru", "en"] as const) {
  test.describe(language === "ru" ? "in Russian" : "in English", () => {
    test.use({ language });

    test("no word that a list is narrowed by is cut off, at any width and in any size of letters", async ({ page, core }) => {
      test.setTimeout(120_000 * SLOWER);
      fill(core);
      core.state.projects.find(({ id }) => id === "gorynych")!.name = LONG;
      const failures: string[] = [];
      for (const text of ["small", "large"]) {
        // Whose tasks the board shows is kept on the Mac, and here it is not what it begins with.
        core.state.settings = { text, boardTasks: false };
        for (const { name, path, chosen } of pages()) {
          for (const [state, address] of [["nothing chosen", path], ["all chosen", path + chosen]] as const) {
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.goto(core.url + address);
            await expect(funnel(page)).toBeVisible();
            for (const width of [360, 390, 430, 600, 767, 768, 834, 1024, 1180, 1280, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              await expect(funnel(page)).toBeVisible();
              for (const words of await wrong(page)) failures.push(`${name}, ${state}, ${text}, ${width} px: ${words}`);
              if (![360, 834, 1280].includes(width)) continue;
              await openFilters(page);
              await expect(page.locator("[role=menu], [role=dialog]")).toBeVisible();
              for (const words of await wrong(page)) failures.push(`${name}, ${state}, ${text}, ${width} px, open: ${words}`);
              await page.keyboard.press("Escape");
              await expect(page.locator("[role=menu], [role=dialog]")).toHaveCount(0);
            }
          }
        }
      }
      expect(failures).toEqual([]);
    });
  });
}
