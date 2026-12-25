import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { nameIn, panel, PROJECT, says, seenIn } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";

const COPY = `${PROJECT}-trees/ipad`;
const wide = (page: Page) => isWide(page.viewportSize()?.width);

const face = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Что показать" }).getByRole("radio", { name });
const tree = (page: Page) => page.getByRole("tree", { name: "Файлы проекта gorynych" });
const line = (page: Page, name: string) => tree(page).getByRole("treeitem", { name: new RegExp(name) });
/** The lines from top to bottom, by their names. */
const lines = (page: Page) => tree(page).locator("[data-way]").evaluateAll((all) => all.map((one) => (one as HTMLElement).title));

/** A project in which Claude and Codex have done something since the last commit. */
function work(core: MockCore) {
  const put = (path: string, text = "1") => core.papers.put(path, { kind: path.endsWith(".md") ? "markdown" : "code", text });
  for (const way of ["src/app.tsx", "src/shell/sidebar.tsx", "src/shell/rail.tsx", "README.md"]) put(`${PROJECT}/${way}`);
  put(`${PROJECT}/docs/план.md`, "# План");
  put(`${PROJECT}/node_modules/react/index.js`);
  put(`${PROJECT}/.env`);
  put(`${COPY}/src/ipad.tsx`);
  const by = (place: number) => ({ chatId: "safari", memberId: core.actor("safari", place).id, at: new Date().toISOString() });
  core.ground.say(`${PROJECT}/src/shell/sidebar.tsx`, { state: "changed", by: by(0) });
  core.ground.say(`${PROJECT}/docs/план.md`, { state: "new", by: by(1) });
  core.ground.say(`${PROJECT}/src/old.tsx`, { state: "gone" });
  core.ground.say(`${PROJECT}/node_modules`, { quiet: true });
  core.ground.say(`${PROJECT}/.env`, { secret: true, quiet: true });
  core.above.trees.gorynych = [
    { path: PROJECT, branch: "main", main: true, changed: 3, subject: "Шапка", at: new Date().toISOString() },
    { path: COPY, branch: "ipad", main: false, changed: 0, ahead: 2, subject: "Поворот", at: new Date().toISOString() },
  ];
}

/** To the files, in the sidebar or, on a phone, on a screen of their own. */
async function toFiles(page: Page, core: MockCore) {
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  if (wide(page)) await face(page, "Файлы").click();
  else await page.getByRole("link", { name: "Файлы" }).click();
  await expect(tree(page)).toBeVisible();
}

test("the folder of the project is at hand beside the chats, and says what nobody has committed", async ({ page, core }) => {
  work(core);
  await toFiles(page, core);
  await expect.poll(() => lines(page)).toEqual(["docs", "node_modules", "src", ".env", "README.md"]);
  await expect(line(page, "^src")).toContainText("Внутри 2 изменённых файла");
  await line(page, "^src").click();
  await line(page, "^shell").click();
  await expect.poll(() => lines(page)).toEqual(["docs", "node_modules", "src", "shell", "rail.tsx", "sidebar.tsx", "app.tsx", "old.tsx", ".env", "README.md"]);
  await expect(line(page, "^sidebar")).toHaveAttribute("aria-level", "3");
  await expect(line(page, "^sidebar")).toContainText("Изменён");
  await expect(line(page, "^sidebar")).toContainText("Последним менял Claude, чат «Подложка вкладки растягивается в Safari»");
  await expect(line(page, "^old")).toContainText("Удалён");
  // An agent writes one more, long after it has begun, and it is there by itself.
  const asked = () => core.sent("POST /api/projects/gorynych/files").length;
  const before = asked();
  core.setMember(core.actor("safari").id, { state: "working" });
  await expect.poll(asked).toBeGreaterThan(before);
  await page.waitForTimeout(300);
  core.papers.put(`${PROJECT}/src/shell/tabs.tsx`, { kind: "code", text: "2" });
  core.ground.say(`${PROJECT}/src/shell/tabs.tsx`, { state: "new" });
  await expect(line(page, "^tabs")).toContainText("Новый");
  await line(page, "^src").click();
  await expect.poll(() => lines(page)).toEqual(["docs", "node_modules", "src", ".env", "README.md"]);
  // The keys are there and stay closed.
  await line(page, "env").click();
  await expect(page.getByText("Ключи и пароли не показываю")).toBeVisible();
  await expect(seenIn(page)).toHaveCount(0);
});

