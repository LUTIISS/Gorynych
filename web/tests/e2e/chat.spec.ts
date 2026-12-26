import { expect, isWide, test } from "./setup.ts";
import { catchCopies } from "./message-steps.ts";
import { boxOf, commandKey, lanes, leftBelow, messageBox, messages, send, sendButton, stop, stopSome } from "./steps.ts";

test("a message that was not delivered can be sent again with the same key", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/messages", how: "refuse", problem: "На диске нет места" });
  await send(page, "Дойди до Mac");

  const message = messages(page).filter({ hasText: "Дойди до Mac" });
  await expect(message).toContainText("Не доставлено. На диске нет места");
  await expect(messageBox(page)).toHaveValue("");
  await message.getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect(message).not.toContainText("Не доставлено");
  await expect(message).toHaveCount(1);

  const [first, second] = core.sent("/messages");
  expect(second!.body).toEqual(first!.body);
  expect(core.events.filter(({ body }) => body.kind === "user" && body.text === "Дойди до Mac")).toHaveLength(1);
});

test("a message that did arrive is never shown or stored twice, though its answer got lost", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/messages", how: "lose" });
  await send(page, "Только один раз");
  const message = messages(page).filter({ hasText: "Только один раз" });
  await expect.poll(() => core.sent("/messages").length).toBe(1);
  await expect(message).toHaveCount(1);
  await expect(message).not.toContainText("Не доставлено");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
});

test("words of the Mac about a refusal are shown, and the message can be put away", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/messages", how: "refuse", problem: "Выбери, кому отвечать" });
  await send(page, "Никому");
  const message = messages(page).filter({ hasText: "Никому" });
  await expect(message).toContainText("Не доставлено. Выбери, кому отвечать");
  await message.getByRole("button", { name: "Убрать" }).click();
  await expect(message).toHaveCount(0);
});

test("chips choose who answers, and the choice holds while the chat is open", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const chips = page.getByRole("group", { name: "Кто ответит" });
  const claude = chips.getByRole("button", { name: "Claude", exact: true });
  await expect(claude).toHaveAttribute("aria-pressed", "true");
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Claude и Codex");

  await claude.click();
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Codex");
  await send(page, "Только Codex");
  await expect(messages(page).last()).toContainText("Только Codex");
  const codexId = core.actor("safari", 1).id;
  await expect.poll(() => core.sent("/messages").at(-1)?.body.to).toEqual([codexId]);
  await expect(claude).toHaveAttribute("aria-pressed", "false");

  await chips.getByRole("button", { name: "Codex", exact: true }).click();
  await messageBox(page).fill("Некому");
  await expect(sendButton(page)).toBeDisabled();
});

