import { fromLibrary } from "../mock/from-library.ts";
import { word } from "../mock/language.ts";
import { busy } from "../mock/world.ts";
import { abovePlaces } from "./above-places.ts";
import { beforePlaces } from "./before-places.ts";
import { boundsPlaces } from "./bounds-places.ts";
import { chroniclePlaces } from "./chronicle-places.ts";
import { contextPlaces } from "./context-places.ts";
import { pastTheEdge, tooSmall } from "./checks.ts";
import { draftPlaces } from "./draft-places.ts";
import { entrancePlaces } from "./entrance-places.ts";
import { filePlaces } from "./file-places.ts";
import { findField, folderDialog, pathField } from "./folder-steps.ts";
import { libraryPlaces } from "./library-places.ts";
import { macPlaces } from "./mac-places.ts";
import { messagePlaces } from "./message-places.ts";
import { profilePlaces } from "./profile-places.ts";
import { expect, isWide, SLOWER, test } from "./setup.ts";
import { sessionPlaces } from "./session-places.ts";
import { settingsPlaces } from "./settings-places.ts";
import { togetherPlaces } from "./together-places.ts";
import { trustPlaces } from "./trust-places.ts";
import { waitingPlaces } from "./waiting-places.ts";
import { boxOf, lanes, leftBelow, messageBox, openFilters, send, thread } from "./steps.ts";
import { pretend, speak, speakIntoNothing } from "./voice-steps.ts";
import { ofAll, PIECES, type Place, walkThrough } from "./walk.ts";

/** What an agent may write to break a narrow page. */
const awkward = () =>
  [
    word(
      "| Файл | Было | Стало | Почему | Кто |\n| --- | --- | --- | --- | --- |\n| src/components/very/long/path/to/limits-tabs.tsx | отдельный слой на всю страницу | фон самой вкладки | Safari меряет раньше времени | Claude |",
      "| File | Before | Now | Why | Who |\n| --- | --- | --- | --- | --- |\n| src/components/very/long/path/to/limits-tabs.tsx | a layer of its own over the whole page | the background of the tab itself | Safari measures too early | Claude |",
    ),
    "```sh\npnpm exec playwright test tabs --project=webkit --reporter=list --workers=2 --repeat-each=10 --grep 'the highlight of a tab'\n```",
    "https://example.com/a/very/long/address/without/any/place/to/break/the/line/0123456789012345678901234567890123456789",
    word(
      "`одно_очень_длинное_имя_переменной_которое_не_помещается_ни_на_одном_телефоне_в_мире`",
      "`one_very_long_name_of_a_variable_that_does_not_fit_on_any_phone_in_the_whole_wide_world`",
    ),
  ].join("\n\n");

