import { type Page, type TestInfo, test as base } from "@playwright/test";
import { MockCore } from "../mock/core.ts";
import { spoken, word } from "../mock/language.ts";
import { bigDiff, busy, manyProjects, world } from "../mock/world.ts";
import { draftScenes } from "./draft-places.ts";
import { pretendPhone } from "./face-steps.ts";
import { macScenes } from "./mac-places.ts";
import { phoneScenes } from "./phone-scenes.ts";
import { expect, PORT, test } from "./setup.ts";
import { aboveScenes } from "./shots-above.ts";
import { fileScenes } from "./shots-files.ts";
import { folderScenes, voiceScenes } from "./shots-folders-voice.ts";
import { libraryScenes } from "./shots-library.ts";
import { paperScenes } from "./shots-papers.ts";
import { profileScenes } from "./shots-profile.ts";
import { sessionScenes } from "./shots-sessions.ts";
import { togetherScenes } from "./shots-together.ts";
import { treeScenes } from "./shots-tree.ts";
import { trustScenes } from "./trust-places.ts";
import { waitingScenes } from "./waiting-places.ts";

// Not a test but a camera: `pnpm shots` puts the main screens into web/shots to be looked at, and with SHOTS_LANGUAGE=en
// those in English into web/shots/en.

interface Scene {
  name: string;
  path: string;
  /** Brings the page into the state worth a picture. */
  act?(page: Page, core: MockCore): Promise<void>;
  only?: "phone" | "desktop";
  /** What the Mac has before the page is opened. */
  before?(core: MockCore): void;
  /** For a window that is not as large as the screen. */
  size?: { width: number; height: number };
}

const partOfClaude = word(
  `Начал с того, как Safari считает размер. Вижу две вещи:

1. \`LimitsTabs\` измеряет вкладку один раз, при открытии страницы.
2. Прокрутка на iPad меняет высоту окна, и число устаревает.

Проверяю второе на`,
  `Started with how Safari works out the size. I see two things:

1. \`LimitsTabs\` measures the tab once, when the page opens.
2. Scrolling on an iPad changes the height of the window, and the number is out of date.

Checking the second one on`,
);
const rule = "```css\n.tabs {\n  position: relative;\n}\n```";
const partOfCodex = word(
  `Согласен с Claude про измерение, но причина глубже: список вкладок не задаёт \`position\`, поэтому слой отсчитывает высоту от страницы.

${rule}

Этого хватает, чтобы`,
  `I agree with Claude about the measuring, but the reason lies deeper: the list of tabs sets no \`position\`, so the layer takes its height from the page.

${rule}

This is enough for`,
);

