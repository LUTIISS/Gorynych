import type { Page } from "@playwright/test";
import { device } from "../mock/core.ts";
import { OUTSIDE } from "../mock/guard.ts";
import { confirm, install, letIn, putAside, test, turn } from "./face-steps.ts";
import { folderDialog, openFolder, takeButton } from "./folder-steps.ts";
import { expect, test as plain } from "./setup.ts";
import { boxOf, commandKey, lanes, messageBox, messages, send } from "./steps.ts";

const CODE = "a1b2c3d4e5f6a7b8";
const LOCK = "Это ты?";
const STRANGER = "Это устройство не подключено";

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });
const chats = (page: Page) => page.getByRole("link", { name: /Порядок лимитов/ });
const lock = (page: Page) => page.getByRole("dialog", { name: LOCK });

/** Whether these words have been on the page at any moment since, however short. */
async function watchFor(page: Page, words: string) {
  await page.evaluate((words) => {
    const seen = window as unknown as { seen: boolean };
    const look = () => {
      if (document.body.innerText.includes(words)) seen.seen = true;
    };
    seen.seen = false;
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, words);
  return () => page.evaluate(() => (window as unknown as { seen: boolean }).seen);
}

test("a phone comes in by the link and its face, and every step says where one is", async ({ page, core, phone, isMobile }) => {
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  const all = isMobile ? 3 : 2;
  await expect(page.getByText(`Шаг 1 из ${all}`)).toBeVisible();
  await page.getByLabel("Название").fill("Телефон в кармане");
  await page.getByRole("button", { name: "Подключить" }).click();

  await expect(heading(page, "Осталось подтвердить, что это ты")).toBeFocused();
  await expect(page.getByText(`Шаг 2 из ${all}`)).toBeVisible();
  // The link was good, and still nothing of the chats is here.
  expect(core.sent("GET /api/stream")).toHaveLength(0);
  expect(page.url()).not.toContain(CODE);
  await expect(confirm(page)).toHaveText(isMobile ? "Подтвердить с Face ID" : "Подтвердить");
  await confirm(page).click();

  if (isMobile) {
    await expect(heading(page, "Поставь Горыныча на экран «Домой»")).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveText([/Нажми «Поделиться»/, /Выбери «На экран „Домой“»/, /Открой Горыныча/]);
    await page.getByRole("button", { name: "Пока открыть здесь" }).click();
  }
  await expect(chats(page)).toBeVisible();
  expect(core.devices.at(-1)!.name).toBe("Телефон в кармане");
  expect(phone.asked).toHaveLength(1);
  expect(phone.asked[0]).toMatchObject({
    kind: "create",
    touched: true,
    wants: {
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
    },
  });
  // It stands next to the key when the system offers it, maybe beside an older one.
  expect(phone.asked[0]!.name).toMatch(isMobile ? /^Горыныч \(iPhone, \d\d\.\d\d\.\d{4}\)$/ : /^Горыныч \(.+, \d\d\.\d\d\.\d{4}\)$/);
});

test("the step with the key waits, also after the page was loaded anew", async ({ page, core, phone }) => {
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(heading(page, "Осталось подтвердить, что это ты")).toBeVisible();
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(heading(page, "Осталось подтвердить, что это ты")).toBeVisible();
  await expect(page.getByText("Подложка вкладки")).toHaveCount(0);
  expect(phone.asked).toHaveLength(0);
});

test("a link whose key was not made in time leads back to the beginning, not to a dead button", async ({ page, core, phone }) => {
  await page.clock.install();
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(confirm(page)).toBeVisible();
  // The page has its question already. Otherwise it would find out by itself, and there would be no button to press any more.
  await expect.poll(() => core.sent("POST /api/face/new").length).toBe(1);
  core.pass(11);
  await page.clock.fastForward(11 * 60_000);
  await confirm(page).click();
  await expect(heading(page, STRANGER)).toBeVisible();
  expect(phone.asked).toHaveLength(0);
});

test("whoever calls it off or thinks for too long is told so and tries again", async ({ page, core, phone }) => {
  await page.clock.install();
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  phone.mood = "NotAllowedError";
  await confirm(page).click();
  await expect(page.getByRole("alert")).toHaveText("Подтверждение отменено.");

  let decide = () => {};
  phone.waits = new Promise<void>((resolve) => (decide = resolve));
  await confirm(page).click();
  await expect.poll(() => phone.asked.length).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.clock.fastForward(110_000);
  decide();
  await expect(page.getByRole("alert")).toHaveText("Время вышло. Попробуй ещё раз.");

  phone.mood = "agrees";
  await confirm(page).click();
  await expect(heading(page, "Осталось подтвердить, что это ты")).toHaveCount(0);
  expect(core.guard.keys.size).toBe(1);
});

test("a phone without a code is told where to set one up, before and after it was tried", async ({ page, core, phone, isMobile }) => {
  phone.isSetUp = false;
  phone.mood = "NotSupportedError";
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  const words = isMobile ? /Настройки, Face ID и код-пароль/ : /не настроен вход по лицу, пальцу или коду/;
  await expect(page.getByText(words)).toBeVisible();
  await confirm(page).click();
  await expect(page.getByRole("alert")).toHaveText(words);
  // The person has set it up and is back.
  phone.isSetUp = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText(words)).toHaveCount(1);
});