test("on a phone everybody who could answer is in sight, by the mark and not by the name", async ({ page, core }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const chips = page.getByRole("group", { name: "Кто ответит" });
  await page.goto(`${core.url}/chat/safari`);
  await expect(chips.getByRole("button")).toHaveCount(2);
  const before = await boxOf(chips.getByRole("button").last());
  await send(page, "Начинайте");
  // Nobody has a button of its own, so no mark moves: one stands for all, where the message was sent.
  await expect(stopSome(page)).toBeVisible();
  expect(await boxOf(chips.getByRole("button").last())).toEqual(before);
  core.actor("safari", 1).finish();
  await expect(page.getByRole("button", { name: "Остановить: Claude" })).toBeVisible();
  await messageBox(page).fill("Ещё");
  await expect(sendButton(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Остановить/ })).toHaveCount(0);
  await messageBox(page).fill("");
  const row = await boxOf(chips);
  // Whole up to where the row fades out, also while the one before it is at work.
  const mark = await boxOf(chips.getByRole("button", { name: "Codex", exact: true }).locator("svg"));
  expect(mark.x + mark.width).toBeLessThan(row.x + row.width - 16);

  // Two accounts of one program have the same mark, and are told apart by a letter.
  await page.goto(`${core.url}/chat/cases`);
  await expect(chips.getByRole("button")).toHaveCount(3);
  await expect(chips.getByRole("button", { name: "Claude Работа", exact: true }).getByText("Р", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(chips.getByText("Р", { exact: true })).toBeHidden();
});

test("each member at work can be stopped, and the end is said in words", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("button", { name: /^Остановить/ })).toHaveCount(0);
  await send(page, "Начинайте");
  core.actor("safari", 0).write("Начал и не");
  await expect(lanes(page, "Claude").last()).toContainText("Начал и не");

  await stop(page, "Claude");
  await expect(lanes(page, "Claude").last()).toContainText("Остановлено");
  await expect(lanes(page, "Claude").last()).toContainText("Начал и не");
  await expect(page.getByRole("button", { name: "Остановить: Claude" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Остановить: Codex" })).toBeVisible();

  core.actor("safari", 1).finish("failed", "Лимит на 5 часов закончился.");
  await expect(lanes(page, "Codex").last()).toContainText("Не закончил. Лимит на 5 часов закончился.");
});

test("whoever has pressed as the answer ended by itself can stop the next one, which has begun at once", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there one button stands for all of them");
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Начинайте");
  // There is nothing to stop any more on the Mac, and the page has seen this member at work all the time.
  await page.route("**/api/members/*/stop", (route) => route.fulfill({ json: {} }));
  const press = page.getByRole("button", { name: "Остановить: Claude" });
  await press.click();
  await expect(press).toBeDisabled();
  await expect(press).toBeEnabled();
  await page.unroute("**/api/members/*/stop");
  await press.click();
  await expect(lanes(page, "Claude").last()).toContainText("Остановлено");
});

test("no name in the field runs from under the mouse, whoever begins or is done meanwhile", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a finger has no pointer that could be still there");
  await page.goto(`${core.url}/chat/cases`);
  const chips = page.getByRole("group", { name: "Кто ответит" });
  const names = chips.locator("[aria-pressed]");
  const stops = chips.getByRole("button", { name: /^Остановить/ });
  const places = () =>
    names.evaluateAll((all) =>
      all.map((one) => one.parentElement!.getBoundingClientRect()).map(({ x, width }) => [Math.round(x), Math.round(width)]),
    );
  await send(page, "Кто первый?");
  await expect(stops).toHaveCount(3);
  await names.last().hover();
  const before = await places();
  core.actor("cases", 0).finish();
  await expect(stops).toHaveCount(2);
  expect(await places()).toEqual(before);

  // Not even when nobody is left, until the mouse is away.
  for (const place of [1, 2]) core.actor("cases", place).finish();
  await expect(stops).toHaveCount(0);
  expect(await places()).toEqual(before);
  await messageBox(page).hover();
  await expect.poll(async () => (await places()).at(-1)![1]!).toBeLessThan(before.at(-1)![1]!);
});

test("an answer that has broken off goes on in its place with one press", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Начинайте");
  await expect(lanes(page, "Codex").last()).toContainText("Думает");
  const [claude, codex] = [core.actor("safari", 0), core.actor("safari", 1)];
  claude.say("Нашёл место");
  claude.finish("failed", "Горыныч перезапустился, и ответ оборвался");
  const lane = lanes(page, "Claude").last();
  await expect(lane).toContainText("Не закончил. Горыныч перезапустился, и ответ оборвался");
  const goOn = lane.getByRole("button", { name: "Продолжить: Claude" });

  // Without a connection it says so, and can be pressed again.
  core.failures.push({ request: "/again", how: "drop" });
  await goOn.click();
  await expect(page.getByText("Не получилось продолжить: Claude.")).toBeVisible();
  await expect(goOn).toBeEnabled();
  await goOn.click();
  await expect(goOn).toHaveCount(0);
  // What is being put right is no alarm any more.
  await expect(lane.locator(".bg-danger-tint")).toHaveCount(0);
  await expect(lane).toContainText("Не закончил.");
  claude.say("и починил");
  await expect(lane).toContainText("Нашёл место");
  await expect(lane).toContainText("и починил");
  await expect(messages(page).filter({ hasText: "Начинайте" })).toHaveCount(1);
  await expect(messages(page).last()).toContainText("Начинайте");
  claude.finish();
  await expect(lane.getByRole("button", { name: /^(Продолжить|Повторить)/ })).toHaveCount(0);

  // Nothing was done here, so it is the same question once more. A stop can be taken back as well.
  codex.finish("failed", "Нет связи с OpenAI");
  await lanes(page, "Codex").last().getByRole("button", { name: "Повторить: Codex" }).click();
  codex.write("Теперь есть");
  await expect(lanes(page, "Codex").last()).toContainText("Теперь есть");
  await page.getByRole("button", { name: "Остановить: Codex" }).click();
  await expect(lanes(page, "Codex").last().getByRole("button", { name: "Продолжить: Codex" })).toBeVisible();

  // Whoever writes something else goes another way.
  await send(page, "Дальше");
  await expect(page.getByRole("button", { name: /^Продолжить/ })).toHaveCount(0);
});

