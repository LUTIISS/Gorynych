import { line, modeButton, openBounds, ownWords, panel, someBounds } from "./bounds-places.ts";
import { hindrances } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox, messages, send } from "./steps.ts";
import { card } from "./waiting-steps.ts";

const DRAFT = "Черновик пул-реквеста";
const COMMIT = "Коммит в своей ветке";

test("the mode says how far an agent goes, and one press says the rest in plain words", async ({ page, core, isMobile }) => {
  core.setMember(core.actor("video").id, { mode: "full" });
  await page.goto(`${core.url}/chat/video`);
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов");
  await modeButton(page).click();
  await expect(page.getByRole("menuitemradio", { name: "Без вопросов" })).toContainText("даже необратимое: и push, и слияние");
  await expect(page.getByRole("menuitem", { name: "Границы не заданы" })).toBeVisible();
  await page.keyboard.press("Escape");

  await openBounds(page);
  const sums = panel(page).getByRole("definition");
  await expect(sums).toHaveText(["всё, что велит задача, вплоть до push и слияния", "ничего не исключено", "только то, что решать тебе"]);
  await expect(line(page, "Как сказано в задаче")).toBeChecked();
  await line(page, DRAFT).check();
  await expect(sums).toHaveText([
    "правки, коммит в своей ветке, push, черновик пул-реквеста",
    "запрос ревью, слияние, правки в main, необратимое, ключи и .env, слова от твоего имени, публикация, траты",
    "только то, что решать тебе",
  ]);
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "draft" });
  await expect(panel(page).getByText("это держит само приложение")).toBeVisible();
  await page.getByRole("button", { name: "Закрыть" }).click();

  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до черновика PR");
  // On a phone the icon says the mode, and the words how far it goes.
  await expect(modeButton(page).getByText("до черновика PR", { exact: true })).toBeVisible({ visible: isMobile });
  await expect(modeButton(page).getByText("Без вопросов, до черновика PR")).toBeVisible({ visible: !isMobile });
  await modeButton(page).click();
  await expect(page.getByRole("menuitemradio", { name: "Без вопросов" })).toContainText("Сам дойдёт до черновика пул-реквеста и остановится.");
  // A mode in which every step is asked about needs no such word.
  await page.getByRole("menuitemradio", { name: "Спрашивать обо всём" }).click();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Спрашивает");
});

test("what a chat does not set comes from its project, and it goes back with one press", async ({ page, core }) => {
  someBounds(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до черновика PR");
  await openBounds(page);
  await expect(line(page, DRAFT)).toBeChecked();
  await expect(panel(page).getByText("как в проекте", { exact: true })).toBeVisible();
  const above = panel(page).getByRole("list", { name: "Ещё он прочтёт" }).getByRole("listitem");
  await expect(above).toHaveText([/^Коммиты и пул-реквесты на английском\./, /^Миграции не трогай\./]);

  await line(page, COMMIT).check();
  await ownWords(page).fill("Макеты не удаляй.");
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "commit", words: "Макеты не удаляй." });
  await panel(page).getByRole("button", { name: "Вернуть как в проекте" }).click();
  await expect(line(page, DRAFT)).toBeChecked();
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ words: "Макеты не удаляй." });

  // The project is one press away, and what is changed there holds for its other chats.
  await panel(page).getByRole("button", { name: "Проект: изменить" }).click();
  await expect(panel(page).getByRole("radio", { name: "Проект", exact: true })).toBeChecked();
  await expect(ownWords(page)).toHaveValue("Миграции не трогай.");
  await expect(panel(page).getByText("смотря какой у чата режим")).toBeVisible();
  await line(page, "Ветка на GitHub").check();
  await expect.poll(() => core.state.bounds.projects[core.chat("video").projectId]!.finish).toBe("branch");
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до ветки на GitHub");
});

test("what was set for a chat can be given to the whole project, and taken back", async ({ page, core }) => {
  const project = core.chat("video").projectId;
  core.fences.keep("projects", project, { words: "Миграции не трогай." });
  core.fences.keep("chats", "video", { finish: "commit", words: "Макеты не удаляй." });
  const before = structuredClone(core.state.bounds);
  await page.goto(`${core.url}/chat/video`);
  await openBounds(page);
  await panel(page).getByRole("button", { name: "Сделать так во всём проекте" }).click();
  await expect.poll(() => core.state.bounds).toEqual({
    everywhere: {},
    projects: { [project]: { finish: "commit", words: "Миграции не трогай.\nМакеты не удаляй." } },
    chats: {},
  });
  await expect(panel(page).getByRole("radio", { name: "Проект", exact: true })).toBeChecked();
  await expect(page.getByText("Теперь так во всём проекте")).toBeVisible();
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => core.state.bounds).toEqual(before);
});

