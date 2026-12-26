import type { Page } from "@playwright/test";
import { fromAbove, someNotes } from "../mock/from-above.ts";
import { earlier } from "../mock/world.ts";
import { knownButton, someContext } from "./context-places.ts";
import { folderDialog, openFolder } from "./folder-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { commandKey, messageBox } from "./steps.ts";

const MINUTE = 60_000;
const CALLS = "/Users/me/Projects/archive";

/** On the page of a project, and in the settings. */
const section = (page: Page) => page.getByRole("region", { name: /^(Контекст|Папки с контекстом)$/ });
const shared = (page: Page) => section(page).getByRole("list", { name: "Для всех проектов" }).getByRole("listitem");
const own = (page: Page) => section(page).getByRole("list", { name: "Папки с контекстом" }).getByRole("listitem");

/** Takes the folder `archive` in the window for choosing. */
async function take(page: Page) {
  await openFolder(page, "Projects");
  await openFolder(page, "archive");
  await folderDialog(page).getByRole("button", { name: "Подключить «archive»" }).click();
  await expect(folderDialog(page)).toHaveCount(0);
}

test("a folder is connected in the settings for all projects, and one of them can say no to it", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/context`);
  await expect(section(page)).toContainText("менять их агенты могут только с твоего разрешения");
  await section(page).getByRole("button", { name: "Подключить папку", exact: true }).click();
  // It is for all of them already.
  await expect(folderDialog(page).getByRole("checkbox")).toHaveCount(0);
  await take(page);
  await expect(shared(page)).toHaveCount(1);
  expect(core.sent("PUT /api/sources")[0]!.body).toEqual({ paths: [CALLS] });

  await section(page).getByRole("link", { name: "Контекст проекта gorynych" }).click();
  await expect(page).toHaveURL(`${core.url}/project/gorynych#context`);
  const wanted = own(page).first().getByRole("switch", { name: "Агенты этого проекта знают папку archive" });
  await expect(wanted).toBeChecked();
  await wanted.click();
  await expect(wanted).not.toBeChecked();
  expect(core.sent("PUT /api/projects/gorynych/sources")[0]!.body).toEqual({ unwanted: [CALLS] });
  await wanted.click();
  await expect(wanted).toBeChecked();
  expect(core.state.projects.find(({ id }) => id === "gorynych")!.unwanted).toBeUndefined();
});

test("whoever connects a folder to one project can give it to all of them at once", async ({ page, core }) => {
  await page.goto(`${core.url}/project/gorynych`);
  await section(page).getByRole("button", { name: "Подключить папку" }).click();
  await folderDialog(page).getByRole("checkbox", { name: "Для всех проектов" }).check();
  await take(page);
  expect(core.state.sources).toEqual([CALLS]);
  expect(core.sent("PUT /api/projects/gorynych/sources")).toHaveLength(0);
});

