import type { Page } from "@playwright/test";
import { letIn, test } from "./face-steps.ts";
import { somePauses } from "./phone-scenes.ts";
import { expect } from "./setup.ts";

const ADDRESS = "https://gorynych.tail1a2b3c.ts.net";

const block = (page: Page) => page.getByRole("region", { name: /Доступ снаружи/ });
const steps = (page: Page) => block(page).getByRole("list", { name: "Что осталось" }).getByRole("listitem");
const link = (page: Page) => page.getByRole("dialog", { name: "Подключить устройство" });
/** What is read out. Beside a button that copies there is a place for its word too, empty until then: VoiceOver reads what changes. */
const told = (page: Page) => block(page).getByRole("status").filter({ hasText: /\S/ });

test("the way from outside is opened in three steps that are seen from the beginning, and the page goes on by itself", async ({
  page,
  core,
}) => {
  core.outside = { step: "off" };
  await page.goto(`${core.url}/settings/devices`);
  await expect(block(page).getByRole("heading")).toContainText("Открывай Горыныча на iPhone где угодно");
  await expect(block(page).getByRole("listitem").filter({ visible: true })).toHaveText([
    "На телефон ничего ставить не нужно.",
    "Для этого Mac не открывает ни одного порта.",
    "Кто не показал лицо, не увидит ничего.",
  ]);
  // Whose service it is and what it costs is said before the button, not behind «Как это устроено».
  await expect(block(page).getByText("Адрес держит Tailscale: один раз понадобится бесплатный аккаунт.")).toBeVisible();
  await block(page).getByText("Как это устроено").click();
  await expect(block(page)).toContainText("Само имя адреса видно всем.");
  // Whoever signs in to Tailscale is asked there to put its app on the phone too.
  await expect(block(page)).toContainText("Приложение Tailscale на телефоне не нужно. Если оно там уже есть, оно не помешает.");
  await block(page).getByRole("button", { name: "Включить" }).click();
  await expect(steps(page)).toHaveText([/Войди в Tailscale.*Готовлю страницу входа/, /Разрешение/, /Адрес/]);
  expect(core.sent("POST /api/outside")[0]!.body).toEqual({ on: true });

  core.setOutside({ step: "sign_in", url: "https://login.tailscale.com/a/1a2b" });
  const signIn = block(page).getByRole("link", { name: "Открыть страницу входа" });
  await expect(signIn).toHaveAttribute("href", "https://login.tailscale.com/a/1a2b");
  // In a new page: this one goes on by itself when the person is back.
  await expect(signIn).toHaveAttribute("target", "_blank");
  await expect(steps(page).first()).toContainText("Один раз, дальше само");

  core.setOutside({ step: "allow", url: "https://login.tailscale.com/f/funnel" });
  await expect(steps(page)).toHaveText([/Вход в Tailscale.*Готово/, /Разреши этому Mac публичный адрес/, /Адрес/]);
  await expect(block(page).getByRole("link")).toHaveAttribute("href", "https://login.tailscale.com/f/funnel");

  core.setOutside({ step: "opening", address: ADDRESS });
  await expect(steps(page).last()).toContainText("В первый раз это до 10 минут, страницу можно закрыть.");
  await expect(told(page)).toHaveText("Адрес готовится");

  core.setOutside({ step: "open", address: ADDRESS });
  await expect(steps(page)).toHaveCount(0);
  await expect(block(page).getByText(ADDRESS)).toBeVisible();
  await expect(told(page)).toHaveText("Доступ снаружи: Открыт");
  await expect(block(page).getByText("Бета", { exact: true })).toBeVisible();
  await block(page).getByRole("button", { name: "Подключить iPhone" }).click();
  await expect(link(page).getByText(`${ADDRESS}/connect#`)).toBeVisible();
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
});

test("news that overtake the answer to a press are not taken back by it", async ({ page, core }) => {
  core.outside = { step: "off" };
  await page.goto(`${core.url}/settings/devices`);
  const signIn = block(page).getByRole("link", { name: "Открыть страницу входа" });
  // The page has heard its first answer. Otherwise that one would be held back instead of the answer to the press.
  await expect(block(page).getByRole("button", { name: "Включить" })).toBeVisible();
  await page.route("**/api/outside", async (route) => {
    const answer = await route.fetch();
    core.setOutside({ step: "sign_in", url: "https://login.tailscale.com/a/1a2b" });
    await expect(signIn).toBeVisible();
    await route.fulfill({ response: answer });
  });
  const answered = page.waitForResponse("**/api/outside");
  await block(page).getByRole("button", { name: "Включить" }).click();
  await (await answered).finished();
  await page.waitForTimeout(100);
  await expect(signIn).toBeVisible();
});