const scenes: Scene[] = [
  { name: "busy", path: "/chat/safari", before: busy },
  {
    name: "left-running",
    path: "/chat/safari",
    before: (core) => void core.leaveRunning("safari", "npm run dev", [5173]),
  },
  {
    name: "goes-on",
    path: "/chat/video",
    act: async (page, core) => {
      const claude = core.actor("video");
      claude.say(word("Нашёл её в `player.tsx`. Меняю.", "Found it in `player.tsx`. Changing it."));
      claude.finish("failed", word("Горыныч обновился. Продолжаю с того же места", "Gorynych was updated. Going on from the same place"));
      core.setMember(claude.id, { state: "starting" });
      await expect(page.getByText(word("Продолжаю с того же места", "Going on from the same place"))).toBeVisible();
    },
  },
  { name: "room-little", path: "/chat/safari", before: (core) => core.setRoom({ left: 1_400_000_000, waiting: 0 }) },
  {
    name: "room-none",
    path: "/chat/safari",
    before: (core) => {
      core.leaveRunning("safari", "npm run dev", [5173, 24678]);
      core.leaveRunning("safari", "http.server 8000", [8000]);
      core.setRoom({ left: 0, waiting: 3 });
    },
  },
  { name: "busy-chats", path: "/chats", before: busy },
  ...["plum", "sand", "night"].map(
    (palette): Scene => ({
      name: `busy-${palette}`,
      path: "/chat/order",
      before(core) {
        busy(core);
        core.state.settings = { ...core.state.settings, palette };
      },
    }),
  ),
  {
    name: "app",
    path: "/chat/safari",
    only: "desktop",
    before(core) {
      busy(core);
      core.app = { atLogin: false, notices: true };
    },
  },
  {
    name: "app-window",
    path: "/w/order",
    only: "desktop",
    size: { width: 560, height: 780 },
    before(core) {
      core.app = { atLogin: false };
    },
  },
  {
    name: "project-actions",
    path: "/chat/safari",
    only: "desktop",
    before: busy,
    act: async (page) => {
      await page.getByRole("button", { name: word("Действия с проектом gorynych", "Actions for the project gorynych") }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  { name: "settings-page", path: "/settings" },
  { name: "health", path: "/settings/state", act: (page) => page.getByText(word("Подробнее", "Details")).click() },
  {
    name: "health-wants",
    path: "/settings/state",
    before: (core) => {
      core.itself.wantsAHand([core.chat("safari"), core.chat("video")]);
      core.leaveRunning("safari", "npm run dev", [5173]);
      core.setRoom({ left: 1_400_000_000, waiting: 0 });
      core.itself.disk.left = 1_430_000_000;
    },
  },
  {
    name: "settings-keys",
    path: "/settings/keys",
    only: "desktop",
    before(core) {
      core.app = { atLogin: true, notices: false };
    },
  },
  {
    name: "search-actions",
    path: `/chat/video?open=search&for=${word("чат", "chat")}`,
    act: async (page) => {
      await expect(page.getByRole("group", { name: word("Действия", "Actions") })).toBeVisible();
    },
  },
  { name: "chats", path: "/chats" },
  { name: "chats-filtered", path: "/chats?state=free&account=antigravity%2Fown" },
  {
    name: "chats-actions",
    path: "/chats",
    act: async (page) => {
      await page.getByRole("main").getByRole("button", { name: word(/^Действия: Загрузка видео/, /^Actions: Video uploads/) }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  {
    name: "chats-removed",
    path: "/chats",
    act: async (page) => {
      await page.getByRole("main").getByRole("button", { name: word(/^Действия: Уведомление/, /^Actions: Notice/) }).click();
      await page.getByRole("menuitem", { name: word("Удалить", "Delete") }).click();
      await expect(page.getByRole("button", { name: word("Вернуть", "Undo"), exact: true })).toBeVisible();
    },
  },
  { name: "trash", path: "/chats?tab=trash" },
  { name: "chat-in-trash", path: "/chat/thrown" },
  { name: "search-recent", path: "/chats?open=search" },
  {
    name: "search",
    path: `/chat/order?open=search&for=${word("подложк", "highlight")}`,
    act: async (page) => {
      await expect(page.getByRole("option").filter({ hasText: "motion.div" })).toBeVisible();
    },
  },
  {
    name: "search-found",
    path: `/chat/order?open=search&for=${word("подложк", "highlight")}`,
    act: async (page) => {
      await page.getByRole("option").filter({ hasText: "motion.div" }).click();
      await expect(page.locator("[data-anchor]:focus")).toBeVisible();
    },
  },
  {
    name: "modes",
    path: "/chat/safari",
    act: async (page) => {
      await page.getByRole("button", { name: word(/^Режим/, /^Mode:/) }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  { name: "window", path: "/w/order", only: "desktop", size: { width: 560, height: 780 } },
  { name: "window-smallest", path: "/w/order", only: "desktop", size: { width: 380, height: 420 } },
  { name: "chat", path: "/chat/safari" },
  {
    name: "chat-top",
    path: "/chat/safari",
    act: async (page) => {
      await page.getByText(word("Посмотри на снимок", "Look at the screenshot")).scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const view = document.querySelector("[data-anchor]")?.closest(".scroller");
        if (view) view.scrollTop = 0;
      });
    },
  },
  {
    name: "chat-live",
    path: "/chat/safari",
    act: async (page, core) => {
      const box = page.getByRole("textbox", { name: word("Сообщение", "Message") });
      await box.fill(word("А почему это видно только на iPad?", "And why does it only show on an iPad?"));
      await page.getByRole("button", { name: word("Отправить", "Send"), exact: true }).click();
      await expect.poll(() => core.member(core.actor("safari", 1).id).state).toBe("working");
      const claude = core.actor("safari", 0);
      const codex = core.actor("safari", 1);
      claude.tool("Чтение", "src/limits-tabs.tsx");
      claude.tool("Правка", "src/limits-tabs.tsx", { detail: bigDiff });
      claude.tool("Команда", "pnpm test limits");
      claude.write(partOfClaude);
      codex.tool("Поиск", "position: relative");
      codex.write(partOfCodex);
      codex.startTool({ id: "now", name: "Команда", title: "pnpm exec playwright test tabs --project=webkit" });
      await expect(page.getByText(word("Этого хватает", "This is enough"))).toBeVisible();
    },
  },
  {
    name: "chat-three",
    path: "/chat/cases",
    act: async (page, core) => {
      await page.getByRole("textbox", { name: word("Сообщение", "Message") }).fill(word("Сравните тексты и выберите лучший для каждого кейса.", "Compare the texts and choose the best one for each case."));
      await page.getByRole("button", { name: word("Отправить", "Send"), exact: true }).click();
      const words = word(
        "Лучше читается первый вариант: сразу понятно, что изменилось для людей.\n\n- начинается с результата;\n- одна мысль в абзаце.",
        "The first version reads better: you see right away what changed for people.\n\n- it starts with the result;\n- one thought per paragraph.",
      );
      await expect.poll(() => core.member(core.actor("cases", 2).id).state).toBe("working");
      core.actor("cases", 0).write(words);
      core.actor("cases", 1).say(word("Согласен, но первый абзац я бы сократил. Правлю:", "I agree, but I would shorten the first paragraph. Here is the edit:"));
      core.actor("cases", 1).ask({
        tool: "Правка",
        title: "content/cases/first.md",
        detail: word(
          "content/cases/first.md\n\n- Мы сделали редизайн.\n+ После редизайна заявок стало вдвое больше.",
          "content/cases/first.md\n\n- We did a redesign.\n+ After the redesign twice as many people wrote to the studio.",
        ),
      });
      core.actor("cases", 2).startTool({ id: "1", name: "Чтение", title: "content/cases/second.md" });
      await expect(page.getByText(word("Чтение content/cases/second.md", "Read content/cases/second.md"))).toBeAttached();
    },
  },
  {
    name: "connection-lost",
    path: "/chat/safari",
    act: async (page, core) => {
      await core.stop();
      await expect(page.getByText(word("Нет связи с Mac, переподключаюсь", "No connection to the Mac, reconnecting"))).toBeVisible();
    },
  },
  { name: "ask", path: "/chat/order" },
  {
    name: "question",
    path: "/chat/order",
    act: async (page, core) => {
      const codex = core.actor("order", 1);
      codex.finish("stopped");
      core.actor("order", 0).ask({
        tool: "Вопрос",
        title: "Вопрос",
        questions: [
          {
            id: "0",
            question: word("Как показывать аккаунты без лимитов?", "How should accounts without limits be shown?"),
            many: false,
            options: [
              { label: word("В конце списка", "At the end of the list"), description: word("Видны всегда, вместо процента прочерк", "Always there, with a dash in place of the percent") },
              { label: word("Не показывать", "Not at all"), description: word("Панель короче, но аккаунт как будто пропал", "The panel is shorter, but it looks as if the account were gone") },
            ],
          },
        ],
      });
      await expect(page.getByRole("group", { name: word("Как показывать аккаунты", "How should accounts") })).toBeVisible();
    },
  },
  { name: "new-chat", path: "/new" },
  {
    name: "new-chat-projects",
    path: "/new",
    act: async (page, core) => {
      core.state.projects.push(...manyProjects());
      core.push({ type: "projects", projects: core.state.projects });
      await page.getByRole("combobox", { name: word("Проект", "Project") }).click();
      await expect(page.getByRole("option", { name: word(/^Музей/, /^Museum/) })).toBeAttached();
    },
  },
  { name: "new-chat-subscription", path: "/new?open=add-account" },
  { name: "accounts", path: "/accounts" },
  {
    name: "sign-in",
    path: `/accounts?open=sign-in&for=codex%2F${word("Вторая", "Second")}`,
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setLogin(core.logins[0]!.id, { step: "show_code", url: "https://auth.openai.com/device", userCode: "QK7D-M2WX" });
      await expect(page.getByText("QK7D-M2WX")).toBeVisible();
    },
  },
  {
    name: "sign-in-link",
    path: `/accounts?open=sign-in&for=codex%2F${word("Вторая", "Second")}`,
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      const url = "https://auth.openai.com/authorize";
      core.setLogin(core.logins[0]!.id, { step: "open_link", url, wantsCode: true });
      await expect(page.getByRole("link", { name: word("Открыть страницу", "Open the page") })).toBeVisible();
    },
  },
  {
    name: "sign-in-twin",
    path: `/accounts?open=sign-in&for=codex%2F${word("Вторая", "Second")}`,
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setAccount(word("codex/Вторая", "codex/Second"), { status: "ready", email: "me@example.com" });
      core.setLogin(core.logins[0]!.id, { step: "done" });
      await expect(page.getByRole("button", { name: word("Войти другим аккаунтом", "Sign in with another account") })).toBeVisible();
    },
  },
  { name: "projects", path: "/projects" },
  ...folderScenes,
  ...voiceScenes,
  ...togetherScenes,
  ...waitingScenes,
  ...draftScenes,
  ...treeScenes,
  ...trustScenes,
  ...aboveScenes,
  ...fileScenes,
  ...paperScenes,
  ...sessionScenes,
  ...libraryScenes,
  ...profileScenes,
  ...macScenes,
  { name: "devices", path: "/settings/devices" },
  { name: "device-link", path: "/settings/devices?open=device-link" },
  {
    name: "device-link-here",
    path: "/settings/devices",
    act: async (page) => {
      await page.getByRole("button", { name: word("Подключить устройство", "Connect a device") }).click();
      await page.getByRole("button", { name: word("Подключить браузер на этом Mac", "Connect a browser on this Mac") }).click();
      await expect(page.getByText(word("Открой эту ссылку в нужном браузере", "Open this link in the browser you want"))).toBeVisible();
    },
  },
  { name: "settings", path: "/chat/safari?open=settings" },
  ...phoneScenes.map(
    ({ name, onlyTouch, go }): Scene => ({
      name,
      path: "/",
      only: onlyTouch ? "phone" : undefined,
      act: async (page, core) => go({ page, context: page.context(), core, phone: await pretendPhone(page.context()) }),
    }),
  ),
];

const sizes = {
  "shots-wide": [{ device: "desktop", width: 1440, height: 900 }],
  "shots-touch": [
    { device: "iphone", width: 393, height: 852 },
    { device: "ipad", width: 834, height: 1194 },
  ],
} as const;

// The scenes above have chosen their words already.
test.use({ language: spoken() });

for (const scheme of ["dark", "light"] as const) {
  for (const project of Object.keys(sizes) as (keyof typeof sizes)[]) {
    for (const { device, width, height } of sizes[project]) {
      const only = (info: TestInfo) => test.skip(info.project.name !== project, "another camera takes this one");
      const shoot = (page: Page, name: string) =>
        page.screenshot({ path: `shots/${spoken() === "ru" ? "" : `${spoken()}/`}${device}-${name}-${scheme}.png` });

      for (const scene of scenes) {
        if (scene.only === "phone" && device !== "iphone") continue;
        if (scene.only === "desktop" && device !== "desktop") continue;
        test(`${device}: ${scene.name}, ${scheme}`, async ({ page, core }, info) => {
          only(info);
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
          await page.setViewportSize(scene.size ?? { width, height });
          scene.before?.(core);
          await page.goto(core.url + scene.path);
          await expect(page.getByRole("status", { name: word("Загружаю", "Loading") })).toHaveCount(0);
          await scene.act?.(page, core);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(250);
          await shoot(page, scene.name);
        });
      }

      base(`${device}: first steps, ${scheme}`, async ({ page }, info) => {
        only(info);
        const core = new MockCore({ ...world(), chats: [], events: [], projects: [] });
        await core.start(PORT + info.parallelIndex);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await page.setViewportSize({ width, height });
        await page.goto(`${core.url}/`);
        await expect(page.getByRole("heading", { name: word("Это устройство не подключено", "This device is not connected") })).toBeVisible();
        await shoot(page, "stranger");
        core.codes.add("a1b2c3d4e5f6");
        await page.goto(`${core.url}/connect#a1b2c3d4e5f6`);
        await expect(page.getByLabel(word("Название", "Name"))).toBeVisible();
        await shoot(page, "connect");
        await page.context().addCookies([core.cookie]);
        await page.goto(`${core.url}/new`);
        await expect(page.getByText(word("Чат живёт в папке проекта", "A chat lives in a project folder"))).toBeVisible();
        await shoot(page, "new-chat-empty");
        await core.stop();
      });
    }
  }
}
