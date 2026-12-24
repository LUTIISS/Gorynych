import { type Page, type TestInfo, test as base } from "@playwright/test";
import { MockCore } from "../mock/core.ts";
import { bigDiff, busy, manyProjects, world } from "../mock/world.ts";
import { pretendPhone } from "./face-steps.ts";
import { phoneScenes } from "./phone-scenes.ts";
import { expect, PORT, test } from "./setup.ts";
import { aboveScenes } from "./shots-above.ts";
import { fileScenes } from "./shots-files.ts";
import { folderScenes, voiceScenes } from "./shots-folders-voice.ts";
import { libraryScenes } from "./shots-library.ts";
import { sessionScenes } from "./shots-sessions.ts";
import { togetherScenes } from "./shots-together.ts";

// Not a test but a camera: `pnpm shots` puts the main screens into web/shots to be looked at.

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

const partOfClaude = `Начал с того, как Safari считает размер. Вижу две вещи:

1. \`LimitsTabs\` измеряет вкладку один раз, при открытии страницы.
2. Прокрутка на iPad меняет высоту окна, и число устаревает.

Проверяю второе на`;
const partOfCodex = `Согласен с Claude про измерение, но причина глубже: список вкладок не задаёт \`position\`, поэтому слой отсчитывает высоту от страницы.

\`\`\`css
.tabs {
  position: relative;
}
\`\`\`

Этого хватает, чтобы`;