const places = (): Place[] => [
  { name: "the first page", path: "/" },
  { name: "all chats", path: "/chats?state=needs" },
  { name: "the trash", path: "/chats?tab=trash" },
  { name: "the search", path: `/chats?open=search&for=${word("подложка", "highlight")}` },
  { name: "a chat in the trash", path: "/chat/thrown" },
  { name: "a chat in a window of its own", path: "/w/cases" },
  { name: "a chat", path: "/chat/safari" },
  {
    name: "a chat with awkward text at work",
    path: "/chat/cases",
    act: async (page, core) => {
      await send(page, word("Слово", "Word").repeat(40));
      for (const place of [0, 1, 2]) core.actor("cases", place).write(awkward());
      core.actor("cases", 0).startTool({ id: "1", name: "Команда", title: "pnpm test ".repeat(30) });
      await expect(lanes(page, "Antigravity").last()).toContainText("limits-tabs.tsx");
    },
  },
  { name: "an ask", path: "/chat/order" },
  { name: "a new chat", path: "/new" },
  { name: "adding a subscription", path: "/new?open=add-account" },
  { name: "subscriptions", path: "/accounts" },
  { name: "projects", path: "/projects" },
  { name: "devices", path: "/settings/devices" },
  { name: "the settings", path: "/settings" },
  { name: "the wardrobe", path: "/settings/wardrobe" },
  {
    name: "how Gorynych itself is, with much to do",
    path: "/settings/state",
    before: (core) => {
      core.itself.wantsAHand([core.chat("safari"), core.chat("video")]);
      core.leaveRunning("safari", "npm run dev", [5173, 24678]);
      core.setRoom({ left: 1_400_000_000, waiting: 0 });
    },
    act: async (page) => {
      await page.getByText(word("Подробнее", "Details")).click();
      await expect(page.getByRole("table")).toBeVisible();
    },
  },
  { name: "settings of a chat", path: "/chat/safari?open=settings" },
  { name: "folders", path: "/projects?open=folders" },
  {
    name: "folders far down",
    path: "/projects?open=folders",
    act: async (page) => {
      await pathField(page).fill("~/Projects/gorynych/web/src/components");
      await pathField(page).press("Enter");
      await expect(folderDialog(page).getByText("ui", { exact: true })).toBeVisible();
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
    path: "/chat/cases",
    act: async (page) => {
      await pretend(page);
      await page.reload();
      await speak(page);
    },
  },
  { name: "a mute microphone", path: "/chat/cases", act: speakIntoNothing },
  { name: "a link for a device", path: "/settings/devices?open=device-link" },
  {
    name: "a sign-in",
    path: `/accounts?open=sign-in&for=codex%2F${word("Вторая", "Second")}`,
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setLogin(core.logins[0]!.id, { step: "show_code", url: "https://auth.example/device", userCode: "QK7D-M2WX" });
      await expect(page.getByText("QK7D-M2WX")).toBeVisible();
    },
  },
  ...togetherPlaces(),
  ...waitingPlaces(),
  ...abovePlaces(),
  ...contextPlaces(),
  ...boundsPlaces(),
  ...trustPlaces(),
  ...messagePlaces(),
  ...beforePlaces(),
  ...filePlaces(),
  ...sessionPlaces(),
  ...profilePlaces(),
  ...macPlaces(),
  ...entrancePlaces(),
  ...libraryPlaces(),
  ...draftPlaces(),
  ...chroniclePlaces(),
  ...settingsPlaces(),
  {
    name: "many chats of many projects, in large letters",
    path: "/chats",
    before(core) {
      busy(core);
      core.state.settings = { ...core.state.settings, text: "large" };
    },
  },
  { name: "a chat, in large letters", path: "/chat/order" },
  { name: "a new chat, in large letters", path: "/new" },
  { name: "subscriptions, in large letters", path: "/accounts" },
  { name: "the settings, in large letters", path: "/settings" },
  // Once more, and this time in large letters. What the Mac has is there already.
  ...[...togetherPlaces(), ...waitingPlaces(), ...abovePlaces(), ...contextPlaces(), ...sessionPlaces(), ...profilePlaces(), ...macPlaces(), ...entrancePlaces(), ...libraryPlaces(), ...draftPlaces()].map(({ name, path, act }): Place => ({ name: `${name}, in large letters`, path, act })),
  {
    name: "a checked answer of last week, in large letters",
    path: "/chat/crew",
    before(core) {
      const earlier = (at: string) => new Date(Date.parse(at) - 7 * 86_400_000).toISOString();
      core.events.forEach((event, place) => event.chatId === "crew" && (core.events[place] = { ...event, at: earlier(event.at) }));
    },
  },
  {
    name: "servers that were left, on a disk that is full",
    path: "/chat/safari",
    before: (core) => {
      core.leaveRunning("safari", "http.server 8000", [8000, 24678]);
      core.leaveRunning("safari", word("одно-очень-длинное-имя-программы-в-проекте", "one-very-long-name-of-a-program-in-a-project"));
      core.setRoom({ left: 0, waiting: 3 });
    },
  },
  {
    // From here on in a window of the app.
    name: "the wardrobe, where the companion may go onto the desktop",
    path: "/settings/wardrobe#desktop",
    before(core) {
      core.app = { atLogin: false, notices: true, keys: false };
      core.state.settings = { companion: "firebird" };
    },
  },
  {
    name: "the wardrobe, with the companion on the desktop",
    path: "/settings/wardrobe",
    before: (core) => void (core.state.settings = { companion: "firebird", companionOut: true, companionAway: true }),
  },
];

/** For one piece of the walk. The machines of GitHub are several times slower than any Mac. */
const LONG = 90_000 * SLOWER;

for (const piece of PIECES) {
  for (const width of [320, 390, 834, 1280]) {
    test(`nothing goes past the edge of the screen at ${width} px ${ofAll(piece)}`, async ({ page, core }) => {
      test.setTimeout(LONG);
      await page.setViewportSize({ width, height: 800 });
      await walkThrough(page, core, places(), piece, async ({ name }) => {
        expect(await pastTheEdge(page), name).toEqual({ past: [], sideways: [] });
      });
    });
  }

  // A phone, and an iPad in either direction.
  for (const size of [{ width: 393, height: 659 }, { width: 1180, height: 820 }, { width: 834, height: 1194 }]) {
    test(`everything that can be pressed with a finger is at least 44 px, on a screen of ${size.width} px ${ofAll(piece)}`, async ({ page, core, isMobile }) => {
      test.skip(!isMobile, "a mouse needs less");
      test.setTimeout(LONG);
      await page.setViewportSize(size);
      await walkThrough(page, core, places(), piece, async ({ name }) => {
        expect(await tooSmall(page), name).toEqual([]);
      });
    });
  }
}

