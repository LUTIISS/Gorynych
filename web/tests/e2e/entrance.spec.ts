import type { Page } from "@playwright/test";
import { install, letIn, test } from "./face-steps.ts";
import { device } from "../mock/core.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { strangerScreens } from "./entrance-places.ts";
import { expect } from "./setup.ts";

const PASSWORD = "зелёный чайник поёт";
const STRANGER = "Это устройство не подключено";

const heading = (page: Page, name: string) => page.getByRole("heading", { name });
const question = (page: Page) => page.getByRole("dialog", { name: "Впустить новое устройство?" });
const password = (page: Page) => page.getByLabel("Пароль", { exact: true });
const enter = (page: Page) => page.getByRole("button", { name: "Войти", exact: true });
const guestLine = (page: Page) => page.getByText(/^Ты здесь гость, ещё \d+ мин$|^Ты здесь гость, ещё 1 ч$/);

test.describe("at a computer of somebody else", () => {
  test.beforeEach(async ({ context, core }) => {
    await context.clearCookies();
    core.entrance.set(PASSWORD);
  });

  test("the number on the screen lets a guest in for an hour, and he can leave before", async ({ page, core }) => {
    await page.goto(core.phoneUrl);
    await expect(heading(page, STRANGER)).toBeVisible();
    await password(page).fill(PASSWORD);
    await page.getByRole("checkbox", { name: /Забыть этот компьютер через час/ }).check();
    await enter(page).click();
    await expect(heading(page, "Подтверди на телефоне")).toBeVisible();
    await expect(page.getByText("Число 47")).toBeAttached();
    await expect(page.getByText(/^Вопрос ждёт ещё (3:00|2:\d\d)$/)).toBeVisible();
    expect(core.entrance.waits).toMatchObject({ guest: true, name: "Chrome на Windows" });
    core.entrance.end("yes");
    await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
    await expect(guestLine(page)).toBeVisible();

    // Nothing of the entrance is for a guest, and it does not hear who else knocks.
    await page.goto(`${core.phoneUrl}/settings/devices`);
    await expect(page.getByText("iPad на кухне")).toBeVisible();
    await expect(page.getByText("Вход без телефона")).toHaveCount(0);
    core.entrance.knock("Safari на Mac", false);
    await page.waitForTimeout(300);
    await expect(question(page)).toHaveCount(0);
    expect(core.sent("GET /api/entrance")).toEqual([]);

    await page.getByRole("button", { name: "Выйти" }).click();
    await page.getByRole("alertdialog", { name: "Выйти с этого компьютера?" }).getByRole("button", { name: "Выйти" }).click();
    await expect(heading(page, STRANGER)).toBeVisible();
    await expect(page.getByText("iPad на кухне")).toHaveCount(0);
  });

  test("whoever stays goes on as with a link, and makes a key", async ({ page, core }) => {
    await page.goto(core.phoneUrl);
    await page.getByRole("checkbox", { name: /Забыть этот компьютер через час/ }).uncheck();
    await password(page).fill(PASSWORD);
    await password(page).press("Enter");
    await expect(heading(page, "Подтверди на телефоне")).toBeVisible();
    core.entrance.end("yes");
    await expect(heading(page, "Подключить это устройство")).toBeVisible();
    await page.getByRole("button", { name: "Понимаю, подключить" }).click();
    await expect(heading(page, "Осталось подтвердить, что это ты")).toBeVisible();
  });

  test("without the phone a code does, and then one says what is lost", async ({ page, core }) => {
    const [code] = core.entrance.codes;
    await page.goto(core.phoneUrl);
    await page.getByRole("checkbox", { name: /Забыть этот компьютер через час/ }).check();
    await password(page).fill(PASSWORD);
    await enter(page).click();
    // The phone was meant to be in the pocket, and is not. Nobody types the password again for that.
    await page.getByRole("button", { name: "Ввести код" }).click();
    await expect(heading(page, "Войти по паролю и коду")).toBeVisible();
    await expect(password(page)).toHaveValue(PASSWORD);
    await expect(page.getByLabel("Код восстановления")).toBeFocused();
    await page.getByLabel("Код восстановления").fill(code!.code.toLowerCase().replace(/(.{4})/g, "$1 "));
    await enter(page).click();
    const lost = page.getByRole("dialog", { name: "Что из этого потерялось?" });
    await expect(lost.getByRole("listitem")).toHaveCount(core.devices.length);
    await lost.getByRole("button", { name: "Отключить iPad на кухне" }).click();
    await expect(lost.getByText("Отключено")).toBeVisible();
    expect(core.devices.map(({ name }) => name)).not.toContain("iPad на кухне");
    await lost.getByRole("button", { name: "Готово" }).click();
    await expect(guestLine(page)).toBeVisible();
  });

  test("a no does not say what was wrong, and after five of them how long to wait", async ({ page, core }) => {
    await page.goto(core.phoneUrl);
    await password(page).fill("неверный пароль");
    for (let time = 1; time <= 5; time += 1) {
      await enter(page).click();
      await expect(page.getByText("Не подошло")).toBeVisible();
      await expect.poll(() => core.sent("POST /api/entrance/enter").length).toBe(time);
    }
    await expect(page.getByText("Следующая попытка через 15 мин. Буквы с телефона и код восстановления подойдут и сейчас.")).toBeVisible();
    // And so it is.
    await page.getByRole("button", { name: "Телефона нет, есть код" }).click();
    await page.getByRole("checkbox", { name: /Забыть этот компьютер через час/ }).check();
    await password(page).fill(PASSWORD);
    await page.getByLabel("Код восстановления").fill(core.entrance.codes[1]!.code);
    await enter(page).click();
    await expect(page.getByRole("dialog", { name: "Что из этого потерялось?" })).toBeVisible();
  });

  for (const [why, title] of [
    ["not_me", "Не впустили"],
    ["wrong_number", "Нажали другое число"],
    ["late", "Никто не ответил"],
    ["replaced", "Теперь спрашивают не про этот экран"],
  ] as const) {
    test(`it is said why nobody was let in: ${why}`, async ({ page, core }) => {
      await page.goto(core.phoneUrl);
      await password(page).fill(PASSWORD);
      await enter(page).click();
      await expect(heading(page, "Подтверди на телефоне")).toBeVisible();
      core.entrance.end(why);
      await expect(heading(page, title)).toBeVisible();
      await page.getByRole("button", { name: "Попробовать ещё раз" }).click();
      await expect(password(page)).toHaveValue("");
    });
  }

  test("a line that breaks while it waits does not end the question", async ({ page, core }) => {
    await page.goto(core.phoneUrl);
    await password(page).fill(PASSWORD);
    core.failures.push({ request: "POST /api/entrance/wait", how: "drop" });
    await enter(page).click();
    await expect.poll(() => core.sent("POST /api/entrance/wait").length, { timeout: 10_000 }).toBeGreaterThan(1);
    core.entrance.end("wrong_number");
    await expect(heading(page, "Нажали другое число")).toBeVisible();
  });

  test("letters from the phone need no password and bring what the phone has said, and the same line takes a whole link", async ({ page, core }) => {
    core.codes.add("a1b2c3d4e5f6");
    const { letters } = core.entrance.lettersFor("a1b2c3d4e5f6", true);
    await page.goto(core.phoneUrl);
    const field = page.getByLabel("Буквы или ссылка");
    await field.fill("привет");
    await page.getByRole("button", { name: "Продолжить" }).click();
    await expect(page.getByText("Это не похоже ни на буквы, ни на ссылку")).toBeVisible();
    await field.fill("22222 22222");
    await page.getByRole("button", { name: "Продолжить" }).click();
    await expect(page.getByText("Не подошло")).toBeVisible();
    // This tick is for the password. It would like to stay, and is not asked.
    await page.getByRole("checkbox", { name: "Забыть этот компьютер через час" }).uncheck();
    await field.fill(letters.toLowerCase());
    await page.getByRole("button", { name: "Продолжить" }).click();
    await expect(guestLine(page)).toBeVisible();
    expect(core.codes.has("a1b2c3d4e5f6"), "the link is used up with them").toBe(false);
  });

  test("letters that shall bring somebody who stays lead on to a key", async ({ page, core }) => {
    core.codes.add("a1b2c3d4e5f6");
    const { letters } = core.entrance.lettersFor("a1b2c3d4e5f6", false);
    await page.goto(core.phoneUrl);
    await page.getByLabel("Буквы или ссылка").fill(letters);
    await page.getByRole("button", { name: "Продолжить" }).click();
    await expect(heading(page, "Подключить это устройство")).toBeVisible();
  });

  test("a browser that forgets the person in an hour is not asked to keep the password", async ({ page, core }) => {
    await page.goto(core.phoneUrl);
    const [field, tick] = [password(page), page.getByRole("checkbox", { name: "Забыть этот компьютер через час" })];
    await tick.check();
    await expect(field).toHaveAttribute("autocomplete", "off");
    await expect(page.locator("input[name=username]")).toHaveCount(0);
    await tick.uncheck();
    await expect(field).toHaveAttribute("autocomplete", "current-password");
    await expect(page.locator("input[name=username]")).toHaveCount(1);
  });

  test("a guest who came another way and the other browser of a lost phone stand in the question about what is lost", async ({ page, core }) => {
    const [code] = core.entrance.codes;
    core.devices.push(device("phone", "iPhone в поезде", { brought: ["laptop"] }), device("laptop", "Chrome на Windows", { by: "phone" }), device("old", "Firefox на Linux", { by: "gone" }));
    core.entrance.guests.set("guest-another", { id: "another", name: "Edge на Windows", since: Date.now(), ends: Date.now() + 40 * 60_000, byCode: false, by: "phone" });
    await page.goto(core.phoneUrl);
    await password(page).fill(PASSWORD);
    await page.getByRole("button", { name: "Телефона нет, есть код" }).click();
    await page.getByLabel("Код восстановления").fill(code!.code);
    await page.getByRole("checkbox", { name: "Забыть этот компьютер через час" }).check();
    await enter(page).click();
    const lost = page.getByRole("dialog", { name: "Что из этого потерялось?" });
    const line = (name: string) => lost.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    await expect(line("Edge на Windows")).toContainText(/Гость, ещё (40|39) мин.*Впустили с «iPhone в поезде»/);
    await expect(line("Chrome на Windows")).toContainText("Впустили с «iPhone в поезде»");
    await expect(line("Firefox на Linux")).toContainText("Впустили с устройства, которого здесь уже нет");
    // The guest goes with the phone that has let him in. Whoever stays has to be taken off by the person.
    await lost.getByRole("button", { name: "Отключить iPhone в поезде", exact: true }).click();
    await expect(line("iPhone в поезде").getByText("Отключено")).toBeVisible();
    await expect(line("Edge на Windows").getByText("Отключено")).toBeVisible();
    await expect(line("Chrome на Windows").getByRole("button")).toBeVisible();
  });
});