test("a folder says how new it is and who has read there, or what is wrong with it", async ({ page, core }) => {
  const paths = ["/Users/me/Созвоны", "/Volumes/Archive/Планы", "/Users/me/Documents/Клиент", "/Users/me/Всё"];
  core.state.projects.find(({ id }) => id === "gorynych")!.sources = paths;
  const [calls, gone, refused, all] = paths as [string, string, string, string];
  Object.assign(core.above.folders, {
    [calls]: { notes: 21, changed: earlier(5 * MINUTE), read: { at: earlier(12 * MINUTE), chatId: "safari", provider: "codex" } },
    [gone]: { access: "gone", notes: 0, changed: undefined },
    [refused]: { access: "refused", notes: 0, changed: undefined },
    [all]: { notes: 14_200, most: 6000 },
  });
  await page.goto(`${core.url}/project/gorynych`);
  await expect(own(page).nth(0)).toContainText("21 заметка, последняя 5 мин назад");
  await expect(own(page).nth(1)).toContainText("Папки сейчас нет");
  await expect(own(page).nth(2)).toContainText("macOS не пускает в эту папку");
  await expect(own(page).nth(3)).toContainText("6000 самых новых");
  await expect(own(page).nth(3)).toContainText("ещё не заглядывали");
  await own(page).nth(0).getByRole("link", { name: "Codex читал 12 мин назад" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("a new project is asked about calls and plans, and then its chats say what the agents know", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=studio-site`);
  await expect(page.getByText("Есть созвоны, планы или заметки?")).toBeVisible();
  await page.getByRole("button", { name: "Подключить папку", exact: true }).click();
  await take(page);
  await expect(page.getByText("Контекст: archive")).toBeVisible();
  await expect(page.getByText("Есть созвоны, планы или заметки?")).toHaveCount(0);
});

test("the address of the context leads right there, although other things come above it later", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych#context`);
  await expect(page.getByRole("region", { name: "Задачи", exact: true }).getByRole("listitem").first()).toBeAttached();
  await expect(section(page).getByRole("heading", { name: "Контекст" })).toBeInViewport();
  // From then on the page belongs to the person again.
  await page.locator(".scroller").last().dispatchEvent("wheel");
  await page.locator(".scroller").last().evaluate((view) => view.scrollTo(0, 0));
  await page.setViewportSize({ width: page.viewportSize()!.width - 20, height: page.viewportSize()!.height });
  await expect(page.getByRole("region", { name: "Сводка", exact: true }).getByRole("heading", { name: "Сводка" })).toBeInViewport();
});

test("the list of projects says how many folders each has, and its menu connects one more", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/projects`);
  const row = page.getByRole("list", { name: "Проекты" }).getByRole("listitem").filter({ hasText: "gorynych" }).first();
  await expect(row).toContainText("1 папка с контекстом");
  await row.getByRole("button", { name: "Действия с проектом gorynych" }).click();
  await page.getByRole("menuitem", { name: "Подключить папку с контекстом" }).click();
  await take(page);
  await expect(row).toContainText("2 папки с контекстом");
});

test("under the title of a chat stands how many folders its agents know, and a press shows which", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeVisible();
  await expect(knownButton(page), "nothing is said about nothing").toHaveCount(0);
  someContext(core);
  core.push({ type: "sources", sources: core.state.sources });
  core.push({ type: "projects", projects: core.state.projects });
  await expect(knownButton(page)).toHaveAccessibleName("5 папок с контекстом");
  await knownButton(page).click();
  const items = page.getByRole("menuitem");
  await expect(items).toHaveCount(6);
  await expect(items.nth(0)).toContainText(/Notes.*Codex читал 12 мин назад/);
  await expect(items.nth(1)).toContainText(/Plans.*Папки сейчас нет/);
  await expect(items.last()).toHaveText("Подключить папку с контекстом");
  await items.nth(0).click();
  await expect(page).toHaveURL(`${core.url}/project/gorynych#context`);

  // In a window of its own it only tells: nothing leads from there to other places.
  await page.goto(`${core.url}/w/safari`);
  await knownButton(page).click();
  await expect(page.getByRole("menu")).toContainText("Codex читал 12 мин назад");
  await expect(items).toHaveCount(1);
});

test("in the settings of a chat a folder is connected to its project", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari?open=settings`);
  const settings = page.getByRole("dialog", { name: "Участники и настройки" });
  await expect(settings).toContainText("Агенты будут заглядывать в неё сами");
  await settings.getByRole("button", { name: "Подключить папку" }).click();
  await take(page);
  expect(core.sent("PUT /api/projects/gorynych/sources")[0]!.body).toEqual({ paths: [CALLS] });
  await expect(knownButton(page)).toHaveAccessibleName("1 папка с контекстом");
});

test("the search finds the way by the words that somebody has in mind", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has its own way in");
  await page.goto(`${core.url}/chat/safari`);
  await page.keyboard.press(`${await commandKey(page)}+k`);
  const field = page.getByRole("dialog", { name: "Поиск" }).getByRole("combobox");
  const option = page.getByRole("option", { name: "Папки с контекстом", exact: true });
  for (const words of ["контекст", "созвон", "план", "замет", "папк"]) {
    await field.fill(words);
    await expect(option, words).toBeVisible();
  }
  await option.click();
  await expect(page).toHaveURL(`${core.url}/settings/context`);
  await expect(page.getByRole("heading", { level: 1, name: "Папки с контекстом" })).toBeInViewport();
});

/** A browser gives a folder as a thing that can only be asked about its name and its contents. */
const letGo = (page: Page, name: string, inside: string[]) =>
  page.evaluate(
    ([name, inside]) => {
      const readEntries = (tell: (all: { name: string }[]) => void) => tell(inside.map((one) => ({ name: one })));
      const entry = { name, isDirectory: true, createReader: () => ({ readEntries }) };
      const dataTransfer = { types: ["Files"], files: [], items: [{ kind: "file", webkitGetAsEntry: () => entry }] };
      const event = new Event("drop", { bubbles: true, cancelable: true });
      document.body.dispatchEvent(Object.assign(event, { dataTransfer }));
    },
    [name, inside] as const,
  );

test("a folder that is let go over a chat is offered to its project", async ({ page, core }) => {
  core.dropped = [CALLS];
  core.above.notes.gorynych = someNotes();
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeVisible();
  const offer = page.getByRole("alert").filter({ hasText: "Зато агенты проекта «gorynych» могут читать в ней сами" });
  // On a slow machine the field is there a moment before the page listens. Nobody lets go of a folder that quickly.
  await expect(async () => {
    await letGo(page, "archive", ["2026-12-24.md"]);
    await expect(offer).toContainText("archive", { timeout: 2000 });
  }).toPass();
  await offer.getByRole("button", { name: "Не надо" }).click();
  await expect(offer).toHaveCount(0);

  await letGo(page, "archive", ["2026-12-24.md"]);
  await offer.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText("Агенты теперь знают ~/Projects/archive")).toBeVisible();
  await expect(offer).toHaveCount(0);
  expect(core.sent("POST /api/folders/which")[0]!.body).toEqual({ name: "archive", inside: ["2026-12-24.md"] });
  expect(core.sent("PUT /api/projects/gorynych/sources")[0]!.body).toEqual({ paths: [CALLS] });

  // When the Mac does not know which one is meant, the person shows it, and its name is looked for already.
  core.dropped = [];
  await letGo(page, "drafts", []);
  await page.getByRole("alert").filter({ hasText: "drafts" }).getByRole("button", { name: "Подключить" }).click();
  await expect(folderDialog(page).getByLabel("Найти папку")).toHaveValue("drafts");
});
