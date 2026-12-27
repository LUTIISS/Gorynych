import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { finished, someBrief, withBriefs } from "../mock/briefs.ts";
import { fromAbove, inTeam, someDigest } from "../mock/from-above.ts";
import { numberOf } from "../mock/history.ts";
import { word } from "../mock/language.ts";
import { withServers } from "../mock/servers.ts";
import { busy } from "../mock/world.ts";
import { addLine, block, linesOf, overview, seeOverview, wordsOf } from "./overview-steps.ts";
import { expect } from "./setup.ts";
import { openFilters } from "./steps.ts";

export interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

/** Words that a model may write and that a narrow panel has to bear. */
const awkward = () =>
  word(
    "одно_очень_длинное_имя_файла_которое_не_помещается_ни_в_какой_панели.tsx и `src/components/very/long/path/to/limits-tabs.tsx`",
    "one_very_long_name_of_a_file_that_does_not_fit_into_any_panel_whatever_you_do.tsx and `src/components/very/long/path/to/limits-tabs.tsx`",
  );

/** Projects from above, the board and the limits over time, for the checks that go through all pages. */
export const abovePlaces = (): Place[] => [
  { name: "a chat without an overview yet", path: "/chat/safari", act: (page) => seeOverview(page, "Чат") },
  { name: "a project without an overview yet", path: "/chat/safari", act: (page) => seeOverview(page) },
  { name: "a project for which nothing runs", path: "/chat/safari", act: (page) => seeOverview(page, "Серверы") },
  {
    name: "what runs for a project",
    path: "/chat/safari",
    before(core) {
      withServers(core);
      core.servers.run("gorynych", awkward(), { folder: awkward() });
    },
    act: async (page) => {
      await seeOverview(page, "Серверы");
      await expect(overview(page).getByText("postgres:16-alpine")).toBeVisible();
    },
  },
  {
    name: "what a chat is about and where it stands",
    path: "/chat/order",
    before: withBriefs,
    act: async (page) => {
      await seeOverview(page, "Чат");
      await wordsOf(linesOf(page, "Дальше").first()).click();
    },
  },
  {
    name: "finished work, with a remark that waits and another that is being written",
    path: "/chat/safari",
    before: finished,
    act: async (page) => {
      await seeOverview(page, "Чат");
      const notRight = overview(page).getByRole("button", { name: word(/^Не так/, /^Not right/) });
      await notRight.last().click();
      await page.keyboard.type(awkward());
      await overview(page).getByRole("button", { name: word("К замечаниям", "Add to notes") }).click();
      await notRight.first().click();
      await page.keyboard.type("...");
    },
  },
  { name: "the line of finished work in a chat", path: "/chat/safari", before: finished },
  {
    name: "the overview of a chat in trouble",
    path: "/chat/order",
    before(core) {
      const long = awkward();
      core.briefs.put("order", { about: long, stands: long, problem: `${word("Модель ответила не тем, что нужно", "The model answered with something else")}: ${long}` });
    },
    act: (page) => seeOverview(page, "Чат"),
  },
  {
    name: "all chats, each with its line, and what has ended meanwhile on top",
    path: "/chats",
    before(core) {
      withBriefs(core);
      core.chat("safari").unread = true;
      core.briefs.put("safari", { ...someBrief(), stands: awkward() });
    },
    act: async (page, core) => {
      core.away = { since: new Date(Date.now() - 9 * 3_600_000).toISOString(), until: new Date().toISOString() };
      // A phone asks when it is opened, and a Mac with the first move that the page hears.
      await page.reload();
      await expect(async () => {
        await page.mouse.move(300, 300, { steps: 3 });
        await page.mouse.move(200, 200, { steps: 3 });
        // Under a mouse that is at work in it the list stays as it is.
        await page.mouse.move(200, 4, { steps: 3 });
        await expect(page.getByRole("button", { name: word("Отметить всё прочитанным", "Mark all as read") }).first()).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 10_000 });
      // In the places after this one the list would change with the first move, also under an open menu.
      core.away = undefined;
    },
  },
  {
    name: "an overview beside a chat",
    path: "/chat/safari",
    before: fromAbove,
    act: async (page) => {
      await seeOverview(page);
      await block(page, "План").getByRole("button", { name: word(/^Сделано/, /steps? done$/) }).click();
      await wordsOf(linesOf(page, "Что дальше").nth(1)).click();
    },
  },
  {
    name: "an overview in trouble",
    path: "/chat/safari",
    before(core) {
      core.above.put("gorynych", { problem: `${word("Модель ответила не тем, что нужно", "The model answered with something else")}: ${awkward()}` });
    },
    act: async (page, core) => {
      await seeOverview(page);
      core.failures.push({ request: "PATCH /api/projects/gorynych/digest", how: "refuse", problem: word("Нет места на диске", "The disk is full") });
      await addLine(page, "Не забыть", awkward());
      await expect(linesOf(page, "Не забыть").last().getByRole("alert")).toBeVisible();
      core.above.put("gorynych", { ...someDigest(), lately: [{ text: awkward(), chat: "order" }], problem: undefined });
    },
  },
  {
    name: "what the overview consists of",
    path: "/chat/safari",
    part: "[data-radix-popper-content-wrapper]",
    act: async (page) => {
      await seeOverview(page);
      await overview(page).getByRole("button", { name: word("Настроить сводку", "Set up the overview") }).click();
    },
  },
  { name: "an overview in a window of its own", path: "/o/gorynych" },
  { name: "the page of a project", path: "/project/gorynych" },
  {
    name: "a new working copy",
    path: "/project/gorynych",
    act: (page) => page.getByRole("button", { name: word("Новая копия", "New copy") }).click(),
  },
  { name: "the history of a project", path: "/project/gorynych/history", act: (page) => expect(page.getByText(word("Здесь всё началось", "This is where it all began"))).toBeVisible() },
  {
    name: "a commit with everything that it has changed, among all branches",
    path: `/project/gorynych/history?all=1&at=${numberOf("carries")}`,
    async act(page) {
      await page.getByRole("button", { name: /limits-panel\.tsx/ }).click();
      await expect(page.locator("main ins").first()).toBeVisible();
    },
  },
  { name: "a project without a history", path: "/project/studio-site/history", act: (page) => expect(page.getByText(word("Коммитов здесь пока нет.", "There are no commits here yet."))).toBeVisible() },
  { name: "the page of a project without anything", path: "/project/studio-site" },
  { name: "a new chat in one of the working copies", path: "/new?project=gorynych" },
  { name: "the board", path: "/board", before: busy },
  { name: "the board by project", path: "/board?by=project" },
  { name: "the queue of the board", path: "/board?column=queue&project=gorynych" },
  {
    name: "what the board is narrowed by",
    path: "/board?project=gorynych&account=antigravity%2Fown&q=limits",
    part: "[role=menu], [role=dialog]",
    act: openFilters,
  },
  { name: "limits over a week", path: "/accounts" },
  { name: "limits over a month", path: "/accounts?days=30" },
  { name: "the tasks of the person on the board", path: "/board?column=queue", before: inTeam },
  { name: "the page of a project in a team", path: "/project/gorynych" },
  {
    name: "the tasks of everybody on the board, by project",
    path: "/board?column=queue&by=project",
    before(core) {
      core.state.settings = { ...core.state.settings, tasksOf: "all" };
    },
  },
  {
    name: "a board without the right to read those of the team",
    path: "/board?column=queue",
    before(core) {
      core.state.settings = { ...core.state.settings, tasksOf: "mine" };
      core.above.mine = {
        ...core.above.mine!,
        problem: word("Статусы не видны: у программы gh нет права читать доски", "The statuses are hidden: the program gh may not read boards"),
        lacks: "boards",
        repair: "gh auth refresh --scopes read:project",
      };
    },
  },
  {
    name: "the board of the team",
    path: "/board",
    before(core) {
      inTeam(core);
      core.state.settings = { ...core.state.settings, tasksOf: "all", boardView: "team" };
    },
  },
  {
    name: "a task that is read beside the board",
    path: "/board?column=d4&open=task&for=github.com%2Fexample%2Fgorynych%2Fissues%2F18",
    act: (page) => expect(page.getByText(word("Берусь.", "I take it."))).toBeVisible(),
  },
  {
    name: "a card that moves on GitHub for the first time",
    path: "/board",
    act: async (page) => {
      await page.locator("[data-card]").first().getByRole("button", { name: word(/^Действия:/, /^Actions:/) }).click();
      await page.getByRole("menuitem", { name: word(/^Перенести/, /^Move to/) }).last().click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
  {
    name: "a code for the sign-in to GitHub",
    path: "/board?open=sign-in&for=tasks",
    act: async (page, core) => {
      // A place before this one may have left a sign-in of its own.
      const login = () => core.logins.find(({ accountId }) => accountId === "tasks");
      await expect.poll(login).toBeDefined();
      core.setLogin(login()!.id, { step: "show_code", url: "https://github.com/login/device", userCode: "ABCD-1234" });
      await expect(page.getByText("ABCD-1234")).toBeVisible();
    },
  },
];
