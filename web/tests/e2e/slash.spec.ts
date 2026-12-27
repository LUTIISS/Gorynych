import type { Page } from "@playwright/test";
import { manySkills } from "../mock/together.ts";
import { expect, isWide, SLOWER, test } from "./setup.ts";
import { lanes, messageBox, messages, sendButton } from "./steps.ts";

const list = (page: Page) => page.getByRole("listbox", { name: "Скиллы и команды" });
const options = (page: Page) => list(page).getByRole("option");
const active = (page: Page) => list(page).getByRole("option", { selected: true });
const chip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name, exact: true });

test("a slash opens what can be called, letters narrow it, and the keyboard takes one", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/");
  await expect(list(page).getByRole("group")).toHaveCount(3);
  await expect(options(page).first()).toContainText("/release");
  await expect(active(page)).toContainText("/release");
  await expect(messageBox(page)).toBeFocused();

  // The name before the description, and the beginning of a name before its middle.
  await page.keyboard.type("re");
  await expect(options(page)).toHaveText([/^\/release/, /^\/code-review/, /^\/security-review/]);
  await page.keyboard.press("ArrowDown");
  await expect(active(page)).toContainText("/code-review");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Tab");
  await expect(messageBox(page)).toHaveValue("/release ");
  await expect(messageBox(page)).toBeFocused();
  await expect(list(page)).toHaveCount(0);
  // What can follow stands there quietly until the first letter.
  await expect(page.getByText("<версия>")).toBeVisible();
  await page.keyboard.type("0.3");
  await expect(page.getByText("<версия>")).toHaveCount(0);
  await (isMobile ? sendButton(page).click() : page.keyboard.press("Enter"));
  await expect(messages(page).last().locator("code")).toHaveText("/release");
  await expect(messages(page).last()).toContainText("/release 0.3");
  expect(core.sent("/messages")[0]!.body).toMatchObject({ text: "/release 0.3" });
});

test("Escape closes the list and leaves the slash, and a path is only a path", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/u");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.type("x");
  await expect(list(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("/ux");

  await messageBox(page).fill("");
  await page.keyboard.type("/Users");
  await expect(page.getByText("Ничего с такими буквами")).toBeVisible();
  await page.keyboard.type("/me/a.png");
  await expect(page.getByText("Ничего с такими буквами")).toHaveCount(0);
  await (isMobile ? sendButton(page).click() : page.keyboard.press("Enter"));
  await expect(messages(page).last()).toContainText("/Users/me/a.png");
  await expect(messages(page).last().locator("code")).toHaveCount(0);
});

test("the first list takes seconds and says so, and what is the same everywhere is there at once the next time", async ({
  page,
  core,
}) => {
  const letGo = core.hold("/projects/gorynych/skills");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/ge");
  await expect(page.getByText("Собираю список. В первый раз это до 8 секунд")).toBeVisible();
  // Half a name is not sent to anybody. Enter waits for the list, and then takes the first one.
  await page.keyboard.press("Enter");
  letGo();
  await expect(messageBox(page)).toHaveValue("/geist ");
  expect(core.sent("/messages")).toHaveLength(0);

  const hold = core.hold("/projects/video-editor/skills");
  await page.evaluate(() => {
    history.pushState(null, "", "/chat/video");
  });
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  await messageBox(page).click();
  await page.keyboard.type("/");
  await expect(options(page).first()).toContainText("/ux-copy");
  await expect(page.getByText("Собираю остальное, это до 8 секунд")).toBeVisible();
  hold();
  await expect(options(page).first()).toContainText("/release");
  // Asked for once in each project, however often the list is opened.
  await messageBox(page).fill("");
  await page.keyboard.type("/");
  await expect(options(page).first()).toContainText("/release");
  expect(core.sent("/skills")).toHaveLength(2);
});

test("a list that did not come can be asked for again", async ({ page, core }) => {
  core.failures.push({ request: "/skills", how: "refuse", problem: "Папки проекта больше нет" });
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/");
  await expect(page.getByRole("alert")).toHaveText("Список не пришёл. Папки проекта больше нет");
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(options(page).first()).toContainText("/release");
  await expect(messageBox(page)).toBeFocused();
});

test("what only one program knows goes to that one only, and it says so", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/code-rev");
  await page.keyboard.press("Enter");
  await expect(page.getByText("/code-review знает только Claude, поэтому Codex это сообщение не получит.")).toBeVisible();
  await expect(chip(page, "Codex")).toHaveAttribute("aria-pressed", "false");
  await chip(page, "Claude").click();
  await expect(page.getByText("/code-review знает только Claude. Чтобы отправить, отметь, кто ответит.")).toBeVisible();
  await expect(sendButton(page)).toBeDisabled();
  await chip(page, "Claude").click();
  await sendButton(page).click();
  await expect(messages(page).last().locator("code")).toHaveText("/code-review");
  const [claude] = core.chat("safari").members;
  expect((core.sent("/messages")[0]!.body as { to: string[] }).to).toEqual([claude!.id]);
  // The next one goes to both again.
  await expect(chip(page, "Codex")).toHaveAttribute("aria-pressed", "true");

  // Where nobody knows it, it is not offered.
  await page.goto(`${core.url}/chat/toast`);
  await messageBox(page).click();
  await page.keyboard.type("/code");
  await expect(page.getByText("Ничего с такими буквами")).toBeVisible();
});