test.describe("in English", () => {
  test.use({ language: "en" });

  // Its words are longer in some places and shorter in others.
  for (const piece of PIECES) {
    for (const width of [320, 390, 834, 1280]) {
      test(`everything has its place at ${width} px as well, and a finger finds it ${ofAll(piece)}`, async ({ page, core, isMobile }) => {
        test.setTimeout(LONG);
        await page.setViewportSize({ width, height: 800 });
        await walkThrough(page, core, places(), piece, async ({ name }) => {
          expect.soft(await pastTheEdge(page), name).toEqual({ past: [], sideways: [] });
          if (isMobile) expect.soft(await tooSmall(page), `${name}, for a finger`).toEqual([]);
        });
      });
    }
  }
});

test("the composer stays above the keyboard, and the end of the chat stays in sight", async ({ page, core, isMobile, viewport }) => {
  test.skip(!isMobile, "there is no keyboard on the screen of a Mac");
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  // What iOS does to the visible part of the page when the keyboard comes.
  const { width, height } = viewport!;
  await page.setViewportSize({ width, height: height - 260 });
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "open");
  const box = await boxOf(messageBox(page));
  expect(box.y + box.height).toBeLessThanOrEqual(height - 260);
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  expect((await boxOf(thread(page))).height).toBeGreaterThan(150);

  await page.setViewportSize({ width, height });
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "closed");
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
});

test("while an ask is answered in words, all the room above the keyboard is for it", async ({ page, core, isMobile, viewport }) => {
  test.skip(!isMobile, "there is no keyboard on the screen of a Mac");
  await page.goto(`${core.url}/chat/video`);
  const change = Array.from({ length: 40 }, (_, line) => `- const a${line} = 1;\n+ const a${line} = 2;`).join("\n");
  core.actor("video").ask({ tool: "Правка", title: "src/a.ts", detail: `src/a.ts\n\n${change}` });
  await page.getByRole("button", { name: "Добавить пояснение" }).click();
  await expect(page.getByLabel("Пояснение")).toBeFocused();
  await expect(messageBox(page)).toBeVisible();
  const { width, height } = viewport!;
  await page.setViewportSize({ width, height: height - 336 });
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "open");
  await expect(messageBox(page)).toBeHidden();
  for (const one of [page.getByLabel("Пояснение"), page.getByRole("button", { name: "Отказать" })]) {
    await expect(one).toBeInViewport({ ratio: 1 });
  }
  // The keyboard goes with the field. Until then nothing runs from under the finger.
  await page.getByLabel("Пояснение").fill("Не сейчас");
  await page.getByRole("button", { name: "Отказать" }).click();
  await expect(messageBox(page)).toBeVisible();
  await expect(lanes(page, "Claude")).toContainText("Отказано");

  const options = [{ label: "Графит" }, { label: "Песок" }];
  core.actor("video").ask({ tool: "Вопрос", title: "Вопрос", questions: [{ id: "0", question: "Какой цвет?", many: false, options }] });
  await page.getByRole("textbox", { name: "Свой ответ" }).fill("Как в старой панели");
  await expect(messageBox(page)).toBeHidden();
  await page.getByRole("button", { name: "Ответить" }).click();
  await expect(lanes(page, "Claude").getByRole("definition")).toHaveText("Как в старой панели");
  await expect(messageBox(page)).toBeVisible();
});

test("fields never make iOS zoom into the page", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "only a touch screen zooms");
  fromLibrary(core);
  for (const path of [
    "/chat/order",
    "/new",
    "/chats?q=лимит",
    "/chats?open=search",
    "/chat/safari?open=settings",
    "/accounts?open=add-account&for=claude",
    "/projects?open=folders",
    "/skills?q=тек",
    "/skills?open=new-skill",
  ]) {
    await page.goto(core.url + path);
    // There the field stands with everything else that narrows the list.
    if (path.startsWith("/chats?q=")) await openFilters(page);
    const fields = page.locator("input:not([type=checkbox], [type=radio], [type=file]), textarea");
    await expect(fields.first()).toBeAttached();
    const sizes = await fields.evaluateAll((all) => all.map((one) => Number.parseFloat(getComputedStyle(one).fontSize)));
    for (const size of sizes) expect(size, path).toBeGreaterThanOrEqual(16);
  }
});

test("Russian is written in Geist, from the Mac itself", async ({ page, core }) => {
  const foreign: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(core.url)) foreign.push(request.url());
  });
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts].filter(({ status }) => status === "loaded");
    const canvas = document.createElement("canvas").getContext("2d")!;
    const width = (font: string) => {
      canvas.font = `400 100px ${font}`;
      return canvas.measureText("Щётка, фъюжн, ёжик").width;
    };
    return {
      cyrillic: loaded.some(({ family, unicodeRange }) => /Geist Variable/.test(family) && /U\+400-45F/i.test(unicodeRange)),
      // With a font that lacks these letters both widths would be those of the fallback.
      own: Math.abs(width('"Geist Variable", monospace') - width("monospace")) > 1,
      steady: Math.abs(width('"Geist Variable", monospace') - width('"Geist Variable", serif')) < 0.01,
    };
  });
  expect(fonts).toEqual({ cyrillic: true, own: true, steady: true });
  expect(foreign).toEqual([]);
});

