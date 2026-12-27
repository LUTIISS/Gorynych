import type { Heard } from "../mock/voice.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox, messages, sendButton } from "./steps.ts";
import {
  asked,
  finishButton,
  isHeard,
  LAST_PIECE,
  level,
  microphone,
  microphones,
  pretend,
  pullOut,
  refuseMicrophone,
  speak,
} from "./voice-steps.ts";
import { rows } from "./waiting-steps.ts";

test.beforeEach(({ page }) => pretend(page));

test("what is said becomes text at the cursor, and Command+Z takes it out in one step", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no cursor while one speaks");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).focus();
  await page.keyboard.type("Начало");
  await speak(page);
  await expect(messageBox(page)).toBeFocused();
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Начало Проверь, пожалуйста, вход.");
  // Only what was spoken goes, and not what was typed right before.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(messageBox(page)).toHaveValue("Начало");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(messageBox(page)).toHaveValue("Начало Проверь, пожалуйста, вход.");

  // In the middle there is a space on both sides, and one goes on typing right after the words.
  await messageBox(page).fill("Начало и конец");
  for (let step = 0; step < " и конец".length; step += 1) await page.keyboard.press("ArrowLeft");
  await speak(page);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Начало Проверь, пожалуйста, вход. и конец");
  await page.keyboard.type(" Да");
  await expect(messageBox(page)).toHaveValue("Начало Проверь, пожалуйста, вход. Да и конец");
});

test("the Mac gets the sound as it wants it, the language and the names that are likely to be said", async ({ page, core }) => {
  core.state.settings = { voiceLanguage: "auto", voiceWords: "Большой маяк\nLumenta, Полина" };
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Да.";
  };
  await page.goto(`${core.url}/chat/safari`);
  const begun = Date.now();
  await microphone(page).click();
  // The model is loaded while one speaks, not after it.
  await expect.poll(() => core.sent("POST /api/voice/ready").length).toBe(1);
  await isHeard(page);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Да.");
  expect(heard).toHaveLength(1);
  const [{ seconds, peak, language, words }] = heard as [Heard];
  expect(seconds).toBeGreaterThan(0.9);
  // On a busy Mac a second of the test is many seconds of speaking.
  expect(seconds).toBeLessThan((Date.now() - begun) / 1000 + 1);
  expect(peak).toBeGreaterThan(0.05);
  expect(language).toBe("auto");
  expect(words).toBe("Большой маяк, Lumenta, Полина, Claude, Codex, gorynych");
});

test("while one speaks, the level moves with the sound, and the message can still be edited", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Сначала");
  const before = await boxOf(page.locator("form"));
  await speak(page);
  // It takes the place of the usual row, and nothing moves.
  await expect(page.getByRole("group", { name: "Кто ответит" })).toHaveCount(0);
  await expect(sendButton(page)).toHaveCount(0);
  expect(await boxOf(page.locator("form"))).toEqual(before);
  const heights = () =>
    level(page).evaluate((box) => [...box.children].slice(0, 15).map((bar) => bar.getBoundingClientRect().height));
  expect(Math.max(...(await heights()))).toBeGreaterThan(6);
  await expect(page.getByRole("status").filter({ hasText: "Идёт запись" })).toBeAttached();
  await messageBox(page).fill("Сначала это");
  await expect(messageBox(page)).toHaveValue("Сначала это");
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Сначала это Проверь, пожалуйста, вход.");
  await expect(page.getByRole("group", { name: "Кто ответит" })).toBeVisible();
});

test("nobody is told that they are heard before the microphone runs", async ({ page, core }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Да.";
  };
  // WebKit gives the microphone at once, and then zeros until it really runs. A busy Mac needs a while to look at all of this.
  await pretend(page, { late: 4 });
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(page.getByText("Включаю микрофон")).toBeVisible();
  expect(await microphones(page)).toEqual(["live"]);
  await expect(finishButton(page)).toBeDisabled();
  await expect(page.getByRole("timer")).toHaveCount(0);

  await isHeard(page);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Да.");
  // The time goes from the first sound on, and what is written down begins with it.
  expect(heard[0]!.silence).toBeLessThan(0.1);
  expect(heard[0]!.peak).toBeGreaterThan(0.1);
});

test("the microphone is asked for alone, without the help for calls that takes macOS seconds to set up", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  expect(await asked(page)).toEqual([
    { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } },
  ]);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
});

