import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { Refusal } from "../mock/refusal.ts";
import { file, filesDialog, layMany, wantsFiles, wantsFilesOfWay } from "./before-steps.ts";
import { act, arrows, change, changeField, openActs } from "./message-steps.ts";
import { expect, test } from "./setup.ts";
import { lanes, messageBox, messages, send, sendButton } from "./steps.ts";

const form = (page: Page) => page.getByRole("form", { name: "Изменение сообщения" });
const first = (page: Page) => messages(page).first();
/** What stands in the chat about files that went back. */
const line = (page: Page, words: RegExp) => page.getByRole("button", { name: words });

test.describe("files", () => {
  test("stay where they are when a message is only changed, and an Enter takes none of them", async ({ page, core, isMobile }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await change(page, first(page));
    await expect(wantsFiles(page)).not.toBeChecked();
    await changeField(page).fill("Иначе");
    if (isMobile) await form(page).getByRole("button", { name: "Отправить" }).click();
    else await changeField(page).press("Enter");
    await expect(messages(page)).toHaveCount(1);
    await expect.poll(() => core.sent("/messages")).toHaveLength(1);
    expect(core.sent("/messages")[0]!.body).not.toHaveProperty("returns");
    await expect(line(page, /к прежнему виду/)).toHaveCount(0);
  });

  test("go back with a changed message: first the list, then the yes, and one press takes that back", async ({ page, core }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await change(page, first(page));
    await changeField(page).fill("Иначе");
    // They can be looked at before anything is wanted.
    await form(page).getByRole("button", { name: "Какие файлы вернутся: 4 файла" }).click();
    await expect(file(page, "src/limits-tabs.tsx")).not.toBeChecked();
    await wantsFiles(page).check();
    for (const name of ["src/limits-tabs.tsx", "highlight.css", "old-highlight.ts", "pnpm-lock.yaml"]) await expect(file(page, name)).toBeChecked();
    for (const name of ["src/settings/pages.tsx", "src/index.css"]) await expect(file(page, name)).not.toBeChecked();
    await expect(form(page)).toContainText("Ещё меняли: Codex. Уйдут только правки этих ответов");
    await expect(form(page)).toContainText("Ещё меняли: ты или другая программа и чат «Загрузка видео обрывается на 90%».");
    await expect(form(page)).toContainText("pnpm-lock.yaml менялся во время команды");
    await expect(form(page)).toContainText("Если такой файл правил кто-то ещё, сними с него галочку.");
    await expect(form(page)).toContainText("Ещё 3 файла изменились без участия этих ответов и останутся как есть.");
    await expect(form(page)).toContainText("2 коммита с тех пор останутся в истории.");
    await expect(form(page).getByRole("listitem").filter({ hasText: "shots/tabs.mov" }).getByRole("checkbox")).toHaveCount(0);

    await file(page, "pnpm-lock.yaml").uncheck();
    await file(page, "src/settings/pages.tsx").check();
    await expect(wantsFiles(page)).toBeChecked({ indeterminate: true });
    await form(page).getByRole("button", { name: "Вернуть 4 файла и отправить" }).click();
    await expect(messages(page)).toHaveCount(1);
    await expect.poll(() => core.sent("/messages")).toHaveLength(1);
    const { returns } = core.sent("/messages")[0]!.body;
    expect(returns.rest, "one was left out, so nothing goes along unseen").toBe(false);
    expect(returns.files.map(({ name }: { name: string }) => name).sort()).toEqual(["src/limits-tabs.tsx", "src/settings/pages.tsx", "src/tabs/highlight.css", "src/tabs/old-highlight.ts"]);

    const said = line(page, /^4 файла вернулись к прежнему виду/);
    await said.click();
    await expect(page.getByRole("listitem").filter({ hasText: "src/tabs/highlight.css" })).toBeVisible();
    // It stands right over the message that it came with.
    const order = await Promise.all([said, first(page)].map(async (one) => (await one.boundingBox())!.y));
    expect(order[0]).toBeLessThan(order[1]!);
    for (const member of [core.actor("safari", 0), core.actor("safari", 1)]) member.finish();
    await page.getByRole("button", { name: "Отменить", exact: true }).click();
    await expect(line(page, /^Возврат отменён: 4 файла/)).toBeVisible();
    expect(core.sent("/before/undo")[0]!.body).toMatchObject({ moment: "1" });
    // Only the last word about them can be taken back.
    await expect(page.getByRole("button", { name: "Отменить", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Вернуть ещё раз" })).toBeVisible();
  });

  test("are chosen on a phone with nothing lying over the form, and the way to the end is back after it", async ({ page, core, isMobile }) => {
    test.skip(!isMobile, "elsewhere there is room beside it");
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await messages(page).first().scrollIntoViewIfNeeded();
    const down = page.getByRole("button", { name: /^(Вниз|Новое ниже)$/ });
    await expect(down).toBeVisible();
    await change(page, messages(page).first());
    await expect(down).toBeHidden();
    await page.getByRole("button", { name: "Отмена" }).first().click();
    await expect(down).toBeVisible();
  });

  test("that somebody has changed meanwhile stop everything, and the message stands in its form again", async ({ page, core, isMobile }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await change(page, first(page));
    await changeField(page).fill("Сделай иначе");
    await wantsFiles(page).check();
    await expect(form(page).getByRole("button", { name: "Вернуть 4 файла и отправить" })).toBeEnabled();
    core.before.touch("safari", "src/limits-tabs.tsx");
    await form(page).getByRole("button", { name: "Вернуть 4 файла и отправить" }).click();
    await expect(form(page).getByRole("alert")).toHaveText(/Файлы успели измениться, поэтому ничего не вернулось/);
    // The chat had gone to its end with the message, and leads back to it.
    await expect(form(page).getByRole("alert")).toBeInViewport();
    if (!isMobile) await expect(changeField(page)).toBeFocused();
    await expect(changeField(page)).toHaveValue("Сделай иначе");
    await expect(file(page, "src/limits-tabs.tsx"), "the new list is open").not.toBeChecked();
    await expect(messages(page)).toHaveCount(1);
    await expect(line(page, /к прежнему виду/)).toHaveCount(0);
    // Now it is somebody else's as well, and only the others go.
    await form(page).getByRole("button", { name: "Вернуть 3 файла и отправить" }).click();
    await expect(line(page, /^3 файла вернулись/)).toBeVisible();
    await expect(first(page)).toContainText("Сделай иначе");
  });

  test("go back alone from the menu of a message, and the conversation stays", async ({ page, core }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await openActs(page, first(page));
    await act(page, "Вернуть файлы").click();
    const dialog = filesDialog(page);
    await expect(file(page, "src/limits-tabs.tsx")).toBeChecked();
    await dialog.getByRole("button", { name: "Вернуть 4 файла" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(messages(page)).toHaveCount(2);
    await expect(line(page, /^4 файла вернулись/)).toBeVisible();
    expect(core.sent("POST /api/chats/safari/before")[0]!.body).toMatchObject({ seq: core.events[0]!.seq, rest: true });
    // The way back is in the notice as well.
    await page.locator("[data-notices]").getByRole("button", { name: "Отменить" }).click();
    await expect(line(page, /^Возврат отменён/)).toBeVisible();
  });

  test("are not taken away under the hands of somebody who works with them", async ({ page, core }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await send(page, "Начинай");
    await expect(lanes(page, "Claude").last()).toContainText("Думает");
    await openActs(page, first(page));
    await act(page, "Вернуть файлы").click();
    const dialog = filesDialog(page);
    await expect(dialog.getByRole("status")).toContainText("ещё отвечают. Останови ответ");
    await dialog.getByRole("button", { name: "Остановить" }).click();
    await expect(dialog.getByRole("button", { name: "Вернуть 4 файла" })).toBeEnabled();
  });

  test("that cannot go back say why, and nobody is led to a button that does nothing", async ({ page, core }) => {
    core.before.lists.set("safari", { no: "never", files: [] });
    await page.goto(`${core.url}/chat/safari`);
    await change(page, first(page));
    await expect(form(page)).toContainText("Файлы останутся как есть.");
    await expect(form(page)).toContainText("Какими файлы были до этого сообщения, неизвестно.");
    await form(page).getByRole("button", { name: "С тех пор изменён 1 файл" }).click();
    await expect(form(page).getByRole("listitem").last()).toContainText("Команды могли изменить и другие файлы");
    await expect(form(page).getByRole("checkbox")).toHaveCount(0);
    await form(page).getByRole("button", { name: "Отмена" }).click();

    core.before.lists.set("safari", { no: "branch", files: [] });
    await openActs(page, first(page));
    await act(page, "Вернуть файлы").click();
    await expect(filesDialog(page)).toContainText("В папке теперь другая ветка.");
    await expect(filesDialog(page).getByRole("button", { name: /^Вернуть/ })).toHaveCount(0);
  });

  test("are read anew each time somebody asks, and what was shown does not change while it goes away", async ({ page, core }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    const ask = async () => {
      await openActs(page, first(page));
      await act(page, "Вернуть файлы").click();
    };
    await ask();
    const dialog = filesDialog(page);
    await file(page, "pnpm-lock.yaml").uncheck();
    const [before, after] = await dialog.evaluate(async (panel) => {
      const shown = panel.textContent;
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return [shown, panel.textContent];
    });
    expect(before).toContain("src/limits-tabs.tsx");
    expect(after).toBe(before);
    await expect(dialog).toHaveCount(0);
    // Meanwhile somebody has changed one of them.
    core.before.touch("safari", "src/limits-tabs.tsx");
    await ask();
    await expect(file(page, "pnpm-lock.yaml"), "nobody remembers why it was left out").toBeChecked();
    await expect(file(page, "src/limits-tabs.tsx")).not.toBeChecked();
    await expect(dialog.getByRole("button", { name: "Вернуть 3 файла" })).toBeEnabled();
  });

  test("wait until there is room on the disk again, and nothing is lost by a try", async ({ page, core }) => {
    layMany(core);
    const full = new Refusal("На диске этого Mac не осталось места, записать некуда.", 507, "no_room");
    core.before.trouble = full;
    await page.goto(`${core.url}/chat/safari`);
    await openActs(page, first(page));
    await act(page, "Вернуть файлы").click();
    const dialog = filesDialog(page);
    await expect(dialog).toContainText("не осталось места");
    await expect(dialog.getByRole("button", { name: /^Вернуть/ })).toHaveCount(0);
    core.before.trouble = undefined;
    await dialog.getByRole("button", { name: "Повторить" }).click();
    await expect(file(page, "src/limits-tabs.tsx")).toBeChecked();
    // It is full once more in the moment of the press.
    core.before.trouble = full;
    await dialog.getByRole("button", { name: "Вернуть 4 файла" }).click();
    await expect(dialog.getByRole("alert")).toContainText("не осталось места");
    await expect(file(page, "src/limits-tabs.tsx")).toBeChecked();
    core.before.trouble = undefined;
    await dialog.getByRole("button", { name: "Вернуть 4 файла" }).click();
    await expect(line(page, /^4 файла вернулись/)).toBeVisible();
  });

  test("go along when an older version goes on, and only then", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await change(page);
    await changeField(page).fill("Иначе");
    await sendButton(page).first().click();
    await expect(arrows(page, "Варианты сообщения")).toContainText("2 из 2");
    core.before.lay("safari", [{ name: "src/a.ts" }, { name: "src/b.ts", how: "goes" }]);
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Предыдущий вариант" }).click();
    await expect(wantsFilesOfWay(page)).not.toBeChecked();
    await wantsFilesOfWay(page).check();
    await expect(file(page, "src/b.ts")).toBeChecked();
    core.before.touch("safari", "src/a.ts");
    await send(page, "Продолжай");
    // Nothing is lost: the words are in the field, and the list is a new one.
    await expect(messageBox(page)).toHaveValue("Продолжай");
    await expect(page.locator("[data-notices]")).toContainText("Файлы успели измениться");
    await expect(file(page, "src/a.ts")).not.toBeChecked();
    await sendButton(page).click();
    await expect(line(page, /^1 файл вернулся/)).toBeVisible();
    await expect(wantsFilesOfWay(page)).toHaveCount(0);
    expect(core.sent("/messages").at(-1)!.body).toMatchObject({ text: "Продолжай", returns: { files: [{ name: "src/b.ts" }], rest: true } });
  });

  test("are not spoken of when nobody wants them to be remembered, and the switch is among the settings of chats", async ({ page, core }) => {
    await page.goto(`${core.url}/settings/chats#files`);
    const remember = page.getByRole("switch", { name: /^Помнить файлы перед каждым сообщением/ });
    await expect(remember).toBeChecked();
    const card = page.getByRole("group", { name: "Файлы до сообщений" });
    await expect(card).toContainText("Сейчас занимают 12,4 МБ");
    await card.getByRole("button", { name: "Стереть" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Стереть" }).click();
    await expect(card).toContainText("Пока ничего не сохранено");
    await expect(card.getByRole("button", { name: "Стереть" })).toBeDisabled();
    await remember.click();
    await expect(remember).toContainText("Новое не запоминается");
    expect(core.state.settings.filesBack).toBe(false);

    await page.goto(`${core.url}/chat/safari`);
    await openActs(page, first(page));
    await expect(act(page, "Вернуть файлы")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await change(page, first(page));
    await expect(form(page)).toContainText("Файлы останутся как есть.");
    await expect(form(page).getByRole("checkbox")).toHaveCount(0);
    expect(core.requests.filter(({ path }) => path.includes("/safari/before"))).toEqual([]);
  });
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("a list of files reads as well", async ({ page, core }) => {
    layMany(core);
    await page.goto(`${core.url}/chat/safari`);
    await change(page, first(page));
    await wantsFiles(page).check();
    const own = page.getByRole("form", { name: "Editing your message" });
    await expect(own).toContainText("src/tabs/highlight.css new, goes away");
    await expect(own).toContainText("Also changed by Codex. Only the edits of these answers go, the rest stays.");
    await expect(own).toContainText("3 more files changed without these answers and will stay as they are.");
    await expect(own.getByRole("button", { name: word("", "Put back 4 files and send") })).toBeEnabled();
  });
});
