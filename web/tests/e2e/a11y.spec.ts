import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { busy, world } from "../mock/world.ts";
import { abovePlaces } from "./above-places.ts";
import { hindrances } from "./checks.ts";
import { filePlaces } from "./file-places.ts";
import { findField, folderDialog, openFolder, pathField } from "./folder-steps.ts";
import { expect, SLOWER, test } from "./setup.ts";
import { libraryPlaces } from "./library-places.ts";
import { sessionPlaces } from "./session-places.ts";
import { togetherPlaces } from "./together-places.ts";
import { lanes, messageBox, send } from "./steps.ts";
import { finishButton, microphone, pretend, speak } from "./voice-steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

const places: Place[] = [
  { name: "the first page", path: "/" },
  { name: "all chats", path: "/chats?state=needs" },
  { name: "the archive", path: "/chats?tab=archive" },
  { name: "the trash", path: "/chats?tab=trash" },
  { name: "no chat found", path: "/chats?q=ракета" },
  { name: "a chat in the trash", path: "/chat/thrown" },
  { name: "a chat in a window of its own", path: "/w/order" },
  {
    name: "actions of a chat",
    path: "/chats",
    part: "[role=menu]",
    act: (page) => page.getByRole("main").getByRole("button", { name: /^Действия: Загрузка видео/ }).click(),
  },
  {
    name: "the search",
    path: "/chats?open=search&for=аккаунт",
    act: (page) => expect(page.getByRole("option").filter({ hasText: "Пусть первым" })).toBeVisible(),
  },
  {
    name: "modes",
    path: "/chat/cases",
    part: "[role=menu]",
    act: async (page, core) => {
      core.setMember(core.actor("cases", 0).id, { mode: "plan" });
      await page.getByRole("button", { name: "Режимы разные" }).click();
    },
  },
  { name: "a chat", path: "/chat/safari" },
  {
    name: "a chat at work",
    path: "/chat/safari",
    act: async (page, core) => {
      core.failures.push({ request: "/messages", how: "refuse", problem: "Выбери, кому отвечать" });
      await send(page, "Не дойдёт");
      await expect(page.getByText("Не доставлено.")).toBeVisible();
      await send(page, "Дойдёт");
      const claude = core.actor("safari", 0);
      claude.tool("Команда", "pnpm test", { failed: true, detail: "error" });
      claude.tool("Правка", "src/a.ts", { detail: "@@ -1 +1 @@\n-a\n+b" });
      claude.write("Пишу `код` и [ссылку](https://example.com).\n\n- [x] сделано\n- [ ] нет");
      core.actor("safari", 1).finish("failed", "Лимит закончился.");
      const group = lanes(page, "Claude").last().getByRole("button", { name: /^Выполнил 2 действия/ });
      await group.click();
      await page.getByRole("button", { name: "Правка src/a.ts" }).last().click();
      await expect(lanes(page, "Codex").last()).toContainText("Лимит закончился.");
    },
  },
  { name: "a permission", path: "/chat/order" },
  {
    name: "questions",
    path: "/chat/video",
    act: async (page, core) => {
      const options = [{ label: "Да", description: "Сразу" }, { label: "Нет" }];
      core.actor("video").ask({
        tool: "Вопрос",
        title: "Вопрос",
        questions: [
          { id: "0", question: "Чинить?", many: false, options },
          { id: "1", question: "Где?", many: true, options },
        ],
      });
      await page.getByRole("group", { name: "Где?" }).getByRole("button", { name: "Нет" }).click();
    },
  },
  { name: "a new chat", path: "/new" },
  {
    name: "the choice of a project",
    path: "/new",
    act: (page) => page.getByRole("combobox", { name: "Проект" }).click(),
  },
  { name: "adding a subscription from a new chat", path: "/new?open=add-account" },
  { name: "subscriptions", path: "/accounts" },
  { name: "adding an account", path: "/accounts?open=add-account&for=codex" },
  {
    name: "a sign-in",
    path: "/accounts?open=sign-in&for=codex%2FВторая",
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setLogin(core.logins[0]!.id, { step: "open_link", url: "https://claude.example/x", wantsCode: true });
      await expect(page.getByLabel("Код со страницы")).toBeVisible();
    },
  },
  {
    name: "a question before removing",
    path: "/accounts",
    act: (page) => page.getByRole("button", { name: "Удалить Работа" }).click(),
  },
  { name: "projects", path: "/projects" },
  { name: "the settings", path: "/settings" },
  {
    name: "keys that are taken",
    path: "/settings#keys",
    act: async (page) => {
      const own = page.getByRole("button", { name: /^Чат в архив/ });
      if (!(await own.isVisible())) return;
      await own.click();
      await page.keyboard.press("j");
      await expect(page.getByText("Нужна ещё клавиша")).toBeVisible();
    },
  },
  { name: "folders", path: "/projects?open=folders" },
  {
    name: "folders one beside the other, or one of them open",
    path: "/projects?open=folders",
    act: async (page) => {
      await openFolder(page, "Projects");
      await openFolder(page, "gorynych");
      await expect(folderDialog(page).getByText("packaging")).toBeVisible();
    },
  },
  {
    name: "a folder that does not open",
    path: "/projects?open=folders",
    act: async (page) => {
      await openFolder(page, "Documents");
      await expect(folderDialog(page).getByText("macOS не пускает Горыныча")).toBeVisible();
    },
  },
  {
    name: "folders in a tree, or in a list on a phone",
    path: "/projects?open=folders",
    act: async (page, core) => {
      core.state.settings = { folderView: "tree" };
      await page.reload();
      await pathField(page).fill("~/Projects/gorynych/web");
      await pathField(page).press("Enter");
      await expect(folderDialog(page).getByText("tests")).toBeVisible();
      const closed = folderDialog(page).getByRole("treeitem", { name: "Documents" });
      if ((await closed.count()) === 0) return;
      await closed.locator("[data-triangle]").click();
      await expect(folderDialog(page).getByText("macOS не пускает Горыныча")).toBeVisible();
    },
  },
  {
    name: "folders in a list",
    path: "/projects?open=folders",
    act: async (page, core) => {
      core.state.settings = { folderView: "list" };
      await page.reload();
      await pathField(page).fill("~/nowhere");
      await pathField(page).press("Enter");
      await expect(folderDialog(page).getByText("Такой папки нет")).toBeVisible();
      core.state.settings = {};
    },
  },
  {
    name: "found folders",
    path: "/projects?open=folders",
    act: async (page) => {
      await findField(page).fill("s");
      await expect(folderDialog(page).getByText("~/Projects/studio-site", { exact: true })).toBeVisible();
    },
  },
  {
    name: "speaking",
    path: "/chat/safari",
    act: async (page) => {
      await pretend(page);
      await page.reload();
      await speak(page);
    },
  },
  {
    name: "words that could not be written down",
    path: "/chat/safari",
    act: async (page, core) => {
      await speak(page);
      core.failures.push({ request: "POST /api/voice", how: "drop" });
      await finishButton(page).click();
      await expect(page.getByRole("button", { name: "Ещё раз" })).toBeVisible();
    },
  },
  {
    name: "the offer to fetch the model for the voice",
    path: "/chat/safari",
    act: async (page, core) => {
      core.setVoice({ ready: false, fetched: 42 });
      await microphone(page).click();
      await expect(page.getByRole("dialog", { name: "Голосовой ввод" })).toBeVisible();
      core.state.voice = { ...core.state.voice, ready: true, fetched: undefined };
    },
  },
  { name: "devices", path: "/devices" },
  { name: "a link for a device", path: "/devices?open=device-link" },
  { name: "settings of a chat", path: "/chat/safari?open=settings" },
  { name: "a chat that is not there", path: "/chat/nowhere" },
  ...togetherPlaces,
  ...filePlaces,
  ...sessionPlaces,
  ...libraryPlaces,
  { name: "a chat beside many others", path: "/chat/safari", before: busy },
  { name: "all chats of many projects", path: "/chats" },
  {
    name: "what can be done with a chat, in the search",
    path: "/chat/video?open=search&for=чат",
    act: (page) => expect(page.getByRole("group", { name: "Действия" })).toBeVisible(),
  },
  {
    name: "actions of a project",
    path: "/chats",
    part: "[role=menu]",
    act: (page) => page.getByRole("main").getByRole("button", { name: "Действия с проектом gorynych" }).click(),
  },
  {
    name: "a window of the app, with everything folded",
    path: "/chat/safari",
    before(core) {
      core.app = { atLogin: false, notices: false };
      core.state.settings = { limitsFolded: true, folded: core.state.projects.map(({ id }) => id) };
    },
  },
  { name: "the settings in the app", path: "/settings", before: (core) => core.setUpdate({ version: "0.3.0" }) },
  { name: "the first page, with everything as it was", path: "/", before: (core) => void begin(core) },
  ...abovePlaces,
  ...["plum", "sand", "night"].flatMap((palette): Place[] => [
    { name: `a chat, ${palette}`, path: "/chat/order", before: (core) => (core.state.settings = { palette }) },
    { name: `a new chat, ${palette}`, path: "/new" },
    { name: `subscriptions, ${palette}`, path: "/accounts" },
  ]),
];