test("when everybody has broken off, one press is enough for all", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Начинайте");
  await expect(lanes(page, "Codex").last()).toContainText("Думает");
  const everybody = [core.actor("safari", 0), core.actor("safari", 1)];
  everybody[0]!.say("Начал");
  everybody[0]!.finish("failed", "Горыныч перезапустился, и ответ оборвался");
  await expect(page.getByRole("button", { name: "Продолжить: Claude" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Продолжить всем" })).toHaveCount(0);
  everybody[1]!.finish("failed", "Горыныч перезапустился, и ответ оборвался");
  await page.getByRole("button", { name: "Продолжить всем" }).click();
  await expect(page.getByRole("button", { name: /^(Продолжить|Повторить)/ })).toHaveCount(0);
  expect(core.sent("/again")).toHaveLength(2);
  await expect(page.getByRole("button", { name: /^Остановить/ })).toHaveCount(isMobile ? 1 : 2);
});

test("a member shows what it is doing now, and finished actions fold into one line", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Проверь тесты");
  const claude = core.actor("safari", 0);
  const lane = lanes(page, "Claude").last();
  await expect(lane).toContainText("Думает");
  claude.startTool({ id: "1", name: "Команда", title: "pnpm test" });
  await expect(lane).toContainText("Команда pnpm test");
  claude.endTool({ detail: "3 passed" });
  await expect(lane.getByRole("button", { name: "Команда pnpm test" })).toBeVisible();
  claude.tool("Чтение", "src/app.tsx");
  claude.tool("Команда", "pnpm build", { failed: true, detail: "error: нет такого файла" });

  const group = lane.getByRole("button", { name: "Выполнил 3 действия, 1 с ошибкой" });
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(lane.getByText("src/app.tsx")).toHaveCount(0);
  await group.click();
  await expect(lane.getByText("Чтение src/app.tsx")).toBeVisible();
  await lane.getByRole("button", { name: "Команда pnpm build" }).click();
  await expect(lane.getByText("error: нет такого файла")).toBeVisible();
});

test("a command is told in the words of its agent, and all of it lies under them to be taken along", async ({ page, core }) => {
  const copied = await catchCopies(page);
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Проверь тесты");
  const claude = core.actor("safari", 0);
  const lane = lanes(page, "Claude").last();
  const whole = "cd web &&\n  pnpm test tabs --project=webkit";
  const about = "Run the tests of the tabs in the browser that has shown the mistake";
  claude.startTool({ id: "1", name: "Команда", title: "cd web && pnpm test tabs --project=webkit", about, whole });
  await expect(lane).toContainText(`Команда ${about}`);
  await expect(lane).not.toContainText("pnpm");
  claude.endTool({ detail: "3 passed" });
  const line = lane.getByRole("button", { name: `Команда ${about}` });
  await line.click();
  await expect(lane.getByRole("region", { name: "Команда", exact: true })).toHaveText(whole, { useInnerText: true });
  await expect(lane.getByText("3 passed")).toBeVisible();
  await lane.getByRole("button", { name: "Скопировать целиком" }).click();
  expect((await copied())["text/plain"]).toBe(whole);
  await line.click();
  await expect(lane).not.toContainText("pnpm");

  // What is asked about is the command. The words of an agent prove nothing.
  claude.ask({ tool: "Команда", title: "rm -rf dist", detail: "rm -rf dist" });
  await expect(page.getByRole("region", { name: "Claude просит разрешения Команда" })).toContainText("rm -rf dist");
});

test("a busy member finishes the earlier answer in its place, and then comes to the next message", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  await send(page, "И ещё одно");
  claude.say("Срок задан в прокси.");
  await expect(lanes(page, "Claude").first()).toContainText("Срок задан в прокси.");
  claude.finish();
  claude.say("Теперь второе.");
  await expect(lanes(page, "Claude").last()).toContainText("Теперь второе.");
  await expect(lanes(page, "Claude").first()).not.toContainText("Теперь второе.");
});

test("an answer that has only begun stays under its message when the next one is sent", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Первое");
  const claude = core.actor("safari", 0);
  claude.write("Отвечаю на первое");
  await expect(lanes(page, "Claude").last()).toContainText("Отвечаю на первое");
  // The other one is free, so the next message goes at once.
  core.actor("safari", 1).finish();
  await send(page, "Второе");
  await expect(messages(page).last()).toContainText("Второе");
  await expect(lanes(page, "Claude").last()).toContainText("Ответит, когда закончит прошлое");
  await expect(lanes(page, "Claude").nth(-2)).toContainText("Отвечаю на первое");
});

