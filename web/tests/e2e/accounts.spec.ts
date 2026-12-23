import type { Page } from "@playwright/test";
import { later } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

test("signing in: open the page, paste its code, done", async ({ page, core }) => {
  core.setAccount("claude/Работа", { status: "signed_out", limits: [] });
  await page.goto(`${core.url}/accounts`);
  await card(page, "Claude Работа").getByRole("button", { name: "Войти" }).click();
  const dialog = page.getByRole("dialog", { name: "Вход: Claude Работа" });
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();

  // Which account it will be is said before the link is there to be opened.
  await expect(dialog.getByText("Подключится тот аккаунт, в который ты вошёл на странице по ссылке.")).toBeVisible();

  const { id } = core.logins[0]!;
  core.setLogin(id, { step: "open_link", url: "https://claude.ai/oauth/authorize?x=1", wantsCode: true });
  const link = dialog.getByRole("link", { name: "Открыть страницу" });
  await expect(link).toHaveAttribute("href", "https://claude.ai/oauth/authorize?x=1");
  await expect(link).toHaveAttribute("target", "_blank");
  await dialog.getByLabel("Код со страницы").fill("  abc#123 ");
  await dialog.getByRole("button", { name: "Подтвердить" }).click();
  await expect(dialog.getByText("Проверяю код")).toBeVisible();
  expect(core.sent(`POST /api/logins/${id}/code`)[0]!.body).toEqual({ code: "abc#123" });

  core.setAccount("claude/Работа", { status: "ready", email: "work@example.com" });
  core.setLogin(id, { step: "done" });
  await expect(dialog.getByText("Вход выполнен")).toBeVisible();
  await expect(dialog.getByText("Подключён аккаунт work@example.com.")).toBeVisible();
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card(page, "Claude Работа").getByText("Готова")).toBeVisible();
});

test("signing in with a shown code goes on after the page was closed by the phone", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await card(page, "Codex Вторая").getByRole("button", { name: "Войти" }).click();
  await expect.poll(() => core.logins.length).toBe(1);
  const { id } = core.logins[0]!;
  core.setLogin(id, { step: "show_code", url: "https://auth.openai.com/device", userCode: "QK7D-M2WX" });
  await expect(page.getByText("QK7D-M2WX")).toBeVisible();

  await page.reload();
  const dialog = page.getByRole("dialog", { name: "Вход: Codex Вторая" });
  await expect(dialog.getByText("QK7D-M2WX")).toBeVisible();
  expect(core.sent("/login")).toHaveLength(1);

  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await card(page, "Codex Вторая").getByRole("button", { name: "Продолжить вход" }).click();
  await expect(page.getByText("QK7D-M2WX")).toBeVisible();
  expect(core.logins.map((login) => login.id)).toEqual([id]);

  await page.getByRole("button", { name: "Отменить вход" }).click();
  await expect(card(page, "Codex Вторая").getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect.poll(() => core.logins.length).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(core.sent("POST /api/accounts")).toHaveLength(1);
});

test("the same account connected twice is noticed, and another one can be taken instead", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await card(page, "Codex Вторая").getByRole("button", { name: "Войти" }).click();
  const dialog = page.getByRole("dialog", { name: "Вход: Codex Вторая" });
  await expect.poll(() => core.logins.length).toBe(1);
  const first = core.logins[0]!.id;
  // The browser has signed in with the account it remembers.
  core.setAccount("codex/Вторая", { status: "ready", email: "Me@example.com" });
  core.setLogin(first, { step: "done" });
  await expect(dialog.getByText("Это тот же аккаунт, что у подписки «Основная».")).toBeVisible();

  // The press is seen at once, however long the Mac takes to answer.
  const letGo = core.hold("/login");
  await dialog.getByRole("button", { name: "Войти другим аккаунтом" }).click();
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();
  letGo();
  await expect.poll(() => core.logins.length).toBe(1);
  const second = core.logins[0]!.id;
  expect(second).not.toBe(first);
  core.setLogin(second, { step: "show_code", url: "https://auth.openai.com/device", userCode: "QK7D-M2WX" });
  await expect(dialog.getByText("QK7D-M2WX")).toBeVisible();
  core.setLogin(second, { step: "done" });
  // Still the same one. This time it is meant.
  await dialog.getByRole("button", { name: "Оставить так" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card(page, "Codex Вторая")).toContainText("Тот же аккаунт, что у «Основная». Лимиты общие.");
  await expect(card(page, "Codex Основная")).toContainText("Тот же аккаунт, что у «Вторая». Лимиты общие.");
  // Another program with the same address is another account.
  await expect(card(page, "Claude Основная")).not.toContainText("Лимиты общие");
  core.setAccount("codex/Вторая", { email: "study@example.com" });
  await expect(page.getByText("Лимиты общие")).toHaveCount(0);
});

test("a sign-in called off on another device goes away here too", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await card(page, "Codex Вторая").getByRole("button", { name: "Войти" }).click();
  await expect.poll(() => core.logins.length).toBe(1);
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(card(page, "Codex Вторая").getByRole("button", { name: "Продолжить вход" })).toBeVisible();
  const { id } = core.logins[0]!;
  core.logins = [];
  core.push({ type: "login_gone", id });
  await expect(card(page, "Codex Вторая").getByRole("button", { name: "Войти", exact: true })).toBeVisible();
});