test("a new chat can begin with a slash, and goes only to those who know it", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await page.getByRole("textbox", { name: "С чего начать" }).click();
  await page.keyboard.type("/security");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue("/security-review ");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messages(page).locator("code")).toHaveText("/security-review");
  await expect(lanes(page, "Claude")).toBeVisible();
  await expect(lanes(page, "Codex")).toHaveCount(0);
});

test("on a phone a button opens the list, and a finger takes from it", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a real keyboard has the slash at hand");
  await page.goto(`${core.url}/chat/safari`);
  const button = page.getByRole("button", { name: "Скиллы и команды" });
  await button.click();
  await expect(messageBox(page)).toBeFocused();
  await options(page).filter({ hasText: "/ux-copy" }).click();
  await expect(messageBox(page)).toHaveValue("/ux-copy ");
  await expect(button).toHaveCount(0);
  // Pressed again, it takes the slash away.
  await messageBox(page).fill("");
  await button.click();
  await expect(messageBox(page)).toHaveValue("/");
  await button.click();
  await expect(messageBox(page)).toHaveValue("");
  await expect(list(page)).toHaveCount(0);
});

test("a hundred skills open without a wait, and the chosen one is always in sight", async ({ page, core, viewport }) => {
  core.skills = manySkills();
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.type("/");
  // And two that the field does by itself: /model and /effort.
  await expect(options(page)).toHaveCount(core.skills.length + 2);
  await page.keyboard.press("ArrowUp");
  await expect(active(page)).toContainText("/security-review");
  await expect(active(page)).toBeInViewport({ ratio: 1 });
  // The time from the letter to the list on the screen, on a computer that has other things to do as well.
  const time = await page.evaluate(async () => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea[name=message]")!;
    field.setSelectionRange(0, 1);
    const from = performance.now();
    document.execCommand("insertText", false, "/");
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return performance.now() - from;
  });
  expect(time).toBeLessThan((isWide(viewport?.width) ? 250 : 400) * SLOWER);
});

test("the settings have the same list to read and to look through", async ({ page, core }) => {
  await page.goto(`${core.url}/settings`);
  await page.waitForTimeout(200);
  // Asking for it starts a program on the Mac, so nobody asks before somebody comes this far.
  expect(core.sent("/skills")).toHaveLength(0);
  await page.goto(`${core.url}/settings/skills`);
  const shelf = page.getByRole("region", { name: "Скиллы и команды" });
  await expect(shelf.getByRole("heading")).toHaveText(["Проект", "Твои", "Claude Code"]);
  await expect(page.getByText("~/.claude/skills")).toBeVisible();
  await page.getByRole("searchbox", { name: "Найти скилл" }).fill("тексты");
  await expect(shelf.getByRole("listitem")).toHaveText([/^\/ux-copy/]);
  await page.getByRole("searchbox", { name: "Найти скилл" }).fill("щщщ");
  await expect(page.getByText("Ничего с такими буквами")).toBeVisible();
});
