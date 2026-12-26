import type { BrowserContext, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { busy, world } from "../mock/world.ts";
import { abovePlaces } from "./above-places.ts";
import { beforePlaces } from "./before-places.ts";
import { boundsPlaces } from "./bounds-places.ts";
import { chroniclePlaces } from "./chronicle-places.ts";
import { contextPlaces } from "./context-places.ts";
import { hindrances, inRussian } from "./checks.ts";
import { draftPlaces } from "./draft-places.ts";
import { entrancePlaces } from "./entrance-places.ts";
import { filePlaces } from "./file-places.ts";
import { findField, folderDialog, openFolder, pathField } from "./folder-steps.ts";
import { expect, SLOWER, test } from "./setup.ts";
import { libraryPlaces } from "./library-places.ts";
import { macPlaces } from "./mac-places.ts";
import { messagePlaces } from "./message-places.ts";
import { profilePlaces } from "./profile-places.ts";
import { sessionPlaces } from "./session-places.ts";
import { settingsPlaces } from "./settings-places.ts";
import { togetherPlaces } from "./together-places.ts";
import { trustPlaces } from "./trust-places.ts";
import { waitingPlaces } from "./waiting-places.ts";
import { ofAll, type Piece, PIECES, type Place, walkThrough } from "./walk.ts";
import { lanes, messageBox, send } from "./steps.ts";
import { chooser, finishButton, microphone, pretend, speak, speakIntoNothing } from "./voice-steps.ts";

const places = (): Place[] => [
  { name: "the first page", path: "/" },
  { name: "all chats", path: "/chats?state=needs" },
  { name: "the archive", path: "/chats?tab=archive" },
  { name: "the trash", path: "/chats?tab=trash" },
  { name: "no chat found", path: `/chats?q=${word("ракета", "rocket")}` },
  { name: "a chat in the trash", path: "/chat/thrown" },
  { name: "a chat in a window of its own", path: "/w/order" },
  {
    name: "actions of a chat",
    path: "/chats",
    part: "[role=menu]",
    act: (page) => page.getByRole("main").getByRole("button", { name: word(/^Действия: Загрузка видео/, /^Actions: Video uploads/) }).click(),
  },
  {
    name: "the search",
    path: `/chats?open=search&for=${word("аккаунт", "account")}`,
    act: (page) => expect(page.getByRole("option").filter({ hasText: word("Пусть первым", "Always put the fullest") })).toBeVisible(),
  },
  {
    name: "modes",
    path: "/chat/cases",
    part: "[role=menu]",
    act: async (page, core) => {
      core.setMember(core.actor("cases", 0).id, { mode: "plan" });
      await page.getByRole("button", { name: word("Режимы разные", "Different modes") }).click();
    },
  },
  { name: "a chat", path: "/chat/safari" },
  {
    name: "a chat at work",
    path: "/chat/safari",
    act: async (page, core) => {
      core.failures.push({ request: "/messages", how: "refuse", problem: word("Выбери, кому отвечать", "Choose who should answer") });
      await send(page, word("Не дойдёт", "It will not arrive"));
      await expect(page.getByText(word("Не доставлено.", "Not delivered."))).toBeVisible();
      await send(page, word("Дойдёт", "It will arrive"));
      const claude = core.actor("safari", 0);
      // What is done before that would belong to the answer before.
      await expect.poll(() => core.member(claude.id).state).toBe("working");
      claude.tool("Команда", "pnpm test", { failed: true, detail: "error" });
      claude.tool("Правка", "src/a.ts", { detail: "@@ -1 +1 @@\n-a\n+b" });
      claude.write(
        word(
          "Пишу `код` и [ссылку](https://example.com).\n\n- [x] сделано\n- [ ] нет",
          "Writing `code` and a [link](https://example.com).\n\n- [x] done\n- [ ] not done",
        ),
      );
      core.actor("safari", 1).finish("failed", word("Лимит закончился.", "The limit is used up."));
      const group = lanes(page, "Claude").last().getByRole("button", { name: word(/^Выполнил 2 действия/, /^2 actions done/) });
      await group.click();
      await page.getByRole("button", { name: word("Правка src/a.ts", "Edit src/a.ts") }).last().click();
      await expect(lanes(page, "Codex").last()).toContainText(word("Лимит закончился.", "The limit is used up."));
    },
  },
  { name: "a permission", path: "/chat/order" },
  {
    name: "questions",
    path: "/chat/video",
    act: async (page, core) => {
      const options = [{ label: word("Да", "Yes"), description: word("Сразу", "At once") }, { label: word("Нет", "No") }];
      core.actor("video").ask({
        tool: "Вопрос",
        title: "Вопрос",
        questions: [
          { id: "0", question: word("Чинить?", "Fix it?"), many: false, options },
          { id: "1", question: word("Где?", "Where?"), many: true, options },
        ],
      });
      await page.getByRole("group", { name: word("Где?", "Where?") }).getByRole("button", { name: word("Нет", "No") }).click();
    },
  },
  { name: "a new chat", path: "/new" },
  {
    name: "the choice of a project",
    path: "/new",
    act: (page) => page.getByRole("combobox", { name: word("Проект", "Project") }).click(),
  },
  { name: "adding a subscription from a new chat", path: "/new?open=add-account" },
  { name: "subscriptions", path: "/accounts" },
  { name: "adding an account", path: "/accounts?open=add-account&for=codex" },
  {
    name: "a sign-in",
    path: `/accounts?open=sign-in&for=codex%2F${word("Вторая", "Second")}`,
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setLogin(core.logins[0]!.id, { step: "open_link", url: "https://claude.example/x", wantsCode: true });
      await expect(page.getByLabel(word("Код со страницы", "Code from the page"))).toBeVisible();
    },
  },
  {
    name: "a question before removing",
    path: "/accounts",
    act: (page) => page.getByRole("button", { name: word("Удалить Работа", "Delete Work") }).click(),
  },
  { name: "projects", path: "/projects" },
  { name: "the settings", path: "/settings" },
  { name: "the wardrobe", path: "/settings/wardrobe", before: (core) => (core.state.settings = { companion: "bear", icon: "egg" }) },
  { name: "the wardrobe with everything that comes with a deed", path: "/settings/wardrobe", before: (core) => (core.state.settings = { chronicle: "all", palette: "smithy" }) },
  ...chroniclePlaces(),
  {
    name: "keys that are taken",
    path: "/settings/keys",
    act: async (page) => {
      const own = page.getByRole("button", { name: word(/^Чат в архив/, /^Archive the chat/) });
      if (!(await own.isVisible())) return;
      await own.click();
      await page.keyboard.press("j");
      await expect(page.getByText(word("Нужна ещё клавиша", "Add Command, Option or Control"))).toBeVisible();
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
      await expect(folderDialog(page).getByText(word("macOS не пускает Горыныча", "macOS does not let Gorynych"))).toBeVisible();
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
      await expect(folderDialog(page).getByText(word("macOS не пускает Горыныча", "macOS does not let Gorynych"))).toBeVisible();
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
      await expect(folderDialog(page).getByText(word("Такой папки нет", "There is no such folder"))).toBeVisible();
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
      core.failures.push({ request: "POST /api/voice", how: "refuse", problem: word("Не получилось распознать речь.", "The speech could not be turned into text."), times: 2 });
      await finishButton(page).click();
      await expect(page.getByRole("button", { name: word("Ещё раз", "Try again"), exact: true })).toBeVisible();
    },
  },
  {
    name: "the microphones to choose from",
    path: "/chat/safari",
    part: "[role=menu]",
    act: async (page) => {
      await speak(page);
      await chooser(page).click();
    },
  },
  { name: "a mute microphone", path: "/chat/safari", act: speakIntoNothing },
  {
    name: "the offer to fetch the model for the voice",
    path: "/chat/safari",
    act: async (page, core) => {
      core.setVoice({ ready: false, fetched: 42 });
      await microphone(page).click();
      await expect(page.getByRole("dialog", { name: word("Голосовой ввод", "Dictation") })).toBeVisible();
      core.state.voice = { ...core.state.voice, ready: true, fetched: undefined };
    },
  },
  { name: "devices", path: "/settings/devices" },
  { name: "a link for a device", path: "/settings/devices?open=device-link" },
  { name: "settings of a chat", path: "/chat/safari?open=settings" },
  { name: "a chat that is not there", path: "/chat/nowhere" },
  ...togetherPlaces(),
  ...waitingPlaces(),
  ...filePlaces(),
  ...sessionPlaces(),
  ...profilePlaces(),
  ...macPlaces(),
  ...entrancePlaces(),
  ...libraryPlaces(),
  ...draftPlaces(),
  ...settingsPlaces(),
  { name: "a chat beside many others", path: "/chat/safari", before: busy },
  { name: "all chats of many projects", path: "/chats" },
  {
    name: "what can be done with a chat, in the search",
    path: `/chat/video?open=search&for=${word("чат", "chat")}`,
    act: (page) => expect(page.getByRole("group", { name: word("Действия", "Actions") })).toBeVisible(),
  },
  {
    name: "actions of a project",
    path: "/chats",
    part: "[role=menu]",
    act: (page) => page.getByRole("main").getByRole("button", { name: word("Действия с проектом gorynych", "Actions for the project gorynych") }).click(),
  },
  {
    name: "a window of the app, with everything folded",
    path: "/chat/safari",
    before(core) {
      core.app = { atLogin: false, notices: false };
      core.state.settings = { limitsFolded: true, folded: core.state.projects.map(({ id }) => id) };
    },
  },
  {
    name: "how Gorynych itself is, with much to do",
    path: "/settings/state",
    before: (core) => core.itself.wantsAHand([core.chat("safari"), core.chat("video")]),
    act: async (page) => {
      await page.getByText(word("Подробнее", "Details")).click();
      await expect(page.getByRole("table")).toBeVisible();
    },
  },
  { name: "the settings in the app", path: "/settings", before: (core) => core.setUpdate({ version: "0.3.0" }) },
  {
    name: "the wardrobe, with the companion on the desktop",
    path: "/settings/wardrobe#desktop",
    before(core) {
      core.app = { atLogin: false, notices: false, keys: false };
      core.state.settings = { companion: "cat", companionOut: true, companionAway: true };
    },
  },
  {
    name: "the wardrobe, where the companion may go onto the desktop",
    path: "/settings/wardrobe",
    before: (core) => void (core.state.settings = { companion: "cat" }),
  },
  { name: "the slate on the desktop", path: "/slate", act: (page) => page.getByRole("textbox").fill(word("Почини", "Repair it")) },
  { name: "what comes next, on the desktop", path: "/slate?chat=safari" },
  { name: "the first meeting", path: "/", before: (core) => void Object.assign(core.state, { chats: [], projects: [], settings: {} }) },
  { name: "the first page, with everything as it was", path: "/", before: (core) => void begin(core) },
  ...abovePlaces(),
  ...contextPlaces(),
  ...boundsPlaces(),
  ...trustPlaces(),
  ...messagePlaces(),
  ...beforePlaces(),
  {
    // From here on in every chat, so also in all the palettes.
    name: "a server that was left, on a disk that is full",
    path: "/chat/order",
    before(core) {
      core.leaveRunning("order", "npm run dev", [5173]);
      core.setRoom({ left: 0, waiting: 3 });
    },
  },
  ...["plum", "sand", "night"].flatMap((palette): Place[] => [
    { name: `a chat, ${palette}`, path: "/chat/order", before: (core) => (core.state.settings = { palette }) },
    { name: `a new chat, ${palette}`, path: "/new" },
    { name: `subscriptions, ${palette}`, path: "/accounts" },
  ]),
  // What can be read in every light is counted in src/themes/themes.test.ts. Here it is only seen that they stand.
  ...["aurora", "stove"].map((palette): Place => ({
    name: `a chat, ${palette}`,
    path: "/chat/order",
    before: (core) => (core.state.settings = { palette, companion: "cat" }),
  })),
];