test("a sign-in that failed says why and can be tried again", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await card(page, "Codex Вторая").getByRole("button", { name: "Войти" }).click();
  await expect.poll(() => core.logins.length).toBe(1);
  core.setLogin(core.logins[0]!.id, { step: "failed", problem: "Время на вход вышло. Начни ещё раз" });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Войти не получилось")).toBeVisible();
  await expect(dialog.getByText("Время на вход вышло. Начни ещё раз")).toBeVisible();
  await dialog.getByRole("button", { name: "Попробовать ещё раз" }).click();
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();
  expect(core.sent("/login")).toHaveLength(2);
});

test("another account is added by name and signs in at once", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  await page.getByRole("button", { name: "Добавить аккаунт Claude" }).click();
  const name = page.getByLabel("Как его назвать");
  await expect(name).toBeFocused();
  await name.fill("работа");
  await page.getByRole("button", { name: "Добавить и войти" }).click();
  await expect(page.getByText("Такое название уже есть")).toBeVisible();
  await name.fill("Учёба");
  await page.getByRole("button", { name: "Добавить и войти" }).click();
  await expect(page.getByRole("dialog", { name: "Вход: Claude Учёба" })).toBeVisible();
  expect(core.sent("POST /api/accounts")[0]!.body).toEqual({ provider: "claude", name: "Учёба" });
  await expect.poll(() => core.logins[0]?.accountId).toBe("claude/Учёба");
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card(page, "Claude Учёба")).toBeVisible();
});

test("removing an account asks first and says what goes and what stays", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  const remove = card(page, "Claude Работа").getByRole("button", { name: "Удалить Работа" });
  await remove.click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить «Работа»?" });
  await expect(confirm).toContainText("Сами чаты останутся");
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(core.sent("DELETE /api/accounts")).toHaveLength(0);

  await remove.click();
  core.failures.push({ request: "DELETE /api/accounts", how: "refuse", problem: "На ней сейчас отвечает агент" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("На ней сейчас отвечает агент")).toBeVisible();
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(card(page, "Claude Работа")).toHaveCount(0);
  expect(core.sent("DELETE /api/accounts")[1]!.path).toBe("/api/accounts/claude%2F%D0%A0%D0%B0%D0%B1%D0%BE%D1%82%D0%B0");

  // The Mac's own ones stay.
  await expect(page.getByRole("button", { name: "Удалить Основная" })).toHaveCount(0);
});

test("the end of a sign-in is announced from seven days before", async ({ page, core }) => {
  core.setAccount("claude/own", { signInEnds: later(8 * 86_400_000) });
  await page.goto(`${core.url}/accounts`);
  await expect(card(page, "Claude Работа")).toContainText(/Вход закончится через 5 дн/);
  await expect(card(page, "Claude Работа").getByRole("button", { name: "Продлить вход" })).toBeVisible();
  await expect(card(page, "Claude Основная")).not.toContainText("Вход закончится");
  core.setAccount("claude/own", { signInEnds: later(6 * 86_400_000) });
  await expect(card(page, "Claude Основная")).toContainText(/Вход закончится через (6 дн|5 дн 23 ч)/);
});

test("every state of an account says what to do", async ({ page, core }) => {
  core.setAccount("claude/own", { status: "checking" });
  core.setAccount("codex/own", { status: "problem", problem: "Codex не ответил за 40 секунд" });
  core.setAccount("antigravity/own", { status: "not_installed", limits: [], email: undefined });
  await page.goto(`${core.url}/accounts`);
  await expect(card(page, "Claude Основная").getByRole("button", { name: "Проверяю" })).toBeDisabled();
  await expect(card(page, "Codex Основная")).toContainText("Codex не ответил за 40 секунд");
  await expect(card(page, "Antigravity Основная")).toContainText("Поставь программу Antigravity на Mac");
  await expect(page.getByText("Второй аккаунт добавить нельзя")).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить аккаунт Antigravity" })).toHaveCount(0);
  await card(page, "Codex Основная").getByRole("button", { name: "Проверить: Основная" }).click();
  await expect.poll(() => core.sent("POST /api/accounts/codex%2Fown/refresh").length).toBe(1);
});

test("limits in the sidebar open on the fullest account, and the choice of a tab moves nothing", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "a phone shows limits on the page of subscriptions");
  await page.goto(`${core.url}/chat/safari`);
  const panel = page.getByRole("region", { name: "Лимиты подписок" });
  await expect(panel.getByRole("tab")).toHaveCount(4);
  await expect(panel.getByRole("tab").first()).toHaveAccessibleName("Claude Работа, 93%");
  await expect(panel.getByRole("tab", { selected: true })).toHaveAccessibleName("Claude Работа, 93%");
  await expect(panel).toContainText(/5 часов93%сброс через 4[78] мин/);

  const before = await boxOf(panel);
  const own = panel.getByRole("tab", { name: "Claude Основная" });
  await own.click();
  await expect(panel).toContainText("Max 20x");
  expect(await boxOf(panel)).toEqual(before);
  // The ground of the chosen tab is no larger than the tab: in the old tool it stretched over the page.
  expect((await boxOf(own)).height).toBeLessThan(50);
  await own.press("ArrowRight");
  await expect(panel.getByRole("tab", { selected: true })).toHaveAccessibleName("Codex Основная, 34%");
});