test("files open one after another beside the chat, and the tree stays where it is", async ({ page, core, isMobile }) => {
  work(core);
  await toFiles(page, core);
  await line(page, "README").click();
  await expect(seenIn(page).getByRole("heading", { level: 2 }).or(seenIn(page).getByRole("heading", { name: "README.md" })).first()).toBeVisible();
  if (isMobile) {
    await page.goBack();
    await expect(tree(page)).toBeVisible();
    return;
  }
  await line(page, "docs").click();
  await line(page, "план").click();
  await expect(panel(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
  await expect(tree(page)).toBeVisible();
  // Without a chat the file stands beside whatever is there.
  await page.getByRole("link", { name: "Доска" }).click();
  await line(page, "README").click();
  await expect(panel(page)).toContainText("README.md");
  expect(core.sent("/papers/look").at(-1)!.path).toContain("/api/projects/gorynych/papers/look");
});

test("whoever has pressed a file with the mouse writes on, and sees from there who waits", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys, and the count stands under the thumb there");
  work(core);
  await toFiles(page, core);
  await expect(face(page, "Чаты")).toHaveAccessibleName("Чаты 1 чат ждёт ответа");
  await line(page, "README").click();
  await expect(panel(page)).toContainText("README.md");
  // A letter with which a file begins as well.
  await page.keyboard.type("docs");
  await expect(messageBox(page)).toBeFocused();
  await expect(messageBox(page)).toHaveValue("docs");
  // After the arrows the letters are for the tree again.
  await messageBox(page).fill("");
  await line(page, "README").click();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("d");
  await expect(messageBox(page)).toHaveValue("");
  const active = await tree(page).evaluate((element) => document.getElementById(element.getAttribute("aria-activedescendant") ?? "")?.title);
  expect(active).toBe("docs");
  // Among the chats they stand first by themselves.
  await face(page, "Чаты").click();
  await expect(face(page, "Чаты")).toHaveAccessibleName("Чаты");
});

test("the keys lead through the tree as through the Finder", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  work(core);
  await toFiles(page, core);
  const active = () => tree(page).evaluate((element) => document.getElementById(element.getAttribute("aria-activedescendant") ?? "")?.title);
  await tree(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(active).toBe("docs");
  await page.keyboard.press("ArrowRight");
  await expect(line(page, "план")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect.poll(active).toBe("план.md");
  await page.keyboard.press("Space");
  await expect(page.locator("[data-preview]").getByRole("heading", { name: "План" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(line(page, "план")).toHaveCount(0);
  await page.keyboard.press("r");
  await expect.poll(active).toBe("README.md");
  await page.keyboard.press("Enter");
  await expect(panel(page)).toContainText("README.md");
});

test("from a file that an agent has named one press leads to its place among the others", async ({ page, core }) => {
  work(core);
  // So deep in a long folder that it is far out of sight at first.
  for (let place = 0; place < 60; place += 1) core.papers.put(`${PROJECT}/src/many/part-${String(place).padStart(2, "0")}.ts`, { kind: "code", text: "1" });
  says(core, `Смотри ${PROJECT}/src/many/part-41.ts`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "part-41").click();
  await seenIn(page).getByRole("button", { name: "Что сделать с файлом part-41.ts" }).click();
  await page.getByRole("menuitem", { name: "Показать среди файлов" }).click();
  await expect(line(page, "part-41")).toBeInViewport({ ratio: 1 });
  await expect(line(page, "part-41")).toHaveAttribute("aria-selected", "true");
  await expect(line(page, "part-42")).toBeInViewport();
});

test("one press leaves only what has changed, the latest work of the agents first", async ({ page, core }) => {
  work(core);
  await toFiles(page, core);
  await page.getByRole("button", { name: "Только изменённые: 3" }).click();
  const list = page.getByRole("list", { name: "Только изменённые: 3" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").last()).toContainText("old.tsx");
  await expect(list.getByRole("listitem").filter({ hasText: "sidebar.tsx" })).toContainText("src/shell");
  await list.getByRole("button", { name: "план.md" }).first().click();
  await expect(seenIn(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
});

test("a file is found by its name wherever it lies, and an empty field brings the tree back", async ({ page, core }) => {
  work(core);
  await toFiles(page, core);
  const field = page.getByRole("searchbox", { name: "Найти файл" });
  await field.fill("side");
  const found = page.getByRole("list", { name: "Найденные файлы" });
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await expect(found).toContainText("sidebar.tsx");
  await field.fill("react");
  await expect(page.getByText("Таких файлов нет")).toBeVisible();
  await field.fill("");
  await expect(tree(page)).toBeVisible();
});

test("the tree goes along with the chat, and to any other folder with two presses", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the same with fingers");
  work(core);
  core.papers.put("/Users/me/Projects/video-editor/src/export.ts", { kind: "code", text: "1" });
  await toFiles(page, core);
  const where = page.getByRole("button", { name: "Показать другую папку" });
  await expect(where).toContainText("gorynych");
  await expect(where).toContainText("main");
  await where.click();
  await page.getByRole("button", { name: /^ipad/ }).click();
  await expect(where).toContainText("ipad");
  await expect.poll(() => lines(page)).toEqual(["src"]);
  await where.click();
  await page.getByRole("button", { name: "video-editor" }).click();
  await expect(page.getByRole("tree", { name: "Файлы проекта video-editor" })).toContainText("src");
  // Another chat brings its own folder along.
  await face(page, "Чаты").click();
  await page.getByRole("link", { name: /Порядок лимитов/ }).first().click();
  await face(page, "Файлы").click();
  await expect(where).toContainText("gorynych");
});

test("a file goes into the message, from its menu or by hand", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has the menu only");
  work(core);
  await toFiles(page, core);
  await line(page, "README").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Вставить в сообщение" }).click();
  await expect(messageBox(page)).toHaveValue("`README.md` ");
  await expect(messageBox(page)).toBeFocused();
  await line(page, "docs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Вставить в сообщение" }).click();
  // It goes on with the sentence.
  await expect(messageBox(page)).toHaveValue("`README.md` `docs/` ");
  await messageBox(page).fill("");
  await line(page, "README").dragTo(messageBox(page));
  await expect(messageBox(page)).toHaveValue(/`README\.md` /);
});

test("under a finger a long press opens the menu of a file, and nothing is lifted from its place", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a mouse has a second button for it");
  work(core);
  await toFiles(page, core);
  const readme = line(page, "README");
  // Safari lifts whatever can be dragged after half a second, and then the menu never comes.
  await expect(readme).toHaveAttribute("draggable", "false");
  const { x, y, width, height } = await boxOf(readme);
  const finger = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true, clientX: x + width / 2, clientY: y + height / 2 };
  await readme.dispatchEvent("pointerdown", finger);
  await expect(page.getByRole("menu")).toContainText("Скопировать путь");
});

test("a folder with thousands of files opens at once, and only what is seen is drawn", async ({ page, core }) => {
  work(core);
  for (let number = 0; number < 3000; number += 1) core.papers.put(`${PROJECT}/shots/снимок ${number}.png`, { kind: "picture", picture: { width: 10, height: 10, plain: true } });
  await toFiles(page, core);
  await line(page, "shots").click();
  await expect(line(page, "снимок 1.png")).toBeVisible();
  expect(await tree(page).getByRole("treeitem").count()).toBeLessThan(120);
  const row = await boxOf(line(page, "снимок 1.png"));
  await tree(page).evaluate((element, top) => (element.scrollTop = top), row.height * 700);
  await expect(line(page, "снимок 7\\d\\d\\.png").first()).toBeInViewport();
  await expect(tree(page).getByText("И ещё 2000")).toHaveCount(0);
  await tree(page).evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(line(page, "README")).toBeInViewport();
  await expect(tree(page).getByText("И ещё 2000")).toBeVisible();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("the files are within reach of everybody, on every ground", async ({ page, core, isMobile }) => {
      work(core);
      core.ground.say(`${PROJECT}/docs/план.md`, { state: undefined });
      core.papers.drop(`${PROJECT}/docs/план.md`);
      if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
      for (const [theme, palette] of [["light", "graphite"], ["dark", "plum"], ["light", "sand"], ["dark", "night"]] as const) {
        core.putSettings({ theme, palette });
        await page.goto(`${core.url}/${wide(page) ? "chat/safari" : "files"}`);
        if (wide(page)) await page.getByRole("radiogroup").getByRole("radio").nth(1).click();
        const own = page.getByRole("tree");
        await own.getByRole("treeitem", { name: /^src/ }).click();
        await expect(own.getByRole("treeitem", { name: /^old/ })).toBeVisible();
        await page.waitForTimeout(200);
        expect(await hindrances(page), `${theme} ${palette}`).toEqual([]);
        expect((await pastTheEdge(page)).past).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
        if (language === "en") expect((await inRussian(page)).filter((one) => !/Подложка/.test(one))).toEqual([]);
      }
    });
  });
}

test("a chat that says something new does not move the tree", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the tree has the screen for itself there");
  work(core);
  await toFiles(page, core);
  await line(page, "^src").click();
  await expect(line(page, "^app")).toBeVisible();
  const before = await boxOf(line(page, "README"));
  says(core, "Готово");
  await page.waitForTimeout(400);
  expect((await boxOf(line(page, "README"))).y).toBe(before.y);
});