test("a microphone that goes before it was ever heard is told about, and what it has heard before it goes is kept", async ({ page, core }) => {
  await pretend(page, { late: 1.5 });
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(page.getByText("Включаю микрофон")).toBeVisible();
  await pullOut(page);
  await expect(page.getByRole("alert").filter({ hasText: "Микрофон молчит." })).toBeVisible();
  expect(core.sent(LAST_PIECE)).toHaveLength(0);

  await page.getByRole("button", { name: "Ещё раз" }).click();
  await isHeard(page);
  await pullOut(page);
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
});

test("the microphone is let go the moment the recording ends, however it ends", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  expect(await microphones(page)).toEqual(["live"]);
  const letGo = core.hold(LAST_PIECE);
  await finishButton(page).click();
  await expect(page.getByText("Распознаю")).toBeVisible();
  expect(await microphones(page)).toEqual(["ended"]);
  letGo();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");

  await speak(page);
  await page.getByRole("button", { name: "Отмена" }).click();
  await expect(microphone(page)).toBeVisible();
  expect(await microphones(page)).toEqual(["ended", "ended"]);
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  expect(core.sent(LAST_PIECE)).toHaveLength(1);

  // Away to another chat, with the microphone still on.
  await speak(page);
  if (isMobile) await page.getByRole("link", { name: "Назад" }).click();
  else await page.getByRole("complementary").getByRole("link", { name: /Загрузка видео/ }).click();
  await expect.poll(() => microphones(page)).toEqual(["ended", "ended", "ended"]);
});

