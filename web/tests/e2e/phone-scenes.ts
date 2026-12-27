import type { BrowserContext, Page } from "@playwright/test";
import type { Miss, Near, Outside, Pause, Trial } from "../../src/api/types.ts";
import type { Authenticator } from "../mock/authenticator.ts";
import { AT_HOME, type MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { type Others, pretendOthers } from "../mock/others.ts";
import { confirm, install, letIn } from "./face-steps.ts";
import { type News, pretendNews } from "./news-steps.ts";
import { expect } from "./setup.ts";

interface Stage {
  page: Page;
  context: BrowserContext;
  core: MockCore;
  phone: Authenticator;
}

export interface PhoneScene {
  name: string;
  /** Only Safari on an iPhone or an iPad gets there. */
  onlyTouch?: boolean;
  go(stage: Stage): Promise<void>;
}

const CODE = "a1b2c3d4e5f6a7b8";
const password = () => word("зелёный чайник поёт", "a green kettle sings");

/** A computer of somebody else, right after the password. */
async function knocking({ page, core }: Stage) {
  core.entrance.set(password());
  await page.goto(core.phoneUrl);
  await page.getByLabel(word("Пароль", "Password"), { exact: true }).fill(password());
  await page.getByRole("button", { name: word("Войти", "Come in"), exact: true }).click();
  await expect(page.getByText(word("Число 47", "Number 47"))).toBeAttached();
}
const ADDRESS = "https://gorynych.tail1a2b3c.ts.net";
const heading = (page: Page, name: string) => page.getByRole("heading", { name });

async function pair({ page, core }: Stage) {
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: word("Подключить", "Connect") }).click();
  await expect(heading(page, word("Осталось подтвердить, что это ты", "One thing is left: confirm that it is you"))).toBeVisible();
}

/** Connected, and nobody has looked at it for an hour. */
async function locked({ page, context, core, phone }: Stage) {
  phone.mood = "NotAllowedError";
  await letIn(context, core, phone);
  core.pass(70);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(page.getByRole("dialog", { name: word("Это ты?", "Is that you?") })).toBeVisible();
}

async function asApp({ page, context, core, phone }: Stage, path: string, news: Partial<News> = {}) {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, news);
  await page.goto(core.phoneUrl + path);
}

/** What a day on a Mac looks like that has too much to do. */
export function somePauses(): Pause[] {
  const pause = (minutesAgo: number, seconds: number, why: Pause["why"], load: number): Pause => {
    const from = Date.now() - minutesAgo * 60_000;
    return { from: new Date(from).toISOString(), to: new Date(from + seconds * 1000).toISOString(), why, load };
  };
  return [pause(700, 420 * 60, "asleep", 3), pause(215, 17, "closed", 0), pause(130, 66, "memory", 102), pause(84, 21, "line", 40), pause(40, 71, "memory", 132), pause(9, 12, "memory", 95)];
}

/** Three times on the same day: the phone, the Mac, and nobody knows. */
function someMisses(): Miss[] {
  const miss = (minutesAgo: number, seconds: number, why: Miss["why"], how?: Miss["how"]): Miss => {
    const from = Date.now() - minutesAgo * 60_000;
    return { from: new Date(from).toISOString(), to: new Date(from + seconds * 1000).toISOString(), why, how, name: "iPhone" };
  };
  return [miss(700, 90, "silent", "silent"), miss(131, 70, "silent", "silent"), miss(63, 1021, "refused", "refused")];
}

/** `before`: what lies there before the page asks. */
const way = (name: string, outside: Outside, act?: (stage: Stage) => Promise<unknown>, before?: (core: MockCore) => unknown): PhoneScene => ({
  name: `outside-${name}`,
  async go(stage) {
    stage.core.outside = outside;
    before?.(stage.core);
    await stage.page.goto(`${stage.core.url}/settings/devices`);
    await expect(stage.page.getByRole("region", { name: word(/Доступ снаружи/, /Access from anywhere/) })).toBeVisible();
    await act?.(stage);
  },
});