test("the page can be put on the home screen: every icon it names is there", async ({ page, core, request }) => {
  await page.goto(`${core.url}/`);
  const links = await page.locator("link[rel~=icon], link[rel=apple-touch-icon], link[rel=manifest]").evaluateAll((all) =>
    all.map((one) => (one as HTMLLinkElement).href),
  );
  expect(links).toHaveLength(3);
  const manifest = await (await request.get(`${core.url}/manifest.webmanifest`)).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/", lang: "ru" });
  const icons: string[] = manifest.icons.map(({ src }: { src: string }) => core.url + src);
  for (const url of [...links, ...icons]) {
    const answer = await request.get(url);
    expect(answer.status(), url).toBe(200);
    expect((await answer.body()).length, url).toBeGreaterThan(100);
  }
  // Before the page has begun to work, its bars are painted by what the page itself says: one colour for each theme.
  const raw = await (await request.get(`${core.url}/`)).text();
  expect(new Set(raw.match(/#[0-9a-f]{6}/g)).size).toBe(2);
});

test("the ground under Safari's own bars is the ground of the page in both themes and in every palette", async ({ page, core }) => {
  for (const [colorScheme, palette] of [["light", undefined], ["dark", undefined], ["light", "night"], ["dark", "sand"]] as const) {
    await page.emulateMedia({ colorScheme });
    core.state.settings = palette ? { palette } : {};
    await page.goto(`${core.url}/accounts`);
    const [ground, named] = await page.evaluate(() => {
      const meta = [...document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")].find((one) => matchMedia(one.media).matches);
      const probe = document.createElement("i");
      probe.style.color = meta!.content;
      document.body.append(probe);
      return [getComputedStyle(document.body).backgroundColor, getComputedStyle(probe).color];
    });
    expect(named).toBe(ground);
  }
});

test("on a tablet the sidebar folds into a strip and slides over the chat", async ({ page, core }) => {
  await page.setViewportSize({ width: 834, height: 1112 });
  await page.goto(`${core.url}/chat/safari`);
  const claude = lanes(page, "Claude").first();
  const codex = lanes(page, "Codex").first();
  await expect(claude).toBeAttached();
  expect((await boxOf(codex)).x).toBeGreaterThan((await boxOf(claude)).x + 200);

  await page.getByRole("button", { name: "Развернуть панель" }).click();
  const drawer = page.getByRole("dialog", { name: "Разделы" });
  // A question about a chat lies over the panel and leads back to it.
  await drawer.getByRole("button", { name: "Действия: Загрузка видео обрывается на 90%" }).click();
  await page.getByRole("menuitem", { name: "Переименовать" }).click();
  await page.getByRole("dialog", { name: "Переименовать чат" }).getByLabel("Название чата").fill("Загрузка видео");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Переименовать чат" })).toHaveCount(0);
  await drawer.getByRole("link", { name: /Загрузка видео/ }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /Загрузка видео/ })).toBeVisible();
});

test("on a wide screen the sidebar folds and unfolds", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no sidebar");
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Свернуть панель" }).click();
  await expect(page.getByRole("region", { name: "Лимиты подписок" })).toHaveCount(0);
  // The strip leads to whoever waits, as the keys do.
  await page.getByRole("button", { name: "Нужен я: 1 чат ждёт ответа" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Порядок лимитов/ })).toBeVisible();
  await page.getByRole("button", { name: "Развернуть панель" }).click();
  await expect(page.getByRole("region", { name: "Лимиты подписок" })).toBeVisible();
});

test("the phone keeps four places and a new chat under the thumb", async ({ page, core, isMobile, viewport }) => {
  test.skip(!isMobile, "a wide screen has the sidebar");
  await page.goto(`${core.url}/`);
  const bar = page.getByRole("navigation", { name: "Разделы" });
  await expect(bar.getByRole("link")).toHaveText([/Чаты/, "Доска", "Подписки", "Настройки", ""]);
  expect((await boxOf(bar)).y).toBeGreaterThan(viewport!.height * 0.85);
  await bar.getByRole("link", { name: "Настройки" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Телефон и доступ/ }).click();
  await expect(bar.getByRole("link", { name: "Настройки" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Назад" }).click();
  await bar.getByRole("link", { name: /^Чаты/ }).click();
  await page.getByRole("link", { name: /Подложка вкладки/ }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("link", { name: "Назад" }).click();
  await bar.getByRole("link", { name: "Новый чат" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Новый чат" })).toBeVisible();
});