for (const language of ["ru", "en"] as const) {
  test.describe(`the screens of whoever comes from outside, ${language}`, () => {
    test.use({ language });

    for (const [index, { name, part }] of strangerScreens().entries()) {
      test(`everybody can read and reach everything at any width: ${name}`, async ({ page, core, context, isMobile }) => {
        await context.clearCookies();
        await page.goto(core.phoneUrl);
        // The words are chosen when the test runs, and not before.
        await strangerScreens()[index]!.act(page, core);
        for (const width of [320, 390, 834, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          // A page that was wide a moment ago needs one to become narrow.
          await expect.poll(() => pastTheEdge(page), `${name}, ${width} px`).toEqual({ past: [], sideways: [] });
          if (isMobile) await expect.poll(() => tooSmall(page), `${name}, ${width} px, for a finger`).toEqual([]);
        }
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
          expect.soft(await hindrances(page, part), `${name}, ${colorScheme}`).toEqual([]);
        }
        if (language === "en") expect.soft(await inRussian(page), name).toEqual([]);
      });
    }
  });
}

test.describe("on a device that is connected", () => {
  test("the question lies over every page, and the right number lets the other one in after a face", async ({ page, context, core, phone }) => {
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/board`);
    await expect(page.getByRole("heading", { name: "Доска" })).toBeVisible();
    core.pass(6);
    core.entrance.set(PASSWORD);
    core.entrance.knock("Chrome на Windows", true);
    const dialog = question(page);
    await expect(dialog).toContainText("Chrome на Windows, пароль верный.");
    await expect(dialog).toContainText("Побудет час и забудется.");
    await expect(dialog).toContainText("Твоего числа здесь нет? Значит, входишь не ты.");
    // A page that hands on everything can show the number as well, but not this.
    await expect(dialog).toContainText(`Адрес на том экране должен быть ${new URL(core.phoneUrl).host}.`);
    phone.mood = "agrees";
    await dialog.getByRole("group", { name: "Какое число на его экране?" }).getByRole("button", { name: "47" }).click();
    await expect(page.getByText("Впустили: Chrome на Windows")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(core.entrance.waits?.state).toBe("yes");
    // The first one was stopped at the door, and went once more after the face.
    expect(core.sent("POST /api/entrance/answer")).toHaveLength(2);
  });

  test("another number lets nobody in and says so", async ({ page, core }) => {
    core.entrance.set(PASSWORD);
    core.entrance.knock("Firefox на Linux", false);
    await page.goto(core.url);
    const dialog = question(page);
    await expect(dialog).toContainText("Останется подключённым.");
    await dialog.getByRole("button", { name: "12" }).click();
    const wrong = page.getByRole("dialog", { name: "На том экране другое число" });
    await expect(wrong).toContainText("Никого не впустили.");
    expect(core.entrance.waits?.state).toBe("wrong_number");
    await wrong.getByRole("button", { name: "Закрыть" }).last().click();
    await expect(wrong).toHaveCount(0);
  });

  test("this is not me shuts the door and leads to another password", async ({ page, core }) => {
    core.app = { atLogin: false, notices: true };
    core.entrance.set(PASSWORD);
    core.entrance.knock("Chrome на Windows", true);
    await page.goto(core.url);
    await question(page).getByRole("button", { name: "Это не я" }).click();
    const shut = page.getByRole("dialog", { name: "Никого не впустили" });
    await expect(shut).toContainText("знает пароль для входа.");
    await shut.getByRole("button", { name: "Новый пароль" }).click();
    const dialog = page.getByRole("dialog", { name: "Новый пароль" });
    await dialog.getByLabel("Новый пароль").fill("другой чайник свистит");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Пароль сменён")).toBeVisible();
    expect(core.entrance.shut).toBe(false);
    await expect(page.getByText("На вопрос о новом устройстве ответили")).toHaveCount(0);
  });

  test("put away it stays open and comes back, and it goes when somebody else has answered", async ({ page, core }) => {
    core.entrance.set(PASSWORD);
    await page.goto(`${core.url}/settings/devices`);
    await expect(page.getByText("Коды восстановления")).toBeVisible();
    core.entrance.knock("Chrome на Windows", true);
    await question(page).press("Escape");
    await expect(question(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Показать", exact: true }).click();
    await expect(question(page)).toBeVisible();
    await question(page).press("Escape");
    await page.getByRole("button", { name: "Ответить" }).click();
    await expect(question(page)).toBeVisible();
    // A second one takes the place of the first, and that is said.
    core.entrance.knock("Safari на Mac", false);
    await expect(question(page)).toContainText("Только что с этим паролем пришёл ещё");
    core.entrance.end("not_me");
    await expect(question(page)).toHaveCount(0);
  });

  test("an answer that comes too late is told", async ({ page, core }) => {
    core.entrance.set(PASSWORD);
    core.entrance.knock("Chrome на Windows", true);
    await page.goto(core.url);
    await expect(question(page)).toBeVisible();
    core.failures.push({ request: "POST /api/entrance/answer", how: "refuse", code: "over", problem: "На этот вопрос уже ответили, или время вышло", status: 410 });
    await question(page).getByRole("button", { name: "47" }).click();
    await expect(page.getByRole("dialog", { name: "Вопрос закрыт" })).toContainText("На него уже ответили, или прошло три минуты.");
  });
});

test.describe("the letters beside a link", () => {
  const link = (page: Page) => page.getByRole("dialog", { name: "Подключить устройство" });
  const tick = (page: Page) => link(page).getByRole("checkbox", { name: "Забыть тот компьютер через час" });

  test("on the phone they bring an hour until the person says that the other one stays", async ({ page, context, core, phone }) => {
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/settings/devices?open=device-link`);
    await expect(tick(page)).toBeChecked();
    await expect(link(page)).toContainText(core.entrance.letters!.letters.match(/.{5}/g)!.join(" "));
    // The Mac says no, and the tick says what is so.
    core.failures.push({ request: "PATCH /api/devices/link", how: "refuse", code: "over", problem: "Буквы больше не действуют", status: 410 });
    await tick(page).click();
    await expect(link(page).getByRole("alert")).toHaveText("Буквы больше не действуют");
    await expect(tick(page)).toBeChecked();
    core.pass(6);
    phone.mood = "agrees";
    await tick(page).click();
    await expect(tick(page)).not.toBeChecked();
    await expect(link(page).getByRole("alert")).toHaveCount(0);
    expect(core.entrance.letters!.guest).toBe(false);
  });

  test("on the Mac they bring somebody who stays, and an hour when the person wants that", async ({ page, core }) => {
    await page.goto(`${core.url}/settings/devices?open=device-link`);
    await expect(tick(page)).not.toBeChecked();
    await tick(page).click();
    await expect(tick(page)).toBeChecked();
    expect(core.entrance.letters!.guest).toBe(true);
  });
});

