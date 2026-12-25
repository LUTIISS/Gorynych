import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { finished, someBrief, someTraces, withBriefs } from "../mock/briefs.ts";
import { fromAbove } from "../mock/from-above.ts";
import { word } from "../mock/language.ts";
import { breakOff, queue } from "../mock/waiting.ts";
import { busy, crew } from "../mock/world.ts";
import { linesOf, overview, seeOverview, wordsOf } from "./overview-steps.ts";
import { expect } from "./setup.ts";
import { boxOf } from "./steps.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  size?: { width: number; height: number };
  act?(page: Page, core: MockCore): Promise<void>;
}

/** Beside the chat on a wide screen, and on a phone behind its button. */
const shown = (core: MockCore) => {
  fromAbove(core);
  core.state.settings = { ...core.state.settings, overview: { shown: true, face: "project" } };
};
const seeFace = async (page: Page, name: "Чат" | "Проект") => {
  await seeOverview(page, name);
  await expect(overview(page)).toBeVisible();
};
const see = (page: Page) => seeFace(page, "Проект");
const seeChat = (page: Page) => seeFace(page, "Чат");
/** The one of a chat stands there from the beginning. */
const beside = { overview: { shown: true } };

/** Weeks of work, with somebody in every column. */
const full = (core: MockCore) => {
  busy(core);
  fromAbove(core);
  crew(core, true);
  core.chat("video").folder = "/Users/me/Projects/video-editor-trees/upload";
};
const atWork = async (_page: Page, core: MockCore) => {
  core.actor("video").startTool({ id: "1", name: "Команда", title: "pnpm test upload" });
  core.actor("more-1").write(word("Беру тон из первого письма, без восклицаний", "Taking the tone from the first email, no exclamation marks"));
};