test("a browser that knows no keys says so before the link is spent", async ({ page, core, isMobile }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "PublicKeyCredential"));
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await expect(heading(page, `Открой эту ссылку в ${isMobile ? "Safari" : "другом браузере"}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Скопировать ссылку" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Подключить" })).toHaveCount(0);
  expect(core.codes.has(CODE)).toBe(true);
  await page.goto(`${core.phoneUrl}/`);
  // On an iPhone the way out is Safari. A computer of somebody else may have no other browser, and for an hour it needs no key.
  await expect(page.getByText(isMobile ? "Открой Горыныча в Safari" : "введи сюда восемь букв оттуда")).toBeVisible();
  await expect(page.getByText("поэтому впустить его можно только на час")).toBeVisible();
  await expect(confirm(page)).toHaveCount(0);
});

test("the page on the Home Screen comes in with the key from Safari, as a device of its own", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await install(page);
  await page.goto(`${core.phoneUrl}/`);
  await expect(heading(page, LOCK)).toBeVisible();
  // The key comes first, the link after it.
  const [button, field] = [confirm(page), page.getByLabel("Восемь букв или ссылка")];
  expect((await button.boundingBox())!.y).toBeLessThan((await field.boundingBox())!.y);
  expect(phone.asked).toHaveLength(0);
  await button.click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(chats(page)).toBeVisible();
  expect(phone.asked[0]).toMatchObject({ kind: "get", touched: true, wants: { userVerification: "required" } });
  expect(phone.asked[0]!.wants).not.toHaveProperty("allowCredentials");
  expect(core.devices.at(-1)!.name).toMatch(/, приложение$/);
  // There it is an app already.
  await expect(heading(page, /Поставь Горыныча/)).toHaveCount(0);
});

test("a stranger in a browser hears about the link first, and may have a key all the same", async ({ page, context, core, phone, isMobile }) => {
  await letIn(context, core, phone);
  await context.clearCookies();
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(heading(page, STRANGER)).toBeVisible();
  await expect(page.getByText(isMobile ? "нажми «Подключить iPhone» и наведи камеру на код" : "введи сюда восемь букв оттуда")).toBeVisible();
  const [button, field] = [confirm(page), page.getByLabel("Восемь букв или ссылка")];
  expect((await field.boundingBox())!.y).toBeLessThan((await button.boundingBox())!.y);
  await button.click();
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
});

test("after an hour the page asks for the face by itself and goes on where it was, with what had been typed", async ({
  page,
  context,
  core,
  phone,
}) => {
  await page.clock.install();
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await messageBox(page).fill("Недописанное");
  await expect(page).toHaveTitle(/Подложка вкладки/);
  const [streams, seen] = [core.sent("GET /api/stream").length, await watchFor(page, STRANGER)];

  let decide = () => {};
  phone.waits = new Promise<void>((resolve) => (decide = resolve));
  await putAside(page, core, 65);
  await expect(lock(page)).toBeVisible();
  await expect.poll(() => phone.asked.length).toBe(1);
  // Behind it there is nothing to see, to hear or to reach, not even in the name of the tab.
  await expect(page).toHaveTitle("Горыныч");
  await expect(page.locator("#root")).toHaveJSProperty("inert", true);
  const top = await page.evaluate(() => {
    const at = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[role=dialog]") !== null;
    return [at(5, 5), at(innerWidth - 5, 5), at(innerWidth / 2, innerHeight / 2), at(5, innerHeight - 5)];
  });
  expect(top).toEqual([true, true, true, true]);
  await page.keyboard.press("Escape");
  await expect(lock(page)).toBeVisible();
  // Whoever has found the phone could do harm with keys as well: what is asked for now would be done after the face.
  const command = await commandKey(page);
  await page.keyboard.press(`${command}+k`);
  await page.keyboard.press(`${command}+e`);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(core.sent("PATCH /api/chats")).toHaveLength(0);
  // While it is locked nobody asks the Mac for what it would refuse.
  expect(core.sent("GET /api/stream")).toHaveLength(streams);
  core.actor("safari", 1).say("Пришло, пока никто не смотрел.");

  decide();
  await expect(lock(page)).toHaveCount(0);
  await expect(page.locator("#root")).toHaveJSProperty("inert", false);
  await expect(messageBox(page)).toHaveValue("Недописанное");
  await expect(page).toHaveTitle(/Подложка вкладки/);
  expect(core.sent("PATCH /api/chats")).toHaveLength(0);
  await expect(page.getByText("Пришло, пока никто не смотрел.")).toHaveCount(1);
  expect(core.sent("GET /api/stream")).toHaveLength(streams + 1);
  expect(core.sent("GET /api/stream").at(-1)!.path).toMatch(/\?after=\d+&/);
  // The face brings a new cookie and the old one dies, but the page was never a stranger in between.
  expect(await seen()).toBe(false);
  expect(phone.asked).toHaveLength(1);
});

test("a short absence is not worth a question", async ({ page, context, core, phone }) => {
  await page.clock.install();
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  const seen = await watchFor(page, LOCK);
  await putAside(page, core, 40);
  core.actor("safari", 1).say("Уже снова здесь.");
  await expect(page.getByText("Уже снова здесь.")).toBeVisible();
  expect(await seen()).toBe(false);
  expect(phone.asked).toHaveLength(0);
});

test("a page behind another one goes on hearing the Mac, and coming back to it is no question either", async ({
  page,
  context,
  core,
  phone,
}) => {
  await page.clock.install();
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  // It is quiet, and the page asks from time to time whether the Mac is still there.
  await turn(page, "hidden");
  const asked = core.sent("GET /api/hello").length;
  await page.clock.fastForward(3 * 3_600_000);
  await expect.poll(() => core.sent("GET /api/hello").length).toBe(asked + 1);
  await turn(page, "visible");
  await page.waitForTimeout(300);
  await expect(lock(page)).toHaveCount(0);
  // It is loud, and there is no need to ask.
  await expect.poll(() => core.listeners).toBe(1);
  await turn(page, "hidden");
  const release = core.hold("GET /api/hello");
  await page.clock.fastForward(3 * 3_600_000);
  core.actor("safari", 1).say("Всё это время на связи.");
  await expect(page.getByText("Всё это время на связи.")).toBeAttached();
  await turn(page, "visible");
  await page.waitForTimeout(300);
  await expect(lock(page)).toHaveCount(0);
  release();
  expect(phone.asked).toHaveLength(0);
});

test("a message sent the moment before the Mac wants the face is not lost: it goes once more, and only once", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  // The page asks which files the answers speak of. The message is to be the first that finds the door closed.
  await expect.poll(() => core.sent("POST /api/chats/safari/papers")).not.toHaveLength(0);
  core.pass(70);
  let decide = () => {};
  phone.waits = new Promise<void>((resolve) => (decide = resolve));
  await send(page, "Из метро");
  await expect(lock(page)).toBeVisible();
  decide();
  await expect(lock(page)).toHaveCount(0);
  await expect(messages(page).filter({ hasText: "Из метро" })).toHaveCount(1);
  await expect(page.getByText("Не доставлено")).toHaveCount(0);
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  expect(core.events.filter(({ body }) => body.kind === "user" && body.text === "Из метро")).toHaveLength(1);
});

test("a page that opens behind the lock shows what it is about once the face was shown", async ({
  page,
  context,
  core,
  phone,
  isMobile,
}) => {
  await letIn(context, core, phone);
  core.pass(70);
  phone.mood = "NotAllowedError";
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(lock(page)).toBeVisible();
  await expect.poll(() => phone.asked.length).toBe(1);
  // Nobody has touched anything, so there is nothing to explain.
  await expect(page.getByRole("alert")).toHaveCount(0);
  const place = await boxOf(confirm(page));
  await confirm(page).click();
  await expect(page.getByRole("alert")).toHaveText("Подтверждение отменено.");
  // The next press at the same place meets the same button.
  if (isMobile) expect((await boxOf(confirm(page))).y).toBe(place.y);
  phone.mood = "agrees";
  await confirm(page).click();
  await expect(page.getByText("iPad на кухне")).toBeVisible();
  await expect(page.getByText("Список не загрузился")).toHaveCount(0);
});

test("what the window hears while a face is on its way does not make a stranger of the page", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  core.pass(70);
  phone.mood = "NotAllowedError";
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lock(page)).toBeVisible();
  await expect.poll(() => phone.asked.length).toBe(1);
  const seen = await watchFor(page, STRANGER);
  phone.mood = "agrees";
  core.slowness = 900;
  await confirm(page).click();
  await expect.poll(() => core.sent("POST /api/face/done").length).toBe(1);
  // The sheet of the system has closed, and the browser tells the page that it is in front again.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
  await expect(lock(page)).toHaveCount(0);
  expect(await seen()).toBe(false);
});

test("what lets somebody new in asks for the face once more, and the dialog that wanted it goes on", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(page.getByText("iPad на кухне")).toBeVisible();
  core.pass(6);
  phone.mood = "NotAllowedError";
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  const question = page.getByRole("dialog", { name: "Подтверди, что это ты" });
  await expect(question).toContainText("Новое устройство, проект, подписка");
  // Called off: the dialog underneath is still there and says why there is no link.
  await question.getByRole("button", { name: "Закрыть" }).click();
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await expect(dialog).toContainText("Ссылка не создалась");
  await expect(dialog).toContainText("Подтверди ещё раз, что это ты");

  phone.mood = "agrees";
  const [stranger, lost] = [await watchFor(page, STRANGER), core.sent("GET /api/stream").length];
  await dialog.getByRole("button", { name: "Повторить" }).click();
  await expect(question).toHaveCount(0);
  await expect(dialog.getByRole("img", { name: /QR-код/ })).toBeVisible();
  expect(core.sent("POST /api/devices/link")).toHaveLength(3);
  // The stream of the old cookie was cut, and ours took its place at once.
  await expect.poll(() => core.listeners).toBe(1);
  expect(core.sent("GET /api/stream").length).toBeLessThanOrEqual(lost + 1);
  expect(await stranger()).toBe(false);
});

test("an agent stops asking only after a face, and without one the mode stays as it was", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  const button = page.getByRole("button", { name: /^Режим/ });
  const question = page.getByRole("dialog", { name: "Подтверди, что это ты" });
  const modes = () => core.chat("safari").members.map(({ mode }) => mode);
  const choose = async (name: string) => {
    await button.click();
    await page.getByRole("menuitemradio", { name }).click();
  };
  await expect(button).toHaveAccessibleName("Режим: Как в программе");
  core.pass(6);
  // One that asks about whatever could do harm needs no face.
  await choose("Решает сам");
  await expect.poll(modes).toEqual(["auto", "auto"]);

  phone.mood = "NotAllowedError";
  await choose("Без вопросов");
  await expect(question).toContainText("режим «Без вопросов»");
  await question.getByRole("button", { name: "Закрыть" }).click();
  await expect(button).toHaveAccessibleName("Режим: Решает сам");
  expect(modes()).toEqual(["auto", "auto"]);

  phone.mood = "agrees";
  await choose("Без вопросов");
  await expect.poll(modes).toEqual(["full", "full"]);
  await expect(question).toHaveCount(0);
  await expect(button).toHaveAccessibleName("Режим: Без вопросов");
});

test("a page that comes to the front while the cookie changes waits for the new one, and loses nothing", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(page.getByText("iPad на кухне")).toBeVisible();
  core.pass(6);
  // Longer than a page doubts that it has become a stranger.
  core.slowness = 2500;
  const seen = await watchFor(page, STRANGER);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  await expect.poll(() => core.sent("POST /api/face/done").length).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("img", { name: /QR-код/ })).toBeVisible();
  await expect.poll(() => core.listeners).toBe(1);
  expect(await seen()).toBe(false);
});

test("a new project and a removed subscription wait for the face as well, and are done once it was shown", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/projects`);
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "archive");
  core.pass(6);
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
  await expect(page.getByText("~/Projects/archive")).toBeVisible();
  expect(core.sent("POST /api/projects")).toHaveLength(2);
  expect(phone.asked).toHaveLength(1);

  await page.goto(`${core.phoneUrl}/accounts`);
  await page.getByRole("button", { name: "Удалить Работа" }).click();
  core.pass(6);
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect.poll(() => core.state.accounts.some(({ name }) => name === "Работа")).toBe(false);
  await expect(page.getByRole("button", { name: "Удалить Вторая" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Удалить Работа" })).toHaveCount(0);
  expect(phone.asked).toHaveLength(2);
});

test("the question may be closed while the Mac still looks at the face: nothing is let in, and the page stays connected", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  core.pass(6);
  const release = core.hold("POST /api/face/done");
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  await expect(page.getByRole("button", { name: "Проверяю" })).toBeVisible();
  await page.keyboard.press("Escape");
  release();
  await expect(page.getByRole("dialog", { name: "Подключить устройство" })).toContainText("Подтверди ещё раз, что это ты");
  await expect.poll(() => core.listeners).toBe(1);
  core.devices.push(device("bag", "iPad в сумке"));
  core.push({ type: "devices" });
  await expect(page.getByText("Подключается: iPad в сумке")).toBeVisible();
});