const tryIt = ({ page }: Stage) => page.getByRole("button", { name: word("Проверить дорогу", "Try the way") }).click();

/** The Mac has tried the way itself, and this came of it. The title is a question, because its language is known only when the scene is played. */
const tried = (name: string, title: () => string, trial: Partial<Trial>): PhoneScene =>
  way(
    `tried-${name}`,
    { step: "open", address: ADDRESS, until: "2027-06-22T09:00:00Z" },
    async (stage) => {
      await tryIt(stage);
      await expect(stage.page.getByRole("status").filter({ hasText: title() })).toBeVisible();
    },
    (core) => Object.assign(core.trial, trial),
  );

/** The way through the network at home, on the Mac. */
const near = (name: string, now: Near, act?: (stage: Stage) => Promise<unknown>): PhoneScene => ({
  name: `near-${name}`,
  async go(stage) {
    // The window of the app has AirDrop at hand.
    stage.core.app = { atLogin: true };
    stage.core.near = now;
    await stage.page.goto(`${stage.core.url}/settings/devices`);
    await expect(atHome(stage.page)).toBeVisible();
    await act?.(stage);
  },
});

const atHome = (page: Page) => page.getByRole("region", { name: word(/В домашней сети/, /In your home network/) });

const link = (name: string, outside: Outside, act: (stage: Stage) => Promise<unknown>, isFirst = false): PhoneScene => ({
  name: `link-${name}`,
  async go(stage) {
    stage.core.outside = outside;
    stage.core.isFirstPhone = isFirst;
    await stage.page.goto(`${stage.core.url}/settings/devices?open=device-link`);
    await act(stage);
  },
});

/** The page lies on the phone as a whole, so that it opens without the Mac. */
export const isKept = (page: Page) =>
  expect.poll(() => page.evaluate(async () => (await (await caches.open("gorynych-page")).match("/")) !== undefined)).toBe(true);

/**
 * A phone has a disk. The browser of a test keeps everything in its memory, and there the engine of Safari forgets what a page has kept as
 * soon as nobody has it open. So somebody has.
 */
export async function pretendDisk(page: Page, core: MockCore) {
  const other = await page.context().newPage();
  await other.goto(`${core.phoneUrl}/sw.js`);
  await other.evaluate(async () => Object.assign(globalThis, { held: [await caches.open("gorynych-way"), await caches.open("gorynych-wish")] }));
}