test("in the network of a company it says who has to let the Mac in", async ({ page, core }) => {
  core.outside = { step: "approve", url: "https://login.tailscale.com/admin/machines" };
  await page.goto(`${core.url}/settings/devices`);
  await expect(steps(page).nth(1)).toContainText("Новый компьютер в ней подтверждает администратор.");
  await expect(block(page).getByRole("link")).toHaveAttribute("href", core.outside.url);
});

test("a break says why, small, and that it is tried again by itself", async ({ page, core }) => {
  core.outside = { step: "open", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  await expect(block(page)).toContainText("Открыт");
  core.setOutside({ step: "broken", problem: "the relay is gone" });
  await expect(block(page).getByText("Доступ прервался, пробую снова сам.").first()).toBeVisible();
  await expect(block(page)).toContainText("Причина: the relay is gone");
  await expect(block(page).getByRole("button", { name: "Подключить iPhone" })).toHaveCount(0);
  core.setOutside({ step: "open", address: ADDRESS });
  await expect(block(page).getByText(ADDRESS)).toBeVisible();
});

test("what happens before the page hears the Mac is not missed", async ({ page, core }) => {
  core.outside = { step: "open", address: ADDRESS };
  const release = core.hold("GET /api/stream");
  await page.goto(`${core.url}/settings/devices`);
  await expect(block(page)).toContainText("Открыт");
  core.setOutside({ step: "broken", problem: "the relay is gone" });
  release();
  await expect(block(page).getByText("Доступ прервался, пробую снова сам.").first()).toBeVisible();
});

test("what happened while the connection was missing is asked for", async ({ page, core }) => {
  core.outside = { step: "opening", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  await expect(steps(page)).toHaveCount(3);
  await core.stop();
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeVisible();
  core.outside = { step: "open", address: ADDRESS };
  await core.wakeUp();
  await expect(block(page).getByText(ADDRESS)).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
});

test("the access is closed with a press, and the address is given up only after a question", async ({ page, core }) => {
  core.outside = { step: "open", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  await block(page).getByRole("button", { name: "Закрыть доступ" }).click();
  await expect(block(page).getByRole("button", { name: "Включить" })).toBeVisible();
  expect(core.sent("POST /api/outside")[0]!.body).toEqual({ on: false });
  await expect(page.getByText("Доступ закрыт. Адрес остался за этим Mac.")).toBeVisible();

  core.setOutside({ step: "open", address: ADDRESS });
  await block(page).getByRole("button", { name: "Ещё о доступе снаружи" }).click();
  await page.getByRole("menuitem", { name: "Отказаться от адреса" }).click();
  const question = page.getByRole("alertdialog", { name: "Отказаться от адреса?" });
  await expect(question).toContainText("Каждый телефон придётся подключить заново");
  expect(core.sent("DELETE /api/outside")).toHaveLength(0);
  await question.getByRole("button", { name: "Отказаться" }).click();
  await expect(question).toHaveCount(0);
  expect(core.sent("DELETE /api/outside")).toHaveLength(1);
  await expect(block(page).getByRole("button", { name: "Включить" })).toBeVisible();
});

test("while a phone may come the Mac does not fall asleep, and that can be ended", async ({ page, core }) => {
  core.outside = { step: "open", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  const awake = block(page).getByRole("switch", { name: "Не давать Mac засыпать" });
  await expect(awake).toBeChecked();
  await awake.click();
  await expect(awake).not.toBeChecked();
  expect(core.sent("PATCH /api/settings").at(-1)!.body).toEqual({ awake: false });
  await page.reload();
  await expect(awake).not.toBeChecked();
  // The usual thing is no setting at all.
  await awake.click();
  await expect(awake).toBeChecked();
  expect(core.sent("PATCH /api/settings").at(-1)!.body).toEqual({ awake: null });
});

test("a refusal is told next to the button, and the button can be pressed again", async ({ page, core }) => {
  core.outside = { step: "off" };
  core.failures.push({ request: "POST /api/outside", how: "refuse", problem: "Не запустилась программа, которая держит адрес" });
  await page.goto(`${core.url}/settings/devices`);
  await block(page).getByRole("button", { name: "Включить" }).click();
  await expect(block(page).getByRole("alert")).toHaveText("Не получилось. Не запустилась программа, которая держит адрес");
  await block(page).getByRole("button", { name: "Включить" }).click();
  await expect(steps(page)).toHaveCount(3);
  await expect(block(page).getByRole("alert")).toHaveCount(0);
});

test("a build that cannot do it does not speak of it, and a phone only sees how things are", async ({ page, context, core, phone }) => {
  core.outside = { step: "missing" };
  await page.goto(`${core.url}/settings/devices`);
  await expect(page.getByText("iPad на кухне")).toBeVisible();
  await expect(block(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  // Without a way for a phone there is nothing to choose from.
  await expect(link(page).getByText(`${core.url}/connect#`)).toBeVisible();
  await expect(link(page).getByRole("button", { name: "Подключить телефон" })).toHaveCount(0);

  core.outside = { step: "open", address: ADDRESS };
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(block(page)).toContainText(ADDRESS);
  await expect(block(page)).toContainText("Открыть и закрыть доступ можно только на самом Mac.");
  await expect(block(page).getByRole("button")).toHaveCount(0);
});

test("before the first link it is said what a connected phone can do, and nobody has a link until that is read", async ({ page, core }) => {
  core.isFirstPhone = true;
  core.outside = { step: "open", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  await block(page).getByRole("button", { name: "Подключить iPhone" }).click();
  await expect(link(page)).toContainText("Телефон получит полный доступ к этому Mac");
  await expect(link(page).getByRole("listitem")).toHaveText([
    /выполняют команды от твоего имени.*Это бета, пользуйся ей с умом/,
    /Ссылка сработает один раз и живёт пять минут/,
    /Потеряешь телефон, отключи его на Mac в настройках, раздел «Телефон и доступ»/,
  ]);
  await expect(link(page).getByRole("img")).toHaveCount(0);
  expect(core.sent("POST /api/devices/link")).toHaveLength(0);
  // A browser on this Mac gets nothing that is not there already.
  await link(page).getByRole("button", { name: "Подключить браузер на этом Mac" }).click();
  await expect(link(page).getByText(`${core.url}/connect#`)).toBeVisible();
  await link(page).getByRole("button", { name: "Подключить телефон" }).click();
  await link(page).getByRole("button", { name: "Понимаю, подключить" }).click();
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
  // Once is enough. Later one line under the code says it.
  await page.reload();
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
  await expect(link(page)).toContainText("Кто подключится, сможет на этом Mac всё то же, что и ты.");
});

test("a phone needs the way from outside first, and the dialog with the link opens it", async ({ page, core }) => {
  core.outside = { step: "off" };
  await page.goto(`${core.url}/settings/devices`);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  await expect(link(page)).toContainText("Телефону нужен доступ снаружи");
  // A code would lead nowhere yet, and a link that nobody needs is a door that stands open.
  await expect(link(page).getByRole("img")).toHaveCount(0);
  expect(core.sent("POST /api/devices/link")).toHaveLength(0);
  await link(page).getByRole("button", { name: "Включить доступ снаружи" }).click();
  await expect(link(page)).toHaveCount(0);
  await expect(steps(page)).toHaveCount(3);

  core.setOutside({ step: "allow", url: "https://login.tailscale.com/f/funnel" });
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  await expect(link(page)).toContainText("Доступ снаружи ещё готовится");
  // Whoever waits here sees the code the moment it is good for something.
  core.setOutside({ step: "open", address: ADDRESS });
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
});

test("an address that the Mac cannot see yet says what it waits for, and a phone can be tried at once", async ({ page, core }) => {
  core.outside = { step: "opening", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices`);
  const attempt = block(page).getByRole("button", { name: "Попробовать с iPhone" });
  await expect(steps(page).last()).toContainText("до 10 минут");
  await expect(attempt).toHaveCount(0);
  // Without a certificate no phone gets through either.
  core.setOutside({ step: "opening", address: ADDRESS, why: "certificate", problem: "acme: rate limited" });
  await expect(steps(page).last()).toContainText("Ждём сертификат");
  await expect(steps(page).last()).toContainText("Причина: acme: rate limited");
  await expect(attempt).toHaveCount(0);
  // Nor without a relay, and a code from the button above would only lead to a silent address.
  core.setOutside({ step: "opening", address: ADDRESS, why: "relay", problem: "could not connect to the 'Helsinki' relay server" });
  await expect(steps(page).last()).toContainText("Чаще всего мешает VPN");
  await expect(attempt).toHaveCount(0);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  await expect(link(page)).toContainText("Доступ снаружи ещё готовится");
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(link(page)).toHaveCount(0);
  core.setOutside({ step: "opening", address: ADDRESS, why: "name", problem: "lookup gorynych.tail1a2b3c.ts.net: no such host" });
  await expect(steps(page).last()).toContainText("Этот Mac пока не находит адрес");
  await expect(steps(page).last()).not.toContainText("no such host");
  await attempt.click();
  await expect(link(page).getByText(`${ADDRESS}/connect#`)).toBeVisible();
  await expect(link(page)).toContainText("Адрес совсем новый.");
  // The phone has come through, and that says it all.
  core.setOutside({ step: "open", address: ADDRESS });
  await expect(link(page)).not.toContainText("Адрес совсем новый.");
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
  expect(core.sent("POST /api/devices/link")).toHaveLength(1);
});

test("a browser on this Mac gets a link of its own, and going back and forth makes no spare ones", async ({ page, core }) => {
  core.outside = { step: "open", address: ADDRESS };
  await page.goto(`${core.url}/settings/devices?open=device-link`);
  await expect(link(page).getByText(`${ADDRESS}/connect#`)).toBeVisible();
  await link(page).getByRole("button", { name: "Подключить браузер на этом Mac" }).click();
  await expect(link(page).getByText(`${core.url}/connect#`)).toBeVisible();
  await expect(link(page)).toContainText("Открой эту ссылку в нужном браузере на этом Mac");
  await expect(link(page).getByRole("img")).toHaveCount(0);
  await link(page).getByRole("button", { name: "Подключить телефон" }).click();
  await expect(link(page).getByRole("img", { name: /QR-код/ })).toBeVisible();
  await link(page).getByRole("button", { name: "Подключить браузер на этом Mac" }).click();
  await expect(link(page).getByText(`${core.url}/connect#`)).toBeVisible();
  expect(core.sent("POST /api/devices/link").map(({ path }) => path)).toEqual([
    "/api/devices/link",
    "/api/devices/link?here=true",
  ]);
});

test.describe("whoever wonders why the phone could not get in", () => {
  test("reads how often that was, what was behind it and when, and can hand it on without any name", async ({ page, core, context }) => {
    core.outside = { step: "open", address: ADDRESS };
    await page.goto(`${core.url}/settings/devices`);
    await expect(block(page)).toContainText("За сутки без перерывов.");
    core.pauses.pauses = somePauses();
    // The Mac tells of the way once more, and the page asks what is new.
    core.setOutside({ step: "open", address: ADDRESS });
    // The night in which the Mac slept and the update are in the list and not in the sentence.
    await expect(block(page)).toContainText("За сутки Mac был недоступен 4 раза, дольше всего 1 мин.");
    await expect(block(page)).toContainText("Чаще всего Mac не хватало памяти");
    await block(page).getByText("Когда именно").click();
    const rows = block(page).getByRole("listitem");
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText(/12 с\s*Mac замер, не хватало памяти/);
    await expect(rows.nth(4)).toContainText(/17 с\s*Горыныч был закрыт/);
    await expect(rows.last()).toContainText(/7 ч\s*Mac спал/);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await block(page).getByRole("button", { name: "Скопировать для отчёта" }).click();
    await expect(block(page).getByRole("button", { name: "Скопировано" })).toBeVisible();
  });

  test("sees since when anybody has looked, on the phone as well", async ({ page, context, core, phone }) => {
    const since = new Date(Date.now() - 40 * 60_000);
    core.pauses = { since: since.toISOString(), pauses: [{ from: new Date(Date.now() - 60_000).toISOString(), to: new Date(Date.now() - 22_000).toISOString(), why: "line", load: 0 }] };
    core.outside = { step: "open", address: ADDRESS };
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/settings/devices`);
    await expect(block(page)).toContainText(/С \d\d:\d\d Mac был недоступен один раз: 38 с\./);
    await expect(block(page)).toContainText("Если на нём включён VPN, дело скорее всего в нём.");
  });

  test("hears nothing about it before the Mac has looked", async ({ page, core }) => {
    core.outside = { step: "open", address: ADDRESS };
    core.pauses = { pauses: [] };
    await page.goto(`${core.url}/settings/devices`);
    await expect(block(page).getByText(ADDRESS)).toBeVisible();
    await expect(block(page)).not.toContainText(/недоступен|без перерывов/);
  });
});