test("a key that the Mac has forgotten is told about, and a new link is the way out", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  core.pass(70);
  core.guard.keys.clear();
  await page.goto(`${core.phoneUrl}/chat/safari`);
  // Said without a touch as well: here something has really been tried.
  await expect(page.getByRole("alert")).toHaveText(/Этот ключ больше не подходит/);
  // The phone hears it, too, or it would go on offering the dead key next to the next one.
  const [dead] = phone.keys;
  await expect.poll(() => phone.forgotten).toEqual([{ rpId: OUTSIDE, credentialId: dead!.id.toString("base64url") }]);
  await page.getByRole("button", { name: "Подключить заново по ссылке" }).click();
  await expect(heading(page, STRANGER)).toBeVisible();
  core.codes.add(CODE);
  await page.getByLabel("Восемь букв или ссылка").fill(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Продолжить" }).click();
  // The Mac still knows this device by its cookie, and somebody who has lost the key must not be sent back to it.
  await expect(heading(page, "Это устройство уже подключено")).toBeVisible();
  await page.getByRole("button", { name: "Подключить заново" }).click();
  await page.getByRole("button", { name: "Понимаю, подключить" }).click();
  await expect(heading(page, "Осталось подтвердить, что это ты")).toBeVisible();
});

test("a phone that was disconnected on the Mac shows nothing more of the chats", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
  core.devices = core.devices.filter(({ id }) => id !== "iphone");
  core.dropStreams();
  await expect(heading(page, STRANGER)).toBeVisible();
  await expect(page.getByText("Берём вариант Claude")).toHaveCount(0);
});

