import type { Page } from "@playwright/test";
import type { Repeat } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { expect, isWide, test } from "./setup.ts";
import { messageBox, messages, sendButton } from "./steps.ts";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Расписание" });
const row = (page: Page, chat: string) => page.locator(`[data-chat=${chat}]`).last();

/** One that is there already. */
function repeats(core: MockCore, chatId: string, more: Partial<Repeat> = {}) {
  const one: Repeat = {
    id: `repeat-${chatId}`,
    chatId,
    text: "Прогони тесты",
    to: [core.chat(chatId).members[0]!.id],
    rule: { kind: "every", minutes: 180 },
    on: true,
    next: new Date(Date.now() + 180 * 60_000).toISOString(),
    ...more,
  };
  core.state.repeats.push(one);
  return one;
}

test("a chat gets something to hear every working day, and shows it with a small clock", async ({ page, core, viewport }) => {
  await page.goto(isWide(viewport?.width) ? `${core.url}/chat/safari` : `${core.url}/chats`);
  await page.getByRole("button", { name: /^Действия: Подложка вкладки/ }).last().click();
  await page.getByRole("menuitem", { name: "Повторять" }).click();
  await expect(dialog(page)).toContainText("Подложка вкладки растягивается в Safari");
  const begin = dialog(page).getByRole("button", { name: "Повторять", exact: true });
  await expect(begin).toBeDisabled();
  await dialog(page).getByRole("textbox", { name: "Что говорить" }).fill("Прогони тесты");
  const whom = dialog(page).getByRole("group", { name: "Кому" });
  await whom.getByRole("button", { name: "Claude" }).click();
  await dialog(page).getByLabel("Время").fill("07:45");
  await expect(dialog(page).getByRole("status")).toHaveText(/^Скажет: .+ в 07:45$/);
  const days = dialog(page).getByRole("group", { name: "Дни" });
  await expect(days.getByRole("button", { pressed: true })).toHaveCount(5);
  await days.getByRole("button", { name: "Пятница" }).click();
  await begin.click();
  await expect(dialog(page)).toHaveCount(0);
  const codex = core.chat("safari").members[1]!.id;
  expect(core.sent("POST /api/repeats")[0]!.body).toEqual({
    chatId: "safari",
    text: "Прогони тесты",
    to: [codex],
    rule: { kind: "at", time: "07:45", days: [1, 2, 3, 4] },
    on: true,
  });
  await expect(row(page, "safari")).toContainText("Повторяется");

  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("button", { name: /^Повторяется: Пн, вт, ср, чт в 07:45\. Скажет: / })).toBeVisible();
  core.sayByClock(core.state.repeats[0]!.id);
  await expect(messages(page).last()).toContainText("Прогони тесты");
  await expect(messages(page).last()).toContainText("По расписанию");
});

test("what is written is repeated from the send button, and leaves the field for the schedule", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await messageBox(page).fill("Закончилась ли обработка?");
  await sendButton(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Повторять это" }).click();
  await expect(dialog(page).getByRole("textbox", { name: "Что говорить" })).toHaveValue("Закончилась ли обработка?");
  // There is only one to say it to.
  await expect(dialog(page).getByRole("group", { name: "Кому" })).toHaveCount(0);
  await dialog(page).getByRole("radio", { name: "Через промежуток" }).check();
  await dialog(page).getByRole("radio", { name: "Своё" }).check();
  const begin = dialog(page).getByRole("button", { name: "Повторять", exact: true });
  await dialog(page).getByLabel("Минут между повторами").fill("3");
  await expect(begin).toBeDisabled();
  await dialog(page).getByLabel("Минут между повторами").fill("45");
  await begin.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("");
  expect(core.state.repeats[0]!.rule).toEqual({ kind: "every", minutes: 45 });
  expect(core.sent("/messages")).toHaveLength(0);
});

test("the settings show everything that is repeated, switch it, and say why something is silent", async ({ page, core }) => {
  repeats(core, "video");
  repeats(core, "old", { text: "Собери список задач", rule: { kind: "at", time: "18:00", days: [5] } });
  await page.goto(`${core.url}/settings/clock`);
  const list = page.getByRole("list", { name: "Расписание" });
  const [video, old] = [list.getByRole("listitem").first(), list.getByRole("listitem").last()];
  await expect(video).toContainText("Каждые 3 часа, Загрузка видео обрывается на 90%");
  await expect(video).toContainText("Скажет: ");
  await expect(old).toContainText("По пятницам в 18:00");
  await expect(old).toContainText("Чат в архиве, оттуда ничего не говорится");
  await expect(old.getByRole("switch")).toBeDisabled();
  await expect(old.getByRole("switch")).not.toBeChecked();

  await video.getByRole("switch", { name: "Повторять: Прогони тесты" }).click();
  await expect(video).toContainText("Выключено");
  expect(core.state.repeats[0]).toMatchObject({ on: false, next: undefined });
  core.failures.push({ request: "PUT /api/repeats", how: "refuse", problem: "Хранилище занято." });
  await video.getByRole("switch").click();
  await expect(page.getByText("Расписание не сохранилось. Хранилище занято.")).toBeVisible();
  await expect(video.getByRole("switch")).not.toBeChecked();

  await video.getByRole("button", { name: "Изменить: Прогони тесты" }).click();
  await dialog(page).getByRole("radio", { name: "Час", exact: true }).check();
  await dialog(page).getByRole("button", { name: "Сохранить" }).click();
  await expect(video).toContainText("Каждый час");
  await video.getByRole("button", { name: "Изменить: Прогони тесты" }).click();
  await dialog(page).getByRole("button", { name: "Больше не повторять" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  expect(core.state.repeats.at(-1)).toMatchObject({ text: "Прогони тесты", rule: { kind: "every", minutes: 60 }, on: false });
});

test("a chat that repeats something leads to it, and an erased chat takes its schedule along", async ({ page, core }) => {
  repeats(core, "safari");
  repeats(core, "thrown", { text: "Напомни про письмо" });
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: /^Повторяется: Каждые 3 часа/ }).click();
  await expect(dialog(page).getByRole("textbox", { name: "Что говорить" })).toHaveValue("Прогони тесты");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  await page.goto(`${core.url}/settings/clock`);
  const list = page.getByRole("list", { name: "Расписание" });
  await expect(list).toContainText("Чат в корзине, оттуда ничего не говорится");
  const gone = core.chat("thrown");
  core.state.chats = core.state.chats.filter((chat) => chat !== gone);
  core.push({ type: "chat_gone", id: "thrown" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
});
