import { type Browser, devices, type Page } from "@playwright/test";
import { type Desk, expect, test } from "./desk.ts";

const HEADERS = { "x-gorynych": "1" };

/** Opens the way on the Mac, as the person does it, up to the code for the camera. Gives what the code says. */
async function linkForPhone(page: Page, desk: Desk): Promise<string> {
  await page.goto(desk.link());
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page).toHaveURL(`${desk.url}/`);
  await page.goto(`${desk.url}/devices`);
  const way = page.getByRole("region", { name: /Доступ снаружи/ });
  await way.getByRole("button", { name: "Включить" }).click();
  await way.getByRole("button", { name: "Подключить iPhone" }).click();
  const code = page.getByRole("dialog").getByText(/^https:\/\/\S+#/);
  await expect(page.getByRole("img", { name: /QR-код/ })).toBeVisible();
  return code.innerText();
}

/** A phone far away. Chrome makes real keys for it, with a face that is always recognized. */
async function phone(browser: Browser): Promise<Page> {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 15"];
  const context = await browser.newContext({ ...iphone, ignoreHTTPSErrors: true, locale: "ru-RU" });
  const page = await context.newPage();
  const tools = await context.newCDPSession(page);
  await tools.send("WebAuthn.enable");
  await tools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return page;
}

const confirm = (page: Page) => page.getByRole("button", { name: "Подтвердить с Face ID" });

/** From the link to the chats. */
async function comeIn(far: Page, link: string) {
  await far.goto(link);
  await expect(far.getByLabel("Название")).toHaveValue("iPhone");
  await far.getByRole("button", { name: "Подключить" }).click();
  await expect(far.getByRole("heading", { name: "Осталось подтвердить, что это ты" })).toBeVisible();
  await confirm(far).click();
  await expect(far.getByRole("heading", { name: "Поставь Горыныча на экран «Домой»" })).toBeVisible();
  await far.getByRole("button", { name: "Пока открыть здесь" }).click();
  await expect(far.getByRole("navigation", { name: "Разделы" })).toBeVisible();
}

/** Begins a chat on the Mac without its page. Gives the address of the chat. */
async function beginOnMac(page: Page, desk: Desk, text: string): Promise<string> {
  const post = async (path: string, data: object) =>
    (await (await page.request.post(desk.url + path, { data, headers: HEADERS })).json()) as { id: string };
  const project = await post("/api/projects", { path: desk.project });
  const members = [{ accountId: "claude/own", mode: "auto" }];
  const chat = await post("/api/chats", { key: crypto.randomUUID(), projectId: project.id, members, text });
  return `/chat/${chat.id}`;
}

test.skip(({ browserName }) => browserName !== "chromium", "only Chrome can pretend to have a face");

test("a phone far away comes in by the link and its face, and hears and says the same as the Mac", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await comeIn(far, link);
  await expect(page.getByRole("dialog")).toContainText("iPhone");

  const chat = await beginOnMac(page, desk, "который раз");
  await far.getByRole("link", { name: /который раз/ }).click();
  await expect(far).toHaveURL(new RegExp(`${chat}$`));
  const answers = (where: Page) => where.getByRole("article", { name: "Ответ: Claude", exact: true });
  await expect(answers(far).last()).toContainText("раз 1");
  await far.getByRole("textbox", { name: "Сообщение" }).fill("который раз");
  await far.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(answers(far).last()).toContainText("раз 2");
  await page.goto(desk.url + chat);
  await expect(answers(page).last()).toContainText("раз 2");

  // The link was good for one device.
  const again = await far.request.post(`${link.split("/connect")[0]}/api/pair`, {
    data: { code: link.split("#")[1], name: "Чужой" },
    headers: HEADERS,
  });
  expect(again.status()).toBe(410);
  await far.context().close();
});

test("after an hour the phone asks for the face, and what lets somebody new in asks for it once more", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await comeIn(far, link);
  await beginOnMac(page, desk, "привет");
  desk.later(61);
  const state = async () => (await far.request.get(`${link.split("/connect")[0]}/api/state`)).status();
  expect(await state()).toBe(401);
  // The page asks by itself, and the face is there at once.
  await far.reload();
  await expect(far.getByRole("link", { name: /привет/ })).toBeVisible();
  await expect(far.getByRole("dialog")).toHaveCount(0);

  desk.later(6);
  await far.goto(new URL("/devices", link).href);
  await far.getByRole("button", { name: "Подключить устройство" }).click();
  await expect(far.getByRole("img", { name: /QR-код/ })).toBeVisible();
  await far.context().close();
});

test("the key alone opens the door again, until the Mac has forgotten it", async ({ page, desk, browser }) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await comeIn(far, link);
  await beginOnMac(page, desk, "привет");
  // As on the Home Screen, where the page begins without the cookie of Safari.
  await far.context().clearCookies();
  await far.goto(new URL("/", link).href);
  await expect(far.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
  await confirm(far).click();
  await expect(far.getByRole("link", { name: /привет/ })).toBeVisible();

  await page.goto(`${desk.url}/devices`);
  await page.getByRole("button", { name: "Отключить iPhone" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(far.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
  await confirm(far).click();
  await expect(far.getByRole("alert")).toContainText("Этот ключ больше не подходит");
  await far.context().close();
});

test("while the Mac is away the phone opens a page of ours that says so, and goes on when it is back", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await comeIn(far, link);
  await beginOnMac(page, desk, "привет");
  await expect(far.getByRole("link", { name: /привет/ })).toBeVisible();
  // The page is kept once the service worker is at work.
  await far.waitForFunction(async () => (await (await caches.open("gorynych-page")).match("/")) !== undefined);
  await desk.stop();
  await far.reload();
  await expect(far.getByText("Mac не отвечает")).toBeVisible();
  // The way is opened again by itself.
  await desk.start();
  await expect(far.getByRole("link", { name: /привет/ })).toBeVisible({ timeout: 30_000 });
  await far.context().close();
});

test("the very first opening from the Home Screen heals by itself when the way breaks after its first words", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  // No script of the page comes through any more, except to the service worker, which its first words then call.
  await far.route(/\/assets\/index-.+\.js$/, (route) => route.abort());
  await far.goto(new URL("/", link).href);
  await expect(far.getByText("Mac отвечает медленно. Горыныч откроется сам.")).toBeVisible();
  await expect(far.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible({ timeout: 20_000 });
  await far.context().close();
});

test("strangers outside get the page and nothing else", async ({ page, desk, browser }) => {
  const link = await linkForPhone(page, desk);
  const address = link.split("/connect")[0]!;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  for (const path of ["/api/state", "/api/stream", "/api/folders", "/api/devices", "/api/outside", "/api/app"]) {
    expect((await context.request.get(address + path)).status(), path).toBe(401);
  }
  // Under the name of this Mac the door outside does not open either.
  const other = await context.request.get(`${address}/api/hello`, { headers: { host: "gorynych.localhost:8800" } });
  expect(other.status()).toBe(421);
  await context.close();
});