test("words that come when the chat has been left wait in its draft", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chats`);
  await page.getByRole("main").getByRole("link", { name: /Подложка вкладки/ }).click();
  await messageBox(page).fill("Начал.");
  await speak(page);
  const letGo = core.hold(LAST_PIECE);
  await finishButton(page).click();
  await expect(page.getByText("Распознаю")).toBeVisible();
  await page.goBack();
  await page.getByRole("main").getByRole("link", { name: /Загрузка видео/ }).click();
  await expect(microphone(page)).toBeVisible();
  const answered = page.waitForResponse((response) => response.url().includes(LAST_PIECE));
  letGo();
  await answered;
  await expect(messageBox(page)).toHaveValue("");
  await page.goBack();
  await page.getByRole("main").getByRole("link", { name: /Подложка вкладки/ }).click();
  await expect(messageBox(page)).toHaveValue("Начал. Проверь, пожалуйста, вход.");
  if (isMobile) await expect(messageBox(page)).not.toBeFocused();
});

test("Enter ends and writes down, Escape throws away", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has buttons for it");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Раз.");
  await speak(page);
  await page.keyboard.press("Enter");
  await expect(messageBox(page)).toHaveValue("Раз. Проверь, пожалуйста, вход.");
  // The first Enter was about the recording, and the next one sends.
  expect(core.sent("/messages")).toHaveLength(0);
  await page.keyboard.press("Enter");
  await expect(messages(page).last()).toContainText("Раз. Проверь, пожалуйста, вход.");
  await expect(messageBox(page)).toHaveValue("");

  await speak(page);
  await page.keyboard.press("Escape");
  await expect(microphone(page)).toBeVisible();
  // The same from anywhere on the page, not only from the field.
  await microphone(page).click();
  await isHeard(page);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(messageBox(page)).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(microphone(page)).toBeVisible();
  expect(core.sent(LAST_PIECE)).toHaveLength(1);
  // An early Enter does not send the message without the words that are on their way.
  await messageBox(page).fill("Два.");
  await speak(page);
  const letGo = core.hold(LAST_PIECE);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Распознаю")).toBeVisible();
  await page.keyboard.press("Enter");
  letGo();
  await expect(messageBox(page)).toHaveValue("Два. Проверь, пожалуйста, вход.");
  expect(core.sent("/messages")).toHaveLength(1);
});

test("Command+D begins and ends, and held down it records for as long as it is held", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no such keys");
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+d");
  await isHeard(page);
  await page.keyboard.press("ControlOrMeta+d");
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");

  // macOS tells only that Command has come up, and nothing about the other key.
  const mac = await page.evaluate(() => /Mac/.test(navigator.userAgent));
  const [name, code] = mac ? ["Meta", "MetaLeft"] : ["Control", "ControlLeft"];
  const send = (type: string, key: string, place: string, repeat = false) =>
    page.evaluate(
      ([type, key, code, repeat, mac]) =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent(type, { key, code, repeat, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true }),
        ),
      [type, key, place, repeat, mac] as const,
    );
  // The place of the key counts, not the letter: in the Russian layout it is "в".
  await send("keydown", "в", "KeyD");
  await send("keydown", "в", "KeyD", true);
  await isHeard(page);
  await send("keyup", name!, code!);
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход. Проверь, пожалуйста, вход.");

  // Something else is open over the message: it comes first.
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      if (event.code === "KeyD") document.title = event.defaultPrevented ? "kept from the browser" : "a bookmark is offered";
    });
  });
  await page.keyboard.press("ControlOrMeta+d");
  await expect(page).toHaveTitle("kept from the browser");
  await page.waitForTimeout(300);
  expect(await microphones(page)).toHaveLength(2);
});

test("speaking has keys of its own when the person wants others, and is found by its name", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no such keys");
  core.state.settings = { keys: { dictate: "alt+Space" } };
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeFocused();
  await expect(microphone(page)).toHaveAttribute("title", /^Надиктовать, (⌥Space|Alt\+Space)$/);
  await page.keyboard.down("Alt");
  await page.keyboard.down("Space");
  await isHeard(page);
  await page.keyboard.up("Space");
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  await page.keyboard.up("Alt");

  // From the search nothing is held down, so it goes on until it is ended.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("дикт");
  await page.keyboard.press("Enter");
  await isHeard(page);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход. Проверь, пожалуйста, вход.");
});

test("the next press at the same place ends, and a hasty one never throws away what was said", async ({ page, core }) => {
  for (const path of ["/new?project=gorynych", "/chat/safari"]) {
    await page.goto(core.url + path);
    const field = page.getByRole("textbox", { name: path.startsWith("/new") ? "С чего начать" : "Сообщение" });
    const { x, y, width, height } = await boxOf(microphone(page));
    const [middle, line] = [x + width / 2, y + height / 2];
    await page.mouse.click(middle, line);
    await isHeard(page);
    await page.mouse.click(middle, line);
    await expect(field, path).toHaveValue("Проверь, пожалуйста, вход.");

    // Two presses instead of one at the button that ends.
    await page.mouse.click(middle, line);
    await isHeard(page);
    const done = await boxOf(finishButton(page));
    await page.mouse.dblclick(done.x + done.width / 2, done.y + done.height / 2);
    await expect(field, path).toHaveValue("Проверь, пожалуйста, вход. Проверь, пожалуйста, вход.");
  }
});

test("silence is no mistake", async ({ page, core }) => {
  core.onVoice = () => "";
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Было");
  await speak(page);
  await finishButton(page).click();
  const words = page.getByRole("status").filter({ hasText: "Ничего не услышал" });
  await expect(words).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("Было");
  // Nothing stands in the way of the next try, and the words go by themselves.
  await expect(microphone(page)).toBeEnabled();
  await expect(sendButton(page)).toBeEnabled();
  await expect(words).toHaveCount(0);
});

test("the words appear in the field while one speaks, and the bar stays where it was", async ({ page, core }) => {
  const understood = page.locator("[data-understood]");
  for (const path of ["/new", "/chat/safari"]) {
    core.ears.along = () => "";
    await page.goto(core.url + path);
    await speak(page);
    await expect(understood).toHaveCount(0);
    await expect(page.getByText("Говори, слова появятся здесь")).toBeVisible();
    const before = await boxOf(finishButton(page));
    core.ears.along = () => "Открой страницу настроек.";
    await expect(understood).toHaveText("Открой страницу настроек.");
    core.ears.along = () => "Открой страницу настроек, убери лишние кнопки и проверь, что на телефоне ничего не съезжает. ".repeat(4) + "Потом";
    await expect(understood).toContainText("Потом");
    // The newest words are seen, however many there are, and nothing that one presses has moved.
    const [field, last] = [await boxOf(page.locator("textarea").first()), await boxOf(page.locator("[data-cursor]"))];
    expect(last.y, path).toBeGreaterThan(field.y);
    expect(last.y + last.height, path).toBeLessThanOrEqual(field.y + field.height);
    const after = await boxOf(finishButton(page));
    expect([after.x, after.y].map(Math.round), path).toEqual([before.x, before.y].map(Math.round));

    await finishButton(page).click();
    await expect(page.getByRole("textbox", { name: path === "/new" ? "С чего начать" : "Сообщение" })).toHaveValue("Проверь, пожалуйста, вход.");
    await expect(understood).toHaveCount(0);
  }
  // The next one begins with nothing of it.
  core.ears.along = () => "";
  await speak(page);
  await expect(understood).toHaveCount(0);
});

test("what is said stands at the cursor before it is written there, and what was typed can go on being typed", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no cursor while one speaks");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Сначала. Потом.");
  for (let step = 0; step < " Потом.".length; step += 1) await page.keyboard.press("ArrowLeft");
  core.ears.along = () => "Проверь вход";
  await speak(page);
  const whole = page.locator("[data-understood]").locator("..");
  await expect(whole).toHaveText(/^Сначала\. Проверь вход\s*Потом\.[\s\u200b]*$/);
  await expect(messageBox(page)).toHaveValue("Сначала. Потом.");
  await page.keyboard.type(" Да.");
  await expect(whole).toHaveText(/^Сначала\. Да\. Проверь вход\s*Потом\.[\s\u200b]*$/);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Сначала. Да. Проверь, пожалуйста, вход. Потом.");
  await expect(page.locator("[data-understood]")).toHaveCount(0);
});

test("a way that breaks while one speaks, and a Mac that begins anew, cost nobody a word", async ({ page, core }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Всё здесь.";
  };
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  core.failures.push({ request: "POST /api/voice", how: "drop", times: 2 });
  await expect(page.getByRole("timer")).toHaveText("0:03", { timeout: 15_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  core.ears.forget();
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Всё здесь.");
  expect(heard).toHaveLength(1);
  expect(heard[0]!.seconds).toBeGreaterThan(2.9);
  expect(heard[0]!.language).toBe("ru");
});

test("what could not be written down is kept, and the person can try again", async ({ page, core }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Нашлось.";
  };
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  // For longer than anybody wants to wait.
  core.failures.push({ request: "POST /api/voice", how: "drop", times: 1000 });
  await finishButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Нет связи с Mac." })).toBeVisible({ timeout: 25_000 });
  core.failures.splice(0, 1, { request: "POST /api/voice", how: "refuse", problem: "Не получилось распознать речь." });
  await page.getByRole("button", { name: "Ещё раз" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не получилось распознать речь." })).toBeVisible();
  await page.getByRole("button", { name: "Ещё раз" }).click();
  await expect(messageBox(page)).toHaveValue("Нашлось.");
  expect(heard).toHaveLength(1);
  expect(heard[0]!.seconds).toBeGreaterThan(0.9);
  expect(await microphones(page)).toHaveLength(1);
});

test("what is thrown away is forgotten on the Mac as well", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect.poll(() => core.ears.count).toBe(1);
  await page.getByRole("button", { name: "Отмена" }).click();
  await expect.poll(() => core.ears.count).toBe(0);

  await speak(page);
  core.failures.push({ request: "POST /api/voice", how: "refuse", problem: "Не хватило памяти.", times: 2 });
  await finishButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не хватило памяти." })).toBeVisible();
  await page.getByRole("button", { name: "Убрать" }).click();
  await expect(microphone(page)).toBeVisible();
  await expect(messageBox(page)).toHaveValue("");
  await expect.poll(() => core.ears.count).toBe(0);
});

test("when the Mac still reads its model, that is what is said", async ({ page, core }) => {
  core.ears.isLoading = true;
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  const letGo = core.hold(LAST_PIECE);
  await finishButton(page).click();
  await expect(page.getByText("Загружаю модель, это только в начале")).toBeVisible();
  letGo();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
});

test("whoever has left the field finds the words at its end, and keeps the place they are at", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no cursor while one speaks");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Раз два");
  await messageBox(page).press("ArrowLeft");
  await speak(page);
  await page.getByRole("complementary").getByRole("button", { name: /^Найти/ }).focus();
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Раз два Проверь, пожалуйста, вход.");
  await expect(messageBox(page)).not.toBeFocused();
});

test("on a phone the keyboard does not come up, and the words go to the end", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "only a touch screen has such a keyboard");
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect(messageBox(page)).not.toBeFocused();
  await finishButton(page).tap();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  await expect(messageBox(page)).not.toBeFocused();
  // With the keyboard open already, it stays, and the cursor counts.
  await messageBox(page).fill("");
  await messageBox(page).tap();
  await microphone(page).tap();
  await isHeard(page);
  await finishButton(page).tap();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  await expect(messageBox(page)).toBeFocused();
});

test("a new chat is spoken into as well, and begins at once when that is wanted", async ({ page, core }) => {
  core.state.settings = { voiceSends: true };
  await page.goto(`${core.url}/new?project=studio-site`);
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("studio-site");
  await speak(page);
  await finishButton(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Проверь, пожалуйста, вход." })).toBeVisible();
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({ projectId: "studio-site", text: "Проверь, пожалуйста, вход." });
  const { path } = core.sent("?at=0&")[0]!;
  expect(new URL(path, core.url).searchParams.get("words")).toBe("Claude, Antigravity, studio-site");

  // The same in a chat: the words go off together with what was there. Everybody is at work by now, so they wait.
  await messageBox(page).fill("И ещё.");
  await speak(page);
  await finishButton(page).click();
  await expect(rows(page)).toContainText("И ещё. Проверь, пожалуйста, вход.");
  await expect(messageBox(page)).toHaveValue("");
});

test("where the Mac cannot write speech down yet, the button offers to fetch what is missing", async ({ page, core }) => {
  core.state.voice = { ready: false, size: 574_041_195 };
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  const panel = page.getByRole("dialog", { name: "Голосовой ввод" });
  await expect(panel).toContainText("звук с него никуда не уходит");
  await expect(panel).toContainText("574 МБ");
  expect(await microphones(page)).toEqual([]);

  await panel.getByRole("button", { name: "Скачать" }).click();
  await expect(panel.getByText("Скачано 0%")).toBeVisible();
  core.setVoice({ fetched: 42 });
  await expect(panel.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
  // Closed, it goes on, and the button shows how far it is.
  await microphone(page).click();
  await expect(panel).toHaveCount(0);
  await expect(microphone(page)).toHaveAttribute("title", "Скачано 42%");
  core.setVoice({ fetched: undefined, problem: "Модель не скачалась. Проверь интернет и попробуй ещё раз" });
  await microphone(page).click();
  await expect(panel.getByRole("alert")).toHaveText("Модель не скачалась. Проверь интернет и попробуй ещё раз");
  await panel.getByRole("button", { name: "Повторить" }).click();
  await expect(panel.getByText("Скачано 0%")).toBeVisible();
  expect(core.sent("POST /api/voice/model")).toHaveLength(2);
  core.setVoice({ ready: true, fetched: undefined });
  await expect(panel.getByText("Голосовой ввод готов, можно говорить.")).toBeVisible();
  await microphone(page).click();
  await expect(panel).toHaveCount(0);
  await isHeard(page);
});

test("when the model has come behind the back of the person, the button says so once", async ({ page, core }) => {
  core.state.voice = { ready: false, fetched: 99, size: 574_041_195 };
  await page.goto(`${core.url}/chat/safari`);
  await expect(microphone(page)).toHaveAttribute("title", "Скачано 99%");
  core.setVoice({ ready: true, fetched: undefined });
  await expect(page.getByRole("status").filter({ hasText: "Голосовой ввод готов" })).toBeVisible();
  await page.reload();
  await expect(microphone(page)).toBeVisible();
  await expect(page.getByText("Голосовой ввод готов")).toHaveCount(0);
});

for (const [name, words] of [
  ["NotAllowedError", /^Браузер не дал микрофон\. Разреши его этой странице/],
  ["NotFoundError", "Микрофон не найден. Подключи его и попробуй ещё раз."],
  ["NotReadableError", /^Микрофон молчит\./],
] as const) {
  test(`without a microphone there are words for it: ${name}`, async ({ page, core }) => {
    await refuseMicrophone(page, name);
    await page.goto(`${core.url}/chat/safari`);
    await microphone(page).click();
    const reason = page.getByRole("alert").filter({ hasText: words });
    await expect(reason).toBeVisible();
    if (name === "NotAllowedError" && (await page.evaluate(() => navigator.userAgent.includes("Macintosh")))) {
      await expect(reason).toContainText("Системные настройки, Конфиденциальность и безопасность, Микрофон");
    }
    // The message can be written and sent as ever.
    await messageBox(page).fill("Напишу руками");
    await page.getByRole("button", { name: "Убрать" }).click();
    await sendButton(page).click();
    await expect(messages(page).last()).toContainText("Напишу руками");
  });
}

test("a page that cannot have a microphone has no button for it", async ({ page, core }) => {
  // So it is when the page is opened without https by the address of the Mac.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "mediaDevices", { value: undefined }));
  await page.goto(`${core.url}/chat/safari`);
  await expect(sendButton(page)).toBeVisible();
  await expect(microphone(page)).toHaveCount(0);
});

test("the row still has room for everything in the smallest window", async ({ page, core, viewport }) => {
  await page.setViewportSize({ width: 320, height: viewport!.height });
  await page.goto(`${core.url}/chat/cases`);
  await expect(microphone(page)).toBeInViewport({ ratio: 1 });
  await expect(sendButton(page)).toBeInViewport({ ratio: 1 });
  await speak(page);
  for (const one of [page.getByRole("button", { name: "Отмена" }), level(page), page.getByRole("timer"), finishButton(page)]) {
    await expect(one).toBeInViewport({ ratio: 1 });
  }
  expect((await boxOf(level(page))).width).toBeGreaterThan(isWide(viewport?.width) ? 40 : 20);
  await page.getByRole("button", { name: "Отмена" }).click();
});