/** A phone that knows the Mac and does not get through to it any more. `how` breaks the way. */
const lost = (name: string, title: () => string, how: (stage: Stage) => unknown, there?: Others): PhoneScene => ({
  name: `lost-${name}`,
  async go(stage) {
    const { page, context, core, phone } = stage;
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/`);
    await isKept(page);
    await pretendOthers(context, there);
    await how(stage);
    await page.goto(`${core.phoneUrl}/`);
    await expect(heading(page, title())).toBeVisible({ timeout: 15_000 });
    // Until everybody has answered it says so.
    await expect(page.getByText(word("Смотрю, где обрывается", "Looking for the place"))).toHaveCount(0);
  },
});

/** Every state of both ways in, on the Mac and on the phone. */
export const phoneScenes: PhoneScene[] = [
  near("off", { near: "off" }, ({ page }) => atHome(page).getByText(word("Как это устроено", "How it works")).click()),
  near("open", { ...AT_HOME, came: new Date(Date.now() - 180_000).toISOString() }, ({ page }) =>
    page.getByRole("button", { name: word("Показать код для камеры", "Show a code for the camera") }).click(),
  ),
  near("elsewhere", { near: "elsewhere" }),
  near("offline", { near: "offline" }),
  near("broken", { near: "broken", problem: "listen tcp4 192.168.1.20:8850: bind: address already in use" }),
  way("off", { step: "off" }, ({ page }) => page.getByText(word("Как это устроено", "How it works")).first().click()),
  way("starting", { step: "starting" }),
  way("sign-in", { step: "sign_in", url: "https://login.tailscale.com/a/1a2b" }),
  way("allow", { step: "allow", url: "https://login.tailscale.com/f/funnel" }),
  way("approve", { step: "approve", url: "https://login.tailscale.com/admin/machines" }),
  way("opening", { step: "opening", address: ADDRESS }),
  way("opening-name", { step: "opening", address: ADDRESS, why: "name", problem: "no such host" }),
  way("opening-relay", { step: "opening", address: ADDRESS, why: "relay", problem: "Tailscale could not connect to the 'Helsinki' relay server." }),
  way("opening-certificate", { step: "opening", address: ADDRESS, why: "certificate", problem: "429 urn:ietf:params:acme:error:rateLimited" }),
  way("open", { step: "open", address: ADDRESS }),
  way("pauses", { step: "open", address: ADDRESS }, ({ page }) => page.getByText(word("Когда именно", "When exactly")).click(), (core) => {
    core.pauses.pauses = somePauses();
  }),
  way(
    "both-sides",
    { step: "open", address: ADDRESS },
    ({ page }) => page.getByText(word("Ещё 1 за сутки", "1 more in the last day")).click(),
    (core) => {
      core.pauses = { since: new Date(Date.now() - 6 * 3_600_000).toISOString(), pauses: somePauses().slice(1) };
      core.misses = someMisses();
    },
  ),
  way("ends-soon", { step: "open", address: ADDRESS, until: new Date(Date.now() + 9 * 86_400_000).toISOString() }, ({ page }) =>
    expect(page.getByText(word("Вход в Tailscale закончится", "The sign-in to Tailscale ends"))).toBeVisible(),
  ),
  way(
    "trying",
    { step: "open", address: ADDRESS },
    async (stage) => {
      await tryIt(stage);
      await expect(stage.page.getByRole("status").filter({ hasText: word("Проверяю дорогу", "Trying the way") })).toBeVisible();
    },
    (core) => core.hold("/api/outside/try"),
  ),
  tried("good", () => word("Телефон войдёт", "A phone gets in"), {}),
  tried("refused", () => word("Телефон с приложением Tailscale не войдёт", "A phone with the Tailscale app does not get in"), { inner: { why: "refused" } }),
  tried("alone", () => word("Через интернет адрес не отвечает", "The address does not answer over the internet"), { outer: { why: "silence" } }),
  tried("offline", () => word("Mac без интернета", "The Mac has no internet"), { net: false, relay: undefined, outer: { why: "name" } }),
  way("broken", { step: "broken", problem: 'Get "http://local-tailscaled.sock/localapi/v0/status": context deadline exceeded' }),
  link(
    "warned",
    { step: "open", address: ADDRESS },
    ({ page }) => expect(page.getByRole("button", { name: word("Понимаю, подключить", "I understand, connect") })).toBeVisible(),
    true,
  ),
  link("phone", { step: "open", address: ADDRESS }, ({ page }) => expect(page.getByRole("img", { name: word(/QR-код/, /QR code/) })).toBeVisible()),
  link("here", { step: "open", address: ADDRESS }, async ({ page }) => {
    await page.getByRole("button", { name: word("Подключить браузер на этом Mac", "Connect a browser on this Mac") }).click();
    await expect(page.getByText(word("Открой эту ссылку в нужном браузере", "Open this link in the browser you want"))).toBeVisible();
  }),
  link("first", { step: "off" }, ({ page }) => expect(page.getByText(word("Телефону нужен доступ снаружи", "A phone needs access from anywhere"))).toBeVisible()),
  link("not-yet", { step: "allow", url: "https://login.tailscale.com/f/funnel" }, ({ page }) =>
    expect(page.getByText(word("Доступ снаружи ещё готовится", "Access from anywhere is still being set up"))).toBeVisible(),
  ),
  {
    name: "in-name",
    async go({ page, core }) {
      core.codes.add(CODE);
      await page.goto(`${core.phoneUrl}/connect#${CODE}`);
      await expect(page.getByLabel(word("Название", "Name"))).toBeVisible();
    },
  },
  { name: "in-key", go: pair },
  {
    name: "in-key-without-a-code",
    async go(stage) {
      stage.phone.isSetUp = false;
      stage.phone.mood = "NotAllowedError";
      await pair(stage);
      await confirm(stage.page).click();
      await expect(stage.page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "in-home-screen",
    onlyTouch: true,
    async go(stage) {
      await pair(stage);
      await confirm(stage.page).click();
      await expect(heading(stage.page, word("Поставь Горыныча", "Add Gorynych"))).toBeVisible();
    },
  },
  {
    name: "in-other-browser",
    async go({ page, core }) {
      await page.addInitScript(() => Reflect.deleteProperty(window, "PublicKeyCredential"));
      await page.goto(`${core.phoneUrl}/connect#${CODE}`);
      await expect(page.getByRole("heading", { name: word(/^Открой эту ссылку/, /^Open this link/) })).toBeVisible();
    },
  },
  {
    name: "stranger-outside",
    async go({ page, core }) {
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, word("Это устройство не подключено", "This device is not connected"))).toBeVisible();
    },
  },
  {
    name: "stranger-installed",
    async go({ page, core }) {
      await install(page);
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, word("Это ты?", "Is that you?"))).toBeVisible();
    },
  },
  {
    name: "door-number",
    async go(stage) {
      await knocking(stage);
      await expect(heading(stage.page, word("Подтверди на телефоне", "Confirm on the phone"))).toBeVisible();
    },
  },
  {
    name: "door-with-a-code",
    async go(stage) {
      const { page } = stage;
      await knocking(stage);
      await page.getByRole("button", { name: word("Ввести код", "Enter a code") }).click();
      await page.getByLabel(word("Код восстановления", "Recovery code")).fill("7KQ4 9FMT H3VX 6RDP");
      await page.getByRole("button", { name: word("Войти", "Come in"), exact: true }).click();
      await expect(page.getByText(word("Не подошло", "That was not right"))).toBeVisible();
    },
  },
  {
    name: "door-not-me",
    async go(stage) {
      await knocking(stage);
      await expect(heading(stage.page, word("Подтверди на телефоне", "Confirm on the phone"))).toBeVisible();
      stage.core.entrance.end("not_me");
      await expect(heading(stage.page, word("Не впустили", "Not let in"))).toBeVisible();
    },
  },
  {
    name: "door-guest",
    async go(stage) {
      const { page, core } = stage;
      core.entrance.set(password());
      core.entrance.listens = 0;
      await page.goto(core.phoneUrl);
      await page.getByRole("button", { name: word("Телефона нет, есть код", "No phone, but a code") }).click();
      await page.getByRole("checkbox", { name: word(/Забыть этот компьютер/, /Forget this computer/) }).setChecked(true, { force: true });
      await page.getByLabel(word("Пароль", "Password"), { exact: true }).fill(password());
      await page.getByLabel(word("Код восстановления", "Recovery code")).fill(core.entrance.codes[0]!.code);
      await page.getByRole("button", { name: word("Войти", "Come in"), exact: true }).click();
      await expect(page.getByRole("dialog", { name: word("Что из этого потерялось?", "Which of these is lost?") })).toBeVisible();
      await expect(page.getByRole("button", { name: word("Отключить iPhone", "Disconnect iPhone") })).toBeVisible();
    },
  },
  {
    name: "door-let-in",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      core.entrance.set(password());
      await page.goto(`${core.phoneUrl}/chats`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      core.entrance.knock(word("Chrome на Windows", "Chrome on Windows"), true);
      core.entrance.knock(word("Chrome на Windows", "Chrome on Windows"), true);
      await expect(page.getByRole("dialog", { name: word("Впустить новое устройство?", "Let in a new device?") })).toBeVisible();
    },
  },
  {
    name: "door-shut",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      core.entrance.set(password());
      await page.goto(`${core.phoneUrl}/chats`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      core.entrance.knock(word("Chrome на Windows", "Chrome on Windows"), true);
      await page.getByRole("button", { name: word("Это не я", "This is not me") }).click();
      await expect(page.getByRole("dialog", { name: word("Никого не впустили", "Nobody was let in") })).toBeVisible();
    },
  },
  {
    name: "door-settings",
    async go({ page, core }) {
      core.app = { atLogin: false, notices: true };
      core.entrance.set(password(), Date.now() - 9 * 24 * 60 * 60_000);
      core.entrance.codes[0]!.used = new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString();
      core.entrance.shut = true;
      core.entrance.guests.set("guest-x", { id: "g", name: word("Chrome на Windows", "Chrome on Windows"), since: Date.now(), ends: Date.now() + 42 * 60_000, byCode: false });
      await page.goto(`${core.url}/settings/devices#password`);
      await expect(page.getByText(word("Осталось 7 из 8", "7 of 8 left"))).toBeVisible();
    },
  },
  {
    name: "door-offer",
    async go({ page, core }) {
      core.app = { atLogin: false, notices: true };
      await page.goto(`${core.url}/settings/devices`);
      const offer = page.getByText(word("А если телефона нет под рукой?", "And without the phone at hand?"));
      await offer.scrollIntoViewIfNeeded();
      await expect(offer).toBeVisible();
    },
  },
  {
    name: "door-password",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      core.entrance.set(password());
      await page.goto(`${core.phoneUrl}/settings/devices?open=password`);
      const dialog = page.getByRole("dialog", { name: word("Новый пароль", "New password") });
      await dialog.getByLabel(word("Новый пароль", "New password")).fill("qwertyuiop");
      await dialog.getByLabel(word("Старый пароль", "Old password")).fill(password());
      await dialog.getByRole("button", { name: word("Сохранить", "Save") }).click();
      await expect(dialog.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "door-codes",
    async go({ page, core }) {
      core.app = { atLogin: false, notices: true };
      core.entrance.set(password());
      await page.goto(`${core.url}/settings/devices?open=codes`);
      await page.getByRole("button", { name: word("Сделать новые", "Make new ones") }).click();
      const paper = page.getByRole("dialog", { name: word("Сохрани эти коды", "Keep these codes") });
      await expect(paper.getByRole("listitem")).toHaveCount(8);
      await page.keyboard.press("Escape");
      await expect(paper.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "door-letters",
    async go({ page, core }) {
      await page.goto(`${core.url}/settings/devices?open=device-link`);
      const letters = page.getByRole("button", { name: word("Скопировать буквы", "Copy the letters") });
      await letters.scrollIntoViewIfNeeded();
      await expect(letters).toBeVisible();
    },
  },
  { name: "locked", go: locked },
  {
    name: "locked-called-off",
    async go(stage) {
      await locked(stage);
      await confirm(stage.page).click();
      await expect(stage.page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "confirm-again",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/settings/devices`);
      await expect(page.getByText(word("iPad на кухне", "Kitchen iPad"))).toBeVisible();
      core.pass(6);
      phone.mood = "NotAllowedError";
      await page.getByRole("button", { name: word("Подключить устройство", "Connect a device") }).click();
      await expect(page.getByRole("dialog", { name: word("Подтверди, что это ты", "Confirm that it is you") })).toBeVisible();
      await confirm(page).click();
      await expect(page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "devices-outside",
    async go({ page, context, core, phone }) {
      core.outside = { step: "open", address: ADDRESS };
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/settings/devices`);
      await expect(page.getByText(word("iPad на кухне", "Kitchen iPad"))).toBeVisible();
    },
  },
  {
    name: "news-offer",
    async go(stage) {
      await asApp(stage, "/chats");
      await expect(stage.page.getByText(word("Присылать сюда, когда агент закончил или спрашивает?", "Notify you here when an agent finishes or has a question?"))).toBeVisible();
    },
  },
  {
    name: "news-on",
    async go(stage) {
      stage.core.news.set("iphone", {});
      await asApp(stage, "/settings/notices", { permission: "granted", subscribed: true, made: 1 });
      await expect(stage.page.getByRole("switch", { name: word(/^Присылать на/, /^Notifications on this/) })).toBeChecked();
    },
  },
  {
    name: "news-tried",
    async go(stage) {
      stage.core.news.set("iphone", {});
      stage.core.service = { status: 403, why: "BadJwtToken" };
      await asApp(stage, "/settings/notices", { permission: "granted", subscribed: true, made: 1 });
      await stage.page.getByRole("button", { name: word("Прислать пробное", "Send a test") }).click();
      await expect(stage.page.getByText("BadJwtToken")).toBeVisible();
      const steps = stage.page.getByText(word("Не приходят?", "Nothing comes?"));
      // Only an iPhone and an iPad have them: other browsers have settings of their own.
      if (await steps.isVisible()) await steps.click();
    },
  },
  {
    name: "news-of-phones",
    async go({ page, core }) {
      const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
      core.news.set("iphone", {}).set("ipad", {});
      core.lastPush.set("iphone", { at: at(12), what: "done", status: 201 }).set("ipad", { at: at(90), what: "ask" });
      await page.goto(`${core.url}/settings/notices`);
      await expect(page.getByRole("button", { name: word("Прислать пробное", "Send a test") }).first()).toBeVisible();
    },
  },
  {
    name: "news-denied",
    async go(stage) {
      await asApp(stage, "/settings/notices", { permission: "denied" });
      await expect(stage.page.getByRole("switch", { name: word(/^Присылать на/, /^Notifications on this/) })).toBeDisabled();
    },
  },
  {
    name: "news-in-safari",
    onlyTouch: true,
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/settings/notices`);
      await expect(page.getByText(word("Как поставить на экран «Домой»", "How to add it to the Home Screen"))).toBeVisible();
    },
  },
  lost("at-once", () => word("Дорога до Mac обрывается сразу", "The way to the Mac breaks off at once"), ({ core }) => core.stop()),
  lost("in-silence", () => word("Mac не отвечает", "The Mac is not responding"), ({ core }) =>
    core.failures.push({ request: "GET /api/hello", how: "drop", after: 2500, times: Number.POSITIVE_INFINITY }),
  ),
  lost("busy", () => word("Mac занят", "The Mac is busy"), ({ core }) =>
    core.failures.push({ request: "GET /api/hello", how: "refuse", status: 503, code: "busy", problem: "", times: Number.POSITIVE_INFINITY }),
  ),
  lost("without-a-net", () => word("Интернет здесь не работает", "The internet does not work here"), ({ core }) => core.stop(), { internet: false, tailscale: false }),
  lost("without-tailscale", () => word("Эта сеть не пускает к Tailscale", "This network blocks Tailscale"), ({ core }) => core.stop(), { internet: true, tailscale: false }),
  {
    name: "lost-asleep",
    async go({ page, context, core, phone }) {
      core.onBattery = true;
      await letIn(context, core, phone);
      await pretendDisk(page, core);
      await page.goto(`${core.phoneUrl}/`);
      await isKept(page);
      await page.goto("about:blank");
      await core.stop();
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, word("Mac, скорее всего, спит", "The Mac is probably asleep"))).toBeVisible({ timeout: 15_000 });
    },
  },
  {
    name: "lost-in-a-chat",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/chat/safari`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await core.stop();
      await page.getByRole("button", { name: word("Mac недоступен", "Mac unreachable") }).click({ timeout: 15_000 });
      await expect(page.getByRole("dialog").getByRole("list")).toBeVisible();
    },
  },
];