/** The same Mac on its first day. */
function begin(core: MockCore) {
  const { chats, projects } = world();
  Object.assign(core.state, { chats, projects, settings: {}, repeats: [] });
  core.app = undefined;
}

/** Every screen of this piece, one after another, and at the end those without a connection. */
async function walk({ page, context, core }: { page: Page; context: BrowserContext; core: MockCore }, piece: Piece, check: (name: string, part?: string) => Promise<void>) {
  // The machines of GitHub are several times slower than any Mac.
  test.setTimeout(120_000 * SLOWER);
  await walkThrough(page, core, places(), piece, ({ name, part }) => check(name, part));
  if (piece !== PIECES.at(-1)) return;
  await test.step("without connection", async () => {
    await context.clearCookies();
    await page.goto(core.url);
    await expect(page.getByLabel(word("Или вставь ссылку сюда", "Or paste the link here"))).toBeVisible();
    await check("a stranger");
    await page.goto(`${core.url}/connect#a1b2c3d4e5f6`);
    await expect(page.getByLabel(word("Название", "Name"))).toBeVisible();
    await check("connecting");
  });
}

for (const piece of PIECES) {
  for (const colorScheme of ["dark", "light"] as const) {
    test(`every screen is readable and reachable for everyone, ${colorScheme} ${ofAll(piece)}`, async ({ page, context, core }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await walk({ page, context, core }, piece, async (name, part) => {
        expect.soft(await hindrances(page, part), name).toEqual([]);
      });
    });
  }
}

test.describe("in English", () => {
  test.use({ language: "en" });

  for (const piece of PIECES) {
    test(`every screen is as readable and reachable, and nothing Russian is left on it ${ofAll(piece)}`, async ({ page, context, core }) => {
      await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
      await walk({ page, context, core }, piece, async (name, part) => {
        expect.soft(await inRussian(page), name).toEqual([]);
        expect.soft(await hindrances(page, part), name).toEqual([]);
      });
    });
  }
});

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