/** The same Mac on its first day. */
function begin(core: MockCore) {
  const { chats, projects } = world();
  Object.assign(core.state, { chats, projects, settings: {}, repeats: [] });
  core.app = undefined;
}

for (const colorScheme of ["dark", "light"] as const) {
  test(`every screen is readable and reachable for everyone, ${colorScheme}`, async ({ page, context, core }) => {
    // Every screen there is, one after another, and the machines of GitHub are several times slower than any Mac.
    test.setTimeout(240_000 * SLOWER);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (name: string, part?: string) =>
      expect.soft(await hindrances(page, part), name).toEqual([]);

    for (const place of places) {
      await test.step(place.name, async () => {
        place.before?.(core);
        await page.goto(core.url + place.path);
        await expect(page.getByRole("status", { name: "Загружаю" })).toHaveCount(0);
        await place.act?.(page, core);
        await check(place.name, place.part);
      });
    }
    await test.step("without connection", async () => {
      await context.clearCookies();
      await page.goto(core.url);
      await expect(page.getByLabel("Или вставь ссылку сюда")).toBeVisible();
      await check("a stranger");
      await page.goto(`${core.url}/connect#a1b2c3d4e5f6`);
      await expect(page.getByLabel("Название")).toBeVisible();
      await check("connecting");
    });
  });
}

