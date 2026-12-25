import { expect, test } from "./setup.ts";

const CODE = "a1b2c3d4e5f6a7b8";

test.beforeEach(async ({ context, core }) => {
  await context.clearCookies();
  core.codes.add(CODE);
});

test("a link connects the device, and its code does not stay in the address", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/connect#${CODE}`);
  const name = page.getByLabel("Название");
  // On GitHub the desktop is a Linux.
  await expect(name).toHaveValue(isMobile ? "iPhone" : /^(Mac|Компьютер с Linux)$/);
  await name.fill("Телефон в кармане");
  await page.getByRole("button", { name: "Подключить" }).click();

  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/");
  expect(core.sent("POST /api/pair")[0]!.body).toEqual({ code: CODE, name: "Телефон в кармане" });
  expect(core.devices.at(-1)!.name).toBe("Телефон в кармане");

  await page.goBack().catch(() => null);
  expect(page.url()).not.toContain(CODE);
});

test("a used link says so and offers another way in", async ({ page, core }) => {
  core.codes.clear();
  await page.goto(`${core.url}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByRole("heading", { name: "Ссылка не сработала" })).toBeVisible();
  await expect(page.getByText("Ссылка уже использована или устарела")).toBeVisible();
  expect(page.url()).not.toContain(CODE);
  await page.getByRole("link", { name: "Вставить другую ссылку" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
});

test("a broken line does not spend the link: the same one works a moment later", async ({ page, core }) => {
  core.failures.push({ request: "POST /api/pair", how: "drop" });
  await page.goto(`${core.url}/connect#${CODE}`);
  const go = page.getByRole("button", { name: "Подключить" });
  await go.click();
  await expect(page.getByText("Нет связи с Mac.")).toBeVisible();
  await go.click();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
});

test("a stranger is told to open the link from the Mac, and may paste it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
  await expect(page.getByText("пункт меню «Открыть в браузере» или раздел настроек «Телефон и доступ»")).toBeVisible();
  await expect(page.getByText("Подложка вкладки")).toHaveCount(0);

  const field = page.getByLabel("Или вставь ссылку сюда");
  await field.fill("привет");
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.getByText("Это не похоже на ссылку подключения")).toBeVisible();

  await field.fill(`${core.url}/connect#${CODE}`);
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
});

test("a connected device keeps the link for another one", async ({ page, context, core }) => {
  await context.addCookies([core.cookie]);
  await page.goto(`${core.url}/connect#${CODE}`);
  await expect(page.getByRole("heading", { name: "Это устройство уже подключено" })).toBeVisible();
  await page.getByRole("button", { name: "К чатам" }).click();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
  expect(core.sent("POST /api/pair")).toHaveLength(0);
});

test("a device that was cut off shows nothing more of the chats", async ({ page, context, core }) => {
  await context.addCookies([core.cookie]);
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
  core.devices = [];
  core.dropStreams();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
  await expect(page.getByText("Берём вариант Claude")).toHaveCount(0);
});