test("unsent text waits in its own chat", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Недописанное");
  const open = async (title: RegExp) => {
    if (!isWide(viewport?.width)) await page.getByRole("link", { name: "Назад" }).click();
    await page.getByRole("link", { name: title }).click();
  };
  await open(/Загрузка видео/);
  await expect(messageBox(page)).toHaveValue("");
  await messageBox(page).fill("Другое");
  await open(/Подложка вкладки/);
  await expect(messageBox(page)).toHaveValue("Недописанное");
  await open(/Загрузка видео/);
  await expect(messageBox(page)).toHaveValue("Другое");
});

test("after a press on the button that sends the next message can be written at once", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there the keyboard is the finger's business");
  await page.goto(`${core.url}/chat/video`);
  await send(page, "Первое");
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.type("next");
  await expect(messageBox(page)).toHaveValue("next");
});

test("Enter sends from a keyboard and breaks the line on a phone", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  const box = messageBox(page);
  await box.click();
  await box.pressSequentially("Первая");
  await box.press("Shift+Enter");
  await box.pressSequentially("вторая");
  await expect(box).toHaveValue("Первая\nвторая");
  await box.press("Enter");
  if (isMobile) {
    await expect(box).toHaveValue("Первая\nвторая\n");
    expect(core.sent("/messages")).toHaveLength(0);
    await sendButton(page).click();
  }
  await expect(messages(page).last()).toContainText("Первая вторая");
  await expect.poll(() => core.sent("/messages")[0]?.body.text).toBe("Первая\nвторая");
});