/** Projects from above, the board and the limits over time, for the camera. */
export const aboveScenes: Scene[] = [
  {
    name: "brief",
    path: "/chat/order",
    before(core) {
      core.state.settings = { ...beside };
      withBriefs(core);
    },
    act: seeChat,
  },
  { name: "brief-first", path: "/chat/safari", before: (core) => (core.state.settings = { ...beside }), act: seeChat },
  {
    name: "brief-making",
    path: "/chat/safari",
    before: (core) => (core.state.settings = { ...beside }),
    act: async (page) => {
      await seeChat(page);
      await overview(page).getByRole("button", { name: word("Собрать", "Write it"), exact: true }).click();
      await expect(overview(page).getByText(word("Читаю чат", "Reading the chat"))).toBeVisible();
    },
  },
  { name: "brief-line", path: "/chat/safari", only: "phone", before: withBriefs },
  { name: "take-over-line", path: "/chat/safari", before: finished },
  {
    name: "take-over",
    path: "/chat/safari",
    before(core) {
      core.state.settings = { ...beside };
      finished(core);
      core.briefs.traces.safari = someTraces();
    },
    act: seeChat,
  },
  {
    name: "take-over-remarks",
    path: "/chat/safari",
    before(core) {
      core.state.settings = { ...beside };
      finished(core);
    },
    act: async (page) => {
      await seeChat(page);
      await overview(page).getByRole("checkbox").first().click();
      await overview(page).getByRole("button", { name: word(/^Не так/, /^Not right/) }).last().click();
      await page.keyboard.type(word("Один тест красный: вкладка «Месяц» прыгает на 2 px", "One test is red: the tab “Month” jumps by 2 px"));
      await overview(page).getByRole("button", { name: word("К замечаниям", "Add to notes") }).click();
      await overview(page).getByRole("button", { name: word(/^Ответить/, /^Answer/) }).click();
      await page.keyboard.type(word("Оставляем, но в два раза быстрее", "We keep it, but twice as fast"));
    },
  },
  { name: "brief-chats", path: "/chats", before: withBriefs },
  {
    name: "coming-back",
    path: "/chats",
    before(core) {
      withBriefs(core);
      core.away = { since: new Date(Date.now() - 9 * 3_600_000).toISOString(), until: new Date().toISOString() };
      for (const id of ["safari", "cases"]) Object.assign(core.chat(id), { unread: true, outcome: "done", updatedAt: core.chat("toast").updatedAt });
    },
    act: async (page) => {
      await page.mouse.move(500, 500, { steps: 3 });
      await expect(page.getByRole("button", { name: word("Отметить всё прочитанным", "Mark all as read") }).first()).toBeVisible();
    },
  },
  {
    name: "coming-back-first",
    path: "/chats",
    before(core) {
      core.away = { since: new Date(Date.now() - 9 * 3_600_000).toISOString(), until: new Date().toISOString() };
      core.chat("safari").unread = true;
    },
    act: async (page) => {
      await page.mouse.move(500, 500, { steps: 3 });
      await expect(page.getByRole("button", { name: word("Написать", "Write them"), exact: true })).toBeVisible();
    },
  },
  {
    name: "brief-hint",
    path: "/new",
    only: "desktop",
    before: withBriefs,
    act: async (page) => {
      await page.getByRole("link", { name: word("Тексты для трёх", "Texts for three") }).hover();
      await expect(page.getByRole("tooltip")).toBeAttached();
    },
  },
  {
    name: "brief-search",
    path: "/chats?open=search",
    before: withBriefs,
    act: async (page) => {
      await page.getByRole("combobox").fill(word("сервер", "server"));
      await expect(page.getByRole("option").first()).toBeVisible();
    },
  },
  {
    name: "brief-board",
    path: "/board",
    before(core) {
      full(core);
      withBriefs(core);
    },
  },
  {
    name: "brief-stuck",
    path: "/chat/queue",
    before(core) {
      core.state.settings = { ...beside };
      withBriefs(core);
      queue(core);
      setImmediate(() => breakOff(core));
      core.briefs.put("queue", someBrief());
      core.briefs.traces.queue = someTraces();
    },
    act: async (page) => {
      await seeChat(page);
      await overview(page).getByRole("button", { name: word("Продолжить в новом чате", "Go on in a new chat") }).scrollIntoViewIfNeeded();
    },
  },
  { name: "overview", path: "/chat/order", before: shown, act: see },
  {
    name: "overview-first",
    path: "/chat/safari",
    before: (core) => (core.state.settings = { overview: { shown: true, face: "project" } }),
    act: see,
  },
  {
    name: "overview-making",
    path: "/chat/safari",
    before: (core) => (core.state.settings = { overview: { shown: true, face: "project" } }),
    act: async (page) => {
      await see(page);
      await overview(page).getByRole("button", { name: word("Собрать", "Write it"), exact: true }).click();
      await expect(overview(page).getByText(word("Собираю сводку", "Writing the overview"))).toBeVisible();
    },
  },
  {
    name: "overview-problem",
    path: "/chat/order",
    before(core) {
      shown(core);
      core.above.put("gorynych", { problem: word("Модель думала слишком долго", "The model took too long") });
    },
    act: async (page) => {
      await see(page);
      await wordsOf(linesOf(page, "Что дальше").nth(1)).click();
    },
  },
  {
    name: "overview-menu",
    path: "/chat/order",
    before: shown,
    act: async (page) => {
      await see(page);
      await overview(page).getByRole("button", { name: word("Настроить сводку", "Set up the overview") }).click();
    },
  },
  { name: "overview-window", path: "/o/gorynych", only: "desktop", size: { width: 420, height: 780 }, before: fromAbove },
  {
    name: "overview-over",
    path: "/chat/order?open=overview",
    only: "desktop",
    size: { width: 1120, height: 800 },
    before: fromAbove,
  },
  {
    name: "overview-out",
    path: "/chat/order",
    only: "desktop",
    before(core) {
      shown(core);
      core.state.settings["overviewOut:gorynych"] = true;
    },
  },
  { name: "project", path: "/project/gorynych", before: fromAbove },
  { name: "project-empty", path: "/project/studio-site" },
  {
    name: "project-copies",
    path: "/project/gorynych",
    before: fromAbove,
    act: async (page) => {
      await page.getByRole("button", { name: word("Новая копия", "New copy") }).click();
      await page.getByRole("region", { name: word("Контекст", "Context"), exact: true }).scrollIntoViewIfNeeded();
    },
  },
  { name: "new-chat-copy", path: "/new?project=gorynych", before: fromAbove },
  { name: "board", path: "/board", before: full, act: atWork },
  { name: "board-projects", path: "/board?by=project", only: "desktop", before: full, act: atWork },
  { name: "board-queue", path: "/board?column=queue", only: "phone", before: full },
  {
    name: "board-drag",
    path: "/board",
    only: "desktop",
    before: full,
    act: async (page, core) => {
      await atWork(page, core);
      const [card, done] = [await boxOf(page.locator("[data-column=review] [data-card]").first()), await boxOf(page.locator("[data-column=done]"))];
      await page.mouse.move(card.x + 40, card.y + 20);
      await page.mouse.down();
      await page.mouse.move(done.x + 80, done.y + 180, { steps: 6 });
    },
  },
  {
    name: "board-in-app",
    path: "/board",
    only: "desktop",
    before(core) {
      full(core);
      core.app = { atLogin: false };
    },
  },
  { name: "limits", path: "/accounts", before: fromAbove },
  { name: "limits-month", path: "/accounts?days=30", before: fromAbove },
];