test.describe("in the settings", () => {
  const part = (page: Page) => page.getByRole("group", { name: "Вход без телефона" });
  const paper = (page: Page) => page.getByRole("dialog", { name: "Сохрани эти коды" });

  test("the first password comes with eight codes that are seen once, and nobody loses them by a slip", async ({ page, core }) => {
    core.app = { atLogin: false, notices: true };
    await page.goto(`${core.url}/settings/devices`);
    await expect(part(page)).toContainText("Не задан");
    await part(page).getByRole("button", { name: "Задать пароль" }).click();
    const dialog = page.getByRole("dialog", { name: "Пароль для входа" });
    const field = dialog.getByLabel("Новый пароль");
    const save = dialog.getByRole("button", { name: "Сохранить" });
    await expect(dialog).toContainText("Mac спросит палец или свой пароль");
    await expect(save).toBeDisabled();
    await field.fill("qwertyuiop");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Этот пароль есть в списках украденных. Возьми другой");
    core.entrance.finger = false;
    await field.fill(PASSWORD);
    await expect(field).toHaveAttribute("type", "password");
    await dialog.getByRole("button", { name: "Показать пароль" }).click();
    await expect(field).toHaveAttribute("type", "text");
    await save.click();
    await expect(dialog.getByRole("alert")).toHaveText("Mac не узнал тебя, поэтому всё осталось как было");
    core.entrance.finger = true;
    await save.click();
    await expect(paper(page).getByRole("listitem")).toHaveText(core.entrance.codes.map(({ code }) => code.match(/.{4}/g)!.join(" ")));

    await page.keyboard.press("Escape");
    await expect(paper(page).getByRole("alert")).toContainText("Коды ещё не сохранены");
    await paper(page).getByRole("checkbox", { name: "Коды сохранены" }).check();
    await paper(page).getByRole("button", { name: "Готово" }).click();
    await expect(paper(page)).toHaveCount(0);
    await expect(part(page)).toContainText("Осталось 8 из 8");
    await expect(part(page)).toContainText("Задан");
    // Opened again there is nothing of them any more.
    await part(page).getByRole("button", { name: "Новые коды" }).click();
    await expect(page.getByRole("dialog", { name: "Сделать новые коды?" })).toContainText("Прежние коды сразу перестанут действовать");
    await page.getByRole("button", { name: "Сделать новые" }).click();
    await expect(paper(page).getByRole("listitem")).toHaveCount(8);
  });

  test("on paper there are the codes, what they are for, and nothing else", async ({ page, core }) => {
    core.app = { atLogin: false, notices: true };
    core.outside = { step: "open", address: "https://hq.example.com" };
    core.entrance.set(PASSWORD);
    await page.goto(`${core.url}/settings/devices?open=codes`);
    await page.getByRole("button", { name: "Сделать новые" }).click();
    await expect(paper(page).getByRole("listitem")).toHaveCount(8);
    const kept = page.waitForEvent("download");
    await paper(page).getByRole("button", { name: "Скачать" }).click();
    // WebKit on Linux does not like the gap in it.
    expect((await kept).suggestedFilename()).toMatch(/^Коды[ _]Горыныча\.txt$/);
    await paper(page).getByRole("button", { name: "Напечатать" }).click();
    await expect.poll(() => core.sent("POST /api/app/print").length).toBe(1);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("[data-printed]")).toBeVisible();
    await expect(page.locator("[data-printed]")).toContainText("Открой https://hq.example.com на любом компьютере");
    await expect(page.locator("[data-printed]")).toContainText(core.entrance.codes[7]!.code.match(/.{4}/g)!.join(" "));
    expect(await page.locator("[data-printed]").textContent()).not.toContain(PASSWORD);
    await expect(paper(page)).toBeHidden();
    await expect(part(page)).toBeHidden();
  });

  test("the password is offered once when the way is open, and not now is an answer for good", async ({ page, core }) => {
    core.app = { atLogin: false, notices: true };
    core.outside = { step: "open", address: "https://hq.example.com" };
    await page.goto(`${core.url}/settings/devices`);
    const offer = page.getByText("А если телефона нет под рукой?");
    await expect(offer).toBeVisible();
    await page.getByRole("button", { name: "Не сейчас" }).click();
    await expect(offer).toHaveCount(0);
    await expect.poll(() => core.state.settings.passwordOffered).toBe(true);
    await page.reload();
    await expect(part(page)).toContainText("Не задан");
    await expect(offer).toHaveCount(0);
  });

  test("from a phone it is changed with the old one or a code, and the first one is for the Mac", async ({ page, context, core, phone }) => {
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/settings/devices`);
    await expect(part(page)).toContainText("Не задан");
    await expect(page.getByText("Первый пароль задают на самом Mac")).toBeVisible();
    await expect(part(page).getByRole("button")).toHaveCount(0);
    const [code] = core.entrance.set(PASSWORD);
    core.push({ type: "entrance" });
    await part(page).getByRole("button", { name: "Сменить пароль" }).click();
    const dialog = page.getByRole("dialog", { name: "Новый пароль" });
    await dialog.getByLabel("Новый пароль").fill("другой чайник свистит");
    await dialog.getByLabel("Старый пароль").fill("мимо");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Не подошло");
    await dialog.getByRole("button", { name: "Не помню пароль" }).click();
    await dialog.getByLabel("Код восстановления").fill(code!);
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Пароль сменён")).toBeVisible();
    await expect(part(page)).toContainText("Осталось 7 из 8, последний потрачен");
    expect(core.entrance.password).toBe("другой чайник свистит");
  });

  test("the password can be taken away, and with it the codes go", async ({ page, core }) => {
    core.app = { atLogin: false, notices: true };
    core.entrance.set(PASSWORD);
    await page.goto(`${core.url}/settings/devices`);
    await part(page).getByRole("button", { name: "Ещё о пароле" }).click();
    await page.getByRole("menuitem", { name: "Убрать пароль" }).click();
    await page.getByRole("dialog", { name: "Убрать пароль?" }).getByRole("button", { name: "Убрать пароль" }).click();
    await expect(page.getByText("Пароля больше нет")).toBeVisible();
    await expect(part(page)).toContainText("Не задан");
    await expect(part(page)).not.toContainText("Коды восстановления");
  });

  test("a guest stands in the list with the time that is left, and can be sent away", async ({ page, core }) => {
    await page.goto(`${core.url}/settings/devices`);
    core.entrance.guests.set("guest-x", { id: "g", name: "Chrome на Windows", since: Date.now(), ends: Date.now() + 42 * 60_000, byCode: false });
    core.push({ type: "devices" });
    const row = page.getByRole("listitem").filter({ hasText: "Chrome на Windows" });
    await expect(row).toContainText("Гость");
    await expect(row).toContainText(/Ещё 4[12] мин/);
    await row.getByRole("button", { name: "Отключить Chrome на Windows" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
    await expect(row).toHaveCount(0);
    expect(core.entrance.guests.size).toBe(0);
  });

  test("the letters stand beside the link, with the address where they are typed", async ({ page, core }) => {
    core.outside = { step: "open", address: "https://hq.example.com" };
    await page.goto(`${core.url}/settings/devices?open=device-link`);
    const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
    await expect(dialog.getByText("hq.example.com", { exact: true })).toBeVisible();
    await expect(dialog.getByText(core.entrance.letters!.letters.match(/.{5}/g)!.join(" "))).toBeVisible();
    await expect(dialog.getByText(/^Буквы действуют ещё (3:00|2:\d\d)$/)).toBeVisible();
  });
});

test("on the Home Screen of a phone the key comes first, and the password is there as well", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "only a phone has a Home Screen");
  await install(page);
  await page.goto(core.phoneUrl);
  await expect(heading(page, "Это ты?")).toBeVisible();
  await expect(password(page)).toBeVisible();
});