const scenes: Scene[] = [
  { name: "busy", path: "/chat/safari", before: busy },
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
      await page.getByRole("button", { name: "Действия с проектом gorynych" }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  { name: "settings-page", path: "/settings" },
  {
    name: "settings-keys",
    path: "/settings#keys",
    only: "desktop",
    before(core) {
      core.app = { atLogin: true, notices: false };
    },
  },
  {
    name: "search-actions",
    path: "/chat/video?open=search&for=чат",
    act: async (page) => {
      await expect(page.getByRole("group", { name: "Действия" })).toBeVisible();
    },
  },
  { name: "chats", path: "/chats" },
  { name: "chats-filtered", path: "/chats?state=free&account=antigravity%2Fown" },
  {
    name: "chats-actions",
    path: "/chats",
    act: async (page) => {
      await page.getByRole("main").getByRole("button", { name: /^Действия: Загрузка видео/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  {
    name: "chats-removed",
    path: "/chats",
    act: async (page) => {
      await page.getByRole("main").getByRole("button", { name: /^Действия: Уведомление/ }).click();
      await page.getByRole("menuitem", { name: "Удалить" }).click();
      await expect(page.getByRole("button", { name: "Вернуть", exact: true })).toBeVisible();
    },
  },
  { name: "trash", path: "/chats?tab=trash" },
  { name: "chat-in-trash", path: "/chat/thrown" },
  { name: "search-recent", path: "/chats?open=search" },
  {
    name: "search",
    path: "/chat/order?open=search&for=подложк",
    act: async (page) => {
      await expect(page.getByRole("option").filter({ hasText: "motion.div" })).toBeVisible();
    },
  },
  {
    name: "search-found",
    path: "/chat/order?open=search&for=подложк",
    act: async (page) => {
      await page.getByRole("option").filter({ hasText: "motion.div" }).click();
      await expect(page.locator("[data-anchor]:focus")).toBeVisible();
    },
  },
  {
    name: "modes",
    path: "/chat/safari",
    act: async (page) => {
      await page.getByRole("button", { name: /^Режим/ }).click();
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
      await page.getByText("Посмотри на снимок").scrollIntoViewIfNeeded();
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
      const box = page.getByRole("textbox", { name: "Сообщение" });
      await box.fill("А почему это видно только на iPad?");
      await page.getByRole("button", { name: "Отправить", exact: true }).click();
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
      await expect(page.getByText("Этого хватает")).toBeVisible();
    },
  },
  {
    name: "chat-three",
    path: "/chat/cases",
    act: async (page, core) => {
      await page.getByRole("textbox", { name: "Сообщение" }).fill("Сравните тексты и выберите лучший для каждого кейса.");
      await page.getByRole("button", { name: "Отправить", exact: true }).click();
      const words = "Лучше читается первый вариант: сразу понятно, что изменилось для людей.\n\n- начинается с результата;\n- одна мысль в абзаце.";
      await expect.poll(() => core.member(core.actor("cases", 2).id).state).toBe("working");
      core.actor("cases", 0).write(words);
      core.actor("cases", 1).say("Согласен, но первый абзац я бы сократил. Правлю:");
      core.actor("cases", 1).ask({
        tool: "Правка",
        title: "content/cases/first.md",
        detail: "content/cases/first.md\n\n- Мы сделали редизайн.\n+ После редизайна заявок стало вдвое больше.",
      });
      core.actor("cases", 2).startTool({ id: "1", name: "Чтение", title: "content/cases/second.md" });
      await expect(page.getByText("Чтение content/cases/second.md")).toBeAttached();
    },
  },
  {
    name: "connection-lost",
    path: "/chat/safari",
    act: async (page, core) => {
      await core.stop();
      await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeVisible();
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
            question: "Как показывать аккаунты без лимитов?",
            many: false,
            options: [
              { label: "В конце списка", description: "Видны всегда, вместо процента прочерк" },
              { label: "Не показывать", description: "Панель короче, но аккаунт как будто пропал" },
            ],
          },
        ],
      });
      await expect(page.getByRole("group", { name: "Как показывать аккаунты" })).toBeVisible();
    },
  },
  { name: "new-chat", path: "/new" },
  {
    name: "new-chat-projects",
    path: "/new",
    act: async (page, core) => {
      core.state.projects.push(...manyProjects());
      core.push({ type: "projects", projects: core.state.projects });
      await page.getByRole("combobox", { name: "Проект" }).click();
      await expect(page.getByRole("option", { name: /^Музей/ })).toBeAttached();
    },
  },
  { name: "new-chat-subscription", path: "/new?open=add-account" },
  { name: "accounts", path: "/accounts" },
  {
    name: "sign-in",
    path: "/accounts?open=sign-in&for=codex%2FВторая",
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setLogin(core.logins[0]!.id, { step: "show_code", url: "https://auth.openai.com/device", userCode: "QK7D-M2WX" });
      await expect(page.getByText("QK7D-M2WX")).toBeVisible();
    },
  },
  {
    name: "sign-in-link",
    path: "/accounts?open=sign-in&for=codex%2FВторая",
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      const url = "https://auth.openai.com/authorize";
      core.setLogin(core.logins[0]!.id, { step: "open_link", url, wantsCode: true });
      await expect(page.getByRole("link", { name: "Открыть страницу" })).toBeVisible();
    },
  },
  {
    name: "sign-in-twin",
    path: "/accounts?open=sign-in&for=codex%2FВторая",
    act: async (page, core) => {
      await expect.poll(() => core.logins.length).toBe(1);
      core.setAccount("codex/Вторая", { status: "ready", email: "me@example.com" });
      core.setLogin(core.logins[0]!.id, { step: "done" });
      await expect(page.getByRole("button", { name: "Войти другим аккаунтом" })).toBeVisible();
    },
  },
  { name: "projects", path: "/projects" },
  ...folderScenes,
  ...voiceScenes,
  ...togetherScenes,
  ...aboveScenes,
  ...fileScenes,
  ...sessionScenes,
  ...libraryScenes,
  { name: "devices", path: "/devices" },
  { name: "device-link", path: "/devices?open=device-link" },
  {
    name: "device-link-here",
    path: "/devices",
    act: async (page) => {
      await page.getByRole("button", { name: "Подключить устройство" }).click();
      await page.getByRole("button", { name: "Подключить браузер на этом Mac" }).click();
      await expect(page.getByText("Открой эту ссылку в нужном браузере")).toBeVisible();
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

for (const scheme of ["dark", "light"] as const) {
  for (const project of Object.keys(sizes) as (keyof typeof sizes)[]) {
    for (const { device, width, height } of sizes[project]) {
      const only = (info: TestInfo) => test.skip(info.project.name !== project, "another camera takes this one");
      const shoot = (page: Page, name: string) =>
        page.screenshot({ path: `shots/${device}-${name}-${scheme}.png` });

      for (const scene of scenes) {
        if (scene.only === "phone" && device !== "iphone") continue;
        if (scene.only === "desktop" && device !== "desktop") continue;
        test(`${device}: ${scene.name}, ${scheme}`, async ({ page, core }, info) => {
          only(info);
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
          await page.setViewportSize(scene.size ?? { width, height });
          scene.before?.(core);
          await page.goto(core.url + scene.path);
          await expect(page.getByRole("status", { name: "Загружаю" })).toHaveCount(0);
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
        await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
        await shoot(page, "stranger");
        core.codes.add("a1b2c3d4e5f6");
        await page.goto(`${core.url}/connect#a1b2c3d4e5f6`);
        await expect(page.getByLabel("Название")).toBeVisible();
        await shoot(page, "connect");
        await page.context().addCookies([core.cookie]);
        await page.goto(`${core.url}/new`);
        await expect(page.getByText("Чат живёт в папке проекта")).toBeVisible();
        await shoot(page, "new-chat-empty");
        await core.stop();
      });
    }
  }
}
