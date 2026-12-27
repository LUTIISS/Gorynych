import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromAbove, manyCopies, manyThings } from "../mock/from-above.ts";
import { numberOf } from "../mock/history.ts";
import { word } from "../mock/language.ts";
import { PROJECT } from "./paper-steps.ts";
import { expect, isWide } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  size?: { width: number; height: number };
  act?(page: Page, core: MockCore): Promise<void>;
}

const CODE = `import { cn } from "@/lib/cn";

/** What stands at the left on a wide screen. */
export function Sidebar({ children }: { children: ReactNode }) {
  return <nav className={cn("flex w-sidebar flex-col")}>{children}</nav>;
}
`;

/** A project after an evening with two agents. */
function work(core: MockCore) {
  manyCopies(core);
  const put = (way: string) =>
    core.papers.put(`${PROJECT}/${way}`, way.endsWith(".md") ? { kind: "markdown", text: word("# План\n\nСначала шапка.", "# Plan\n\nThe header first.") } : { kind: "code", text: CODE });
  const ways = [
    "docs/api.md",
    word("docs/план.md", "docs/plan.md"),
    "packaging/macos/Info.plist",
    "web/public/icon.svg",
    "web/src/lib/hooks.ts",
    "web/src/lib/size.ts",
    "web/src/shell/limits-panel.tsx",
    "web/src/shell/sidebar.tsx",
    "web/src/shell/tab-bar.tsx",
    "web/src/tree/tree-list.tsx",
    "web/src/tree/state.ts",
    "web/src/app.tsx",
    "web/src/index.css",
    "web/node_modules/react/index.js",
    "web/package.json",
    ".env",
    ".gitignore",
    "Cargo.toml",
    "README.md",
  ];
  ways.forEach(put);
  const by = (place: number, minutes: number) => ({
    chatId: "safari",
    memberId: core.actor("safari", place).id,
    at: new Date(Date.now() - minutes * 60_000).toISOString(),
  });
  core.ground.say(`${PROJECT}/web/src/shell/sidebar.tsx`, { state: "changed", by: by(0, 4) });
  core.ground.say(`${PROJECT}/web/src/tree/tree-list.tsx`, { state: "new", by: by(0, 9) });
  core.ground.say(`${PROJECT}/web/src/tree/state.ts`, { state: "new", by: by(1, 12) });
  core.ground.say(`${PROJECT}/web/src/shell/rail.tsx`, { state: "gone", by: by(1, 20) });
  core.ground.say(`${PROJECT}/${word("docs/план.md", "docs/plan.md")}`, { state: "changed", by: by(1, 31) });
  core.ground.say(`${PROJECT}/web/node_modules`, { quiet: true });
  core.ground.say(`${PROJECT}/.env`, { secret: true, quiet: true });
  core.chat("safari").folder = undefined;
}

const files = word("Файлы", "Files");
/** The other face of the sidebar, and where there is none a link: in the strip of an iPad, in the head of the list on a phone. */
async function toFiles(page: Page) {
  const face = page.getByRole("radiogroup").getByRole("radio", { name: files });
  const link = page.getByRole("link", { name: files, exact: true });
  await expect(face.or(link).first()).toBeVisible();
  await face.or(link).first().click();
}

/** The files in the sidebar, or on a phone over the whole screen, with some folders open. */
async function open(page: Page) {
  await toFiles(page);
  const tree = page.getByRole("tree");
  for (const name of [/^docs/, /^web/, /^src/, /^shell/, /^tree/]) await tree.getByRole("treeitem", { name }).first().click();
  await expect(tree.getByRole("treeitem", { name: /^tree-list/ })).toBeVisible();
}

const offer = (page: Page) => page.getByRole("link", { name: word("Разложить по проектам: 9", "Sort into projects: 9") }).first();

const moving = async (page: Page) => {
  const row = page.locator('[data-chat="safari"]').first();
  await row.hover();
  await row.getByRole("button").last().click();
  await page.getByRole("menuitem", { name: word("Перенести в проект", "Move to a project") }).click();
  await page.getByRole("dialog").getByRole("combobox").first().click();
  await page.getByRole("option", { name: "video-editor" }).click();
};