test("a dialog keeps the focus inside and gives it back", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/projects`);
  const opener = page.getByRole("button", { name: "Добавить проект" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Выбери папку" });
  await expect(dialog.getByText("Documents")).toBeVisible();
  await expect(dialog).toBeFocused();
  if (!isMobile) {
    for (let step = 0; step < 12; step += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((one) => one.contains(document.activeElement))).toBe(true);
    }
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(new URL(page.url()).search).toBe("");
});

test("the system's step back closes a dialog and stays on the page", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await page.getByRole("button", { name: "Добавить аккаунт Codex" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
});

test("a chat can be led with the keyboard alone, and the focus is always seen", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no Tab");
  await page.goto(`${core.url}/chat/order`);
  await expect(messageBox(page)).toBeFocused();
  // In the message Shift+Tab changes the mode. Escape gives it its usual meaning back.
  await page.keyboard.press("Escape");
  const allow = page.getByRole("button", { name: "Разрешить" });
  await expect(async () => {
    await page.keyboard.press("Shift+Tab");
    await expect(allow).toBeFocused({ timeout: 50 });
  }).toPass();
  const outline = await allow.evaluate((one) => getComputedStyle(one).outlineStyle + getComputedStyle(one).outlineWidth);
  expect(outline).toBe("solid2px");
  await page.keyboard.press("Enter");
  await expect(lanes(page, "Codex")).toContainText("Разрешено");
});

test("what is worth interrupting for is said aloud, and only that", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  const voice = page.locator("p[aria-live=polite].sr-only");
  claude.say("Нашёл причину.");
  await expect(lanes(page, "Claude")).toContainText("Нашёл причину.");
  await expect(voice).toHaveText("");
  claude.ask({ tool: "Команда", title: "pnpm add sharp", detail: "pnpm add sharp" });
  await expect(voice).toHaveText("Claude просит разрешения. pnpm add sharp");
  claude.finish();
  await expect(voice).toHaveText("Claude: ответ готов");
});