test("a locked page without a connection says so, and asks when the Mac is back", async ({ page, context, core, phone }) => {
  await page.clock.install();
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await core.stop();
  await putAside(page, core, 65);
  await expect(lock(page)).toBeVisible();
  await expect(lock(page)).toContainText("Нет связи с Mac, пробую снова", { timeout: 12_000 });
  expect(phone.asked).toHaveLength(0);
  await core.wakeUp();
  await expect(lock(page)).toHaveCount(0, { timeout: 12_000 });
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  expect(phone.asked).toHaveLength(1);
});

test("the face shown in one tab is enough for the other", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  core.pass(70);
  phone.mood = "NotAllowedError";
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lock(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto(`${core.phoneUrl}/`);
  await expect(lock(other)).toBeVisible();
  // Each of them has asked by itself and got a no.
  await expect.poll(() => phone.asked.length).toBe(2);
  phone.mood = "agrees";
  await confirm(other).click();
  await expect(lock(other)).toHaveCount(0);
  // Side by side nobody is ever hidden, so it is enough to come to the other one.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(lock(page)).toHaveCount(0);
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
});

test("on the Mac itself nobody asks for a face, however long it was", async ({ page, core, phone }) => {
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await putAside(page, core, 600);
  core.actor("safari", 1).say("Прошла ночь.");
  await expect(page.getByText("Прошла ночь.")).toBeVisible();
  expect(phone.asked).toHaveLength(0);
});

plain("keys that a real browser has made open the door as well", async ({ page, context, core, browserName }) => {
  plain.skip(browserName !== "chromium", "only Chrome can pretend to have a face by itself");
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
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  await confirm(page).click();
  await expect(chats(page)).toBeVisible();
  core.pass(70);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  // It asks by itself, and the pretended person looks at the phone at once.
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
  expect(core.sent("POST /api/face/done")).toHaveLength(1);
  await expect(lock(page)).toHaveCount(0);
});