/** The folder of a project beside its chats, its working copies, and a chat on its way to another project. */
export const treeScenes: Scene[] = [
  { name: "tree", path: "/chat/safari", only: "desktop", before: work, act: open },
  { name: "tree-phone", path: "/chats", only: "phone", before: work, act: open },
  {
    name: "tree-beside",
    path: "/chat/safari",
    only: "desktop",
    before: work,
    act: async (page) => {
      await open(page);
      await page.getByRole("tree").getByRole("treeitem", { name: /^sidebar/ }).click();
      await expect(page.getByRole("complementary").or(page.getByRole("dialog")).getByText("What stands at the left on a wide screen.").first()).toBeVisible();
    },
  },
  {
    name: "tree-changed",
    path: "/chats",
    before: work,
    act: async (page) => {
      await toFiles(page);
      await page.getByRole("button", { name: word("Только изменённые: 5", "Only changed: 5") }).click();
      await expect(page.getByRole("listitem").filter({ hasText: "sidebar.tsx" }).first()).toBeVisible();
    },
  },
  {
    name: "tree-places",
    path: "/chats",
    before: work,
    act: async (page) => {
      await toFiles(page);
      await page.getByRole("button", { name: word("Показать другую папку", "Show another folder") }).click();
      await expect(page.getByRole("button", { name: /^ipad-turn/ })).toBeVisible();
    },
  },
  { name: "worktrees", path: "/project/gorynych/worktrees", before: manyCopies, act: async (page) => expect(page.locator("main section").nth(2)).toBeVisible() },
  {
    name: "worktrees-whole",
    path: "/project/gorynych/worktrees",
    before: manyCopies,
    size: { width: 1280, height: 1360 },
    act: async (page) => page.locator("details summary").click(),
  },
  {
    name: "worktrees-remove",
    path: "/project/gorynych/worktrees",
    before: manyCopies,
    act: async (page) => {
      await page.getByRole("button", { name: word("Убрать все: 3", "Remove all: 3") }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
  {
    name: "worktrees-one",
    path: "/project/gorynych/worktrees",
    before: (core) => {
      core.above.trees.gorynych = [{ path: PROJECT, branch: "main", main: true, changed: 3, subject: word("Самый заполненный аккаунт стоит первым", "The fullest account comes first"), at: new Date().toISOString() }];
      core.above.copies[PROJECT] = { size: 1_840_000_000, touched: new Date().toISOString() };
    },
  },
  { name: "history", path: "/project/gorynych/history", before: fromAbove, act: async (page) => expect(page.locator("main li[data-step]").first()).toBeVisible() },
  {
    name: "history-open",
    path: `/project/gorynych/history?all=1&at=${numberOf("carries")}`,
    before: fromAbove,
    act: async (page) => {
      await page.getByRole("button", { name: /limits-panel\.tsx/ }).click();
      await expect(page.locator("main ins").first()).toBeVisible();
    },
  },
  { name: "sorting-offer", path: "/chats", before: manyThings, act: async (page) => expect(offer(page)).toBeVisible() },
  { name: "sorting-one", path: "/chat/search", before: manyThings, act: async (page) => expect(page.getByRole("button", { name: word("Перенести туда", "Move it there") })).toBeVisible() },
  {
    name: "sorting-choose",
    path: "/chats",
    before: manyThings,
    act: async (page) => {
      const list = page.locator(isWide(page.viewportSize()?.width) && (page.viewportSize()?.width ?? 0) >= 1024 ? "aside" : "main").first();
      const row = list.locator('[data-chat="search"]');
      await row.hover();
      await row.getByRole("button").last().click();
      await page.getByRole("menuitem", { name: word("Выбрать несколько", "Select several") }).click();
      for (const id of ["card", "photos"]) await list.locator(`[data-chat="${id}"]`).getByRole("checkbox").click();
      await page.mouse.move(0, 0);
    },
  },
  { name: "sorting", path: "/project/me/sort", before: manyThings, act: async (page) => expect(page.locator("main section").first()).toBeVisible() },
  {
    name: "sorting-whole",
    path: "/project/me/sort",
    size: { width: 1280, height: 1360 },
    before: (core) => {
      manyThings(core);
      core.setMember(core.actor("twice").id, { state: "working" });
    },
    act: async (page) => {
      await page.locator("main section").first().getByRole("listitem").nth(2).getByRole("checkbox").click();
      await page.mouse.move(0, 0);
    },
  },
  {
    name: "sorting-done",
    path: "/project/me/sort",
    before: (core) => {
      manyThings(core);
      core.setMember(core.actor("twice").id, { state: "working" });
    },
    act: async (page) => {
      await page.locator("main").getByRole("button", { name: /^(Перенести|Move) 9/ }).click();
      await expect(page.getByRole("button", { name: word("Вернуть всё", "Take it all back") })).toBeVisible();
      await page.waitForTimeout(400);
    },
  },
  {
    name: "move-chat",
    path: "/chats",
    act: async (page) => {
      if (isWide(page.viewportSize()?.width)) await page.waitForTimeout(200);
      await moving(page);
    },
  },
];