test("a message waits until the Mac knows how far it may go, and does not go without that", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const order = () => core.requests.flatMap(({ method, path }) => (/\/(bounds|messages)$/.test(path) ? [`${method} ${path.split("/").at(-1)}`] : []));
  const letGo = core.hold("PUT /api/chats/safari/bounds");
  await openBounds(page);
  await line(page, "Правки в папке").check();
  await ownWords(page).fill("Макеты не удаляй.");
  await page.getByRole("button", { name: "Закрыть" }).click();
  await send(page, "Почини загрузку");
  await expect(messages(page).last()).toContainText("Почини загрузку");
  await page.waitForTimeout(300);
  expect(order()).toEqual(["PUT bounds"]);
  letGo();
  await expect.poll(order).toEqual(["PUT bounds", "PUT bounds", "POST messages"]);
  expect(core.state.bounds.chats.safari).toEqual({ finish: "files", words: "Макеты не удаляй." });

  core.failures.push({ request: "PUT /api/chats/safari/bounds", how: "refuse", problem: "Диск полон." });
  const letGoAgain = core.hold("PUT /api/chats/safari/bounds");
  await openBounds(page);
  await line(page, "Готовый пул-реквест").check();
  await page.getByRole("button", { name: "Закрыть" }).click();
  await send(page, "И открой пул-реквест");
  letGoAgain();
  await expect(page.getByText("Границы не сохранились. Диск полон.")).toBeVisible();
  await expect(card(page)).toContainText("Не отправлено. Границы не сохранились.");
  expect(order().filter((one) => one === "POST messages")).toHaveLength(1);
});

test("a new chat has its own from the first message on", async ({ page, core }) => {
  core.fences.keep("everywhere", "", { finish: "commit" });
  await page.goto(`${core.url}/new?project=gorynych`);
  await modeButton(page).click();
  await page.getByRole("menuitemradio", { name: "Без вопросов" }).click();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до коммита");
  await openBounds(page);
  await expect(panel(page).getByText("как везде", { exact: true })).toBeVisible();
  await line(page, DRAFT).check();
  await expect(panel(page).getByText("только то, что решать тебе")).toBeVisible();
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до черновика PR");
  expect(core.sent("PUT /api"), "there is no chat yet, and nothing to tell the Mac").toHaveLength(0);
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Почини вход");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({ text: "Почини вход", bounds: { finish: "draft" } });
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до черновика PR");
  // The next one begins as everything does.
  await page.goto(`${core.url}/new?project=gorynych`);
  await openBounds(page);
  await expect(line(page, COMMIT)).toBeChecked();
});

test("the settings have what holds everywhere, and the projects that differ", async ({ page, core }) => {
  core.fences.keep("projects", "studio-site", { finish: "branch" });
  await page.goto(`${core.url}/settings/bounds`);
  const section = page.getByRole("region", { name: "Границы и разрешения", exact: true });
  await expect(section.getByRole("radiogroup", { name: "Для кого" })).toHaveCount(0);
  await line(page, COMMIT).check();
  await expect.poll(() => core.state.bounds.everywhere).toEqual({ finish: "commit" });
  const other = section.getByRole("button", { name: "Границы проекта studio-site" });
  await expect(other).toContainText("до ветки на GitHub");
  await other.click();
  await expect(panel(page).getByRole("radio", { name: "Проект", exact: true })).toBeChecked();
  await panel(page).getByRole("button", { name: "Вернуть как везде" }).click();
  await expect(line(page, COMMIT).last()).toBeChecked();
  await expect.poll(() => core.state.bounds.projects).toEqual({});
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(other).toHaveCount(0);

  // The menu of a project leads there as well, and so do the settings of a chat.
  await page.goto(`${core.url}/project/gorynych`);
  await page.getByRole("main").getByRole("button", { name: "Действия с проектом gorynych" }).click();
  await page.getByRole("menuitem", { name: "Границы" }).click();
  await expect(panel(page).getByText("Для чатов проекта gorynych, где не задано другое.")).toBeVisible();
  await page.goto(`${core.url}/chat/video?open=settings`);
  await page.getByRole("dialog").getByRole("button", { name: "Изменить" }).click();
  await expect(panel(page).getByText("Только для этого чата.")).toBeVisible();
});

test("the road to the finish is led with the keyboard and told to those who listen", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no keys");
  await page.goto(`${core.url}/chat/video?open=bounds&for=chats%2Fvideo`);
  await line(page, "Как сказано в задаче").focus();
  for (const name of ["Правки в папке", COMMIT]) {
    await page.keyboard.press("ArrowDown");
    await expect(line(page, name)).toBeFocused();
  }
  await expect(line(page, COMMIT)).toHaveAccessibleDescription("С этого Mac ничего не уйдёт.");
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "commit" });
  // Two quick steps are told one after the other, and the last one counts.
  expect(core.sent("PUT /api/chats/video/bounds").at(-1)!.body).toEqual({ finish: "commit" });
  expect(await hindrances(page, "[role=dialog]")).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
});

test("words that were not finished are not lost when the panel is closed", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video?open=bounds&for=chats%2Fvideo`);
  core.failures.push({ request: "PUT /api/chats/video/bounds", how: "refuse", problem: "Диск полон." });
  await ownWords(page).fill("Миграции не трогай");
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(page.getByText("Границы не сохранились. Диск полон.")).toBeVisible();
  await openBounds(page);
  await expect(ownWords(page), "what the Mac has refused is still there").toHaveValue("Миграции не трогай");
  await ownWords(page).fill("Миграции не трогай.");
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ words: "Миграции не трогай." });
  const field = await boxOf(ownWords(page));
  await ownWords(page).fill("Строка\n".repeat(30));
  expect((await boxOf(ownWords(page))).height, "a long text scrolls inside").toBeLessThan(Math.max(field.height, 300));
});
