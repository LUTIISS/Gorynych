import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { type Browser, devices, type Page } from "@playwright/test";
import { finishButton, microphone, pretend } from "../e2e/voice-steps.ts";
import { pretendOthers } from "../mock/others.ts";
import { type Desk, expect, test } from "./desk.ts";
import { linkForPhone } from "./steps.ts";

const HEADERS = { "x-gorynych": "1" };

/** A phone far away. Chrome makes real keys for it, with a face that is always recognized. */
async function phone(browser: Browser): Promise<Page> {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 15"];
  const context = await browser.newContext({ ...iphone, ignoreHTTPSErrors: true, locale: "ru-RU" });
  await pretendOthers(context);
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
  await far.goto(new URL("/settings/devices", link).href);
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

  await page.goto(`${desk.url}/settings/devices`);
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
  // The other words when the Mac that runs this test is on its battery: then it has most likely fallen asleep.
  await expect(far.getByRole("heading", { name: /^(Дорога до Mac обрывается сразу|Mac, скорее всего, спит)$/ })).toBeVisible({ timeout: 12_000 });
  // The way is opened again by itself.
  await desk.start();
  await expect(far.getByRole("link", { name: /привет/ })).toBeVisible({ timeout: 30_000 });
  await far.context().close();
});

test("a site that runs on the Mac opens on a phone, live, and has nothing to do with the page of Gorynych", async ({ page, desk, browser }) => {
  test.skip(process.platform !== "darwin", "only macOS tells which program has a port");
  const site = spawn(process.execPath, [fileURLToPath(new URL("site.mjs", import.meta.url))], { cwd: desk.project, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const [said] = (await once(site.stdout, "data")) as [Buffer];
    const place = `localhost:${said.toString().trim()}`;
    const link = await linkForPhone(page, desk);
    const service = new URL(link).origin;
    const far = await phone(browser);
    await comeIn(far, link);
    await far.goto(new URL(await beginOnMac(page, desk, `Витрина на http://${place}/?service=${service}`), link).href);
    const opening = far.waitForEvent("popup");
    await far.getByRole("article", { name: "Ответ: Claude", exact: true }).getByRole("link").click();
    const shown = await opening;
    await expect(shown.getByRole("heading", { name: "Витрина" })).toBeVisible();
    await expect(shown).toHaveURL(`https://localhost:8443/?service=${service}`);
    await expect(shown.locator("#live")).toHaveText("живая");
    await expect(shown.locator("#cookies")).toHaveText("theme=dark");
    // Its server takes the phone for a browser of the Mac, and hears of no cookie of ours.
    await expect(shown.locator("#heard")).toHaveText(new RegExp(`^${place} +theme=dark$`));
    await expect(shown.locator("#asked")).toHaveText(/^нет, (нет|opaque), нет$/);
    expect(await shown.evaluate(() => window.opener)).toBeNull();

    // What it has put beside our cookie shuts nobody out.
    await far.reload();
    await expect(far.getByRole("article", { name: "Ответ: Claude", exact: true })).toBeVisible();
    const cookies = (await far.context().cookies()).map(({ name }) => name).sort();
    expect(cookies).toEqual(["__Host-gorynych", "__Host-gorynych-site", "gorynych", "theme"]);

    await page.goto(`${desk.url}/settings/devices`);
    await page.getByRole("button", { name: "Отключить iPhone" }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
    await expect(far.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
    await shown.reload();
    await expect(shown.getByRole("heading", { name: "Этот сайт открывается из Горыныча" })).toBeVisible();
    await far.context().close();
  } finally {
    site.kill();
  }
});

test("a site that takes all it can takes nothing from our page, and the next site opens after it", async ({ page, desk, browser }) => {
  test.skip(process.platform !== "darwin", "only macOS tells which program has a port");
  const site = spawn(process.execPath, [fileURLToPath(new URL("site.mjs", import.meta.url))], { cwd: desk.project, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const [said] = (await once(site.stdout, "data")) as [Buffer];
    const place = `localhost:${said.toString().trim()}`;
    const link = await linkForPhone(page, desk);
    const far = await phone(browser);
    await comeIn(far, link);
    await far.goto(new URL(await beginOnMac(page, desk, `Витрина на http://${place}/?greedy`), link).href);
    const answer = far.getByRole("article", { name: "Ответ: Claude", exact: true });
    // The second time a worker of the first would answer, and it would have the ticket.
    for (const _ of [1, 2]) {
      const opening = far.waitForEvent("popup");
      await answer.getByRole("link").click();
      const shown = await opening;
      await expect(shown.getByRole("heading", { name: "Витрина", exact: true })).toBeVisible();
      await expect(shown.locator("#asked")).not.toBeEmpty();
      await expect(shown.locator("#cookies")).toContainText("city=Москва");
      await shown.close();
    }
    const isKept = () => far.evaluate(async () => (await (await caches.open("gorynych-way")).match("/mine")) !== undefined);
    await far.evaluate(async () => (await caches.open("gorynych-way")).put("/mine", new Response("")));
    await far.reload();
    await expect(answer).toBeVisible();
    expect(await isKept()).toBe(true);
    const cookies = (await far.context().cookies()).map(({ name }) => name).sort();
    expect(cookies).toEqual(["__Host-gorynych", "__Host-gorynych-site", "city", "gorynych", "gorynych", "theme"]);
    await far.context().close();
  } finally {
    site.kill();
  }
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

test("what is said into a phone far away goes over in a quarter of its size, and is written down word by word", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await pretend(far, { volume: 0.25, says: [11, 12, 13, 14, 15, 16, 17] });
  await comeIn(far, link);
  await far.goto(new URL(await beginOnMac(page, desk, "который раз"), link).href);
  let [bytes, samples] = [0, 0];
  far.on("requestfinished", async (request) => {
    if (!request.url().includes("/api/voice/") || !request.url().includes("at=")) return;
    bytes += request.postDataBuffer()?.length ?? 0;
    samples = Math.max(samples, ((await (await request.response())!.json()) as { have: number }).have);
  });
  await microphone(far).click();
  await expect(far.locator("[data-understood]")).toContainText("16 17.", { timeout: 30_000 });
  await finishButton(far).click();
  await expect(far.getByRole("textbox", { name: "Сообщение" })).toHaveValue("11 12 13 14 15. 16 17.");
  // Three seconds at least, and as they are each sample has two bytes.
  await expect.poll(() => samples).toBeGreaterThan(40_000);
  expect(bytes / samples).toBeLessThan(0.6);
});