test("the field grows with the text up to 40% of the height", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/chat/safari`);
  const box = messageBox(page);
  const one = (await boxOf(box)).height;
  await box.fill("раз\nдва\nтри\nчетыре");
  const four = (await boxOf(box)).height;
  expect(four).toBeGreaterThan(one + 60);
  await box.fill(Array.from({ length: 60 }, (_, line) => `строка ${line}`).join("\n"));
  const most = (await boxOf(box)).height;
  expect(most).toBeLessThanOrEqual(viewport!.height * 0.4 + 1);
  expect(most).toBeGreaterThan(viewport!.height * 0.35);
  // The end of the chat is still there above the field.
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  await box.fill("");
  expect((await boxOf(box)).height).toBe(one);
});

test("text from an agent stays text: no foreign tags, pictures or links to nowhere", async ({ page, core }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").say(
    [
      `<img src="https://evil.example/x.png" onerror="window.broken = true"> <script>window.broken = true</script>`,
      "![схема](https://evil.example/pixel.png)",
      "[сайт](https://example.com) [файл](/Users/me/app.tsx) [ловушка](javascript:window.broken=true)",
      "Возьми **[github.com/good/repo](https://good.example/repo)** и [README.md](https://github.com/good/repo).",
      "```sh\npnpm test\n```",
    ].join("\n\n"),
  );
  const lane = lanes(page, "Claude").last();
  await expect(lane.getByText("<script>window.broken = true</script>")).toBeVisible();
  await expect(lane.locator("img, script")).toHaveCount(0);
  const site = lane.getByRole("link", { name: "сайт" });
  await expect(site).toHaveAttribute("target", "_blank");
  await expect(site).toHaveAttribute("rel", /noopener/);
  await expect(lane.getByRole("link", { name: "Картинка: схема" })).toBeVisible();
  await expect(lane.getByText("файл")).toBeVisible();
  await expect(lane.getByRole("link", { name: /файл|ловушка/ })).toHaveCount(0);
  // One that calls itself by another address says where it leads. The window of the app has no line for that.
  await expect(lane.getByRole("paragraph").filter({ hasText: "Возьми" })).toHaveText("Возьми github.com/good/repo (good.example) и README.md.");
  expect(await page.evaluate(() => "broken" in window)).toBe(false);
  expect(asked.filter((url) => url.includes("evil.example"))).toEqual([]);
});

test("a chat can be renamed, its members changed, and the chat put into the archive", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  const dialog = page.getByRole("dialog", { name: "Участники и настройки" });
  await dialog.getByLabel("Название чата").fill("Вкладки в Safari");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Вкладки в Safari", includeHidden: true })).toBeVisible();

  await dialog.getByRole("combobox", { name: "Режим: Codex Основная" }).click();
  await page.getByRole("option", { name: "Решает сам" }).click();
  await expect.poll(() => core.member(core.actor("safari", 1).id).mode).toBe("auto");
  await dialog.getByRole("button", { name: "Antigravity Основная" }).click();
  await expect.poll(() => core.chat("safari").members.length).toBe(3);

  await dialog.getByRole("button", { name: "Убрать из чата: Claude Основная" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Убрать" }).click();
  await expect.poll(() => core.chat("safari").members.map(({ provider }) => provider)).toEqual(["codex", "antigravity"]);
  await dialog.getByRole("button", { name: "В архив" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("«Вкладки в Safari» в архиве")).toBeVisible();
  expect(core.chat("safari").archived).toBe(true);
  // Done with it, one goes on: on a phone from the list. And taken back, it is in front again.
  await expect(page).toHaveURL(isMobile ? `${core.url}/` : `${core.url}/chat/video`);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => core.chat("safari").archived).toBe(false);
  await expect(page).toHaveURL(`${core.url}/chat/safari`);

  // What the one who left has said stays under its name, also for a page that has never seen it in the chat.
  await expect(lanes(page, "Claude").first()).toContainText("Подложка тянется");
  await page.reload();
  await expect(lanes(page, "Claude").first()).toContainText("Подложка тянется");
  await expect(page.getByText("Бывший участник")).toHaveCount(0);
});

test("an archived chat does not come back to the front when the browser is slower than the Mac", async ({ page, core, isMobile }) => {
  // The dialog is a step in the history, and closing it a step back.
  await page.addInitScript(() => {
    const back = history.back.bind(history);
    history.back = () => void setTimeout(back, 400);
  });
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "В архив" }).click();
  await expect(page.getByText("в архиве")).toBeVisible();
  await expect(page).toHaveURL(isMobile ? `${core.url}/` : /\/chat\/(?!safari)/);
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(isMobile ? `${core.url}/` : /\/chat\/(?!safari)/);
});

test("a new name of a chat is kept however one leaves the field, and Escape takes it back first", async ({ page, core }) => {
  const title = page.getByRole("heading", { level: 1, includeHidden: true }).first();
  const asked = () => core.sent("PATCH /api/chats/safari").length;
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  const dialog = page.getByRole("dialog", { name: "Участники и настройки" });
  const field = dialog.getByLabel("Название чата");
  await field.fill("Вкладки");
  await page.keyboard.press("Tab");
  await expect(title).toHaveText("Вкладки");

  await field.fill("Не то");
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("Вкладки");
  // A chat without a name is nobody's wish.
  await field.fill("  ");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Вкладки");
  expect(asked()).toBe(1);

  // The field goes away with the dialog, and nothing tells it that it has lost the focus.
  await field.fill("Вкладки в Safari");
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(title).toHaveText("Вкладки в Safari");
  expect(asked()).toBe(2);
});

test("whoever is added does as the others do, and as in every new chat where they differ", async ({ page, core }) => {
  const [claude, codex] = core.chat("safari").members;
  claude!.mode = codex!.mode = "edits";
  core.state.settings = { mode: "plan" };
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  const dialog = page.getByRole("dialog", { name: "Участники и настройки" });
  const modes = () => core.chat("safari").members.map(({ mode }) => mode);
  await dialog.getByRole("button", { name: "Antigravity Основная" }).click();
  await expect.poll(modes).toEqual(["edits", "edits", "edits"]);

  await dialog.getByRole("combobox", { name: "Режим: Codex Основная" }).click();
  await page.getByRole("option", { name: "Спрашивать обо всём" }).click();
  await expect.poll(modes).toEqual(["edits", "ask", "edits"]);
  await dialog.getByRole("button", { name: "Claude Работа" }).click();
  await expect.poll(modes).toEqual(["edits", "ask", "edits", "plan"]);
});

test("with the keys chats are put away one after the other, and one in the archive says so and can be taken out", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  const command = await commandKey(page);
  await page.goto(`${core.url}/chat/video`);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+e`);
  await expect(page).toHaveURL(`${core.url}/chat/toast`);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+e`);
  await expect(page).toHaveURL(`${core.url}/chat/cases`);
  await expect.poll(() => core.state.chats.filter(({ archived }) => archived).map(({ id }) => id)).toEqual(["video", "toast", "old"]);

  await page.goto(`${core.url}/chat/old`);
  const head = page.locator("[data-head]").filter({ has: page.getByRole("heading", { level: 1 }) });
  await expect(head).toContainText("В архиве");
  await head.getByRole("button", { name: "Вернуть" }).click();
  await expect(head).not.toContainText("В архиве");
  await expect(page).toHaveURL(`${core.url}/chat/old`);
  expect(core.chat("old").archived).toBe(false);
});

test("an address of a chat that is not there leads back to the chats", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/nowhere`);
  await expect(page.getByRole("heading", { name: "Такого чата нет" }).first()).toBeVisible();
  await page.getByRole("link", { name: "К чатам" }).click();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible();
});
