import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { arrived, attach, carry, chosen, paper, paste, picture, picturesIn, saidWith } from "./file-steps.ts";
import { onItsSide, sizeOf } from "./pictures.ts";
import { expect, isWide, test } from "./setup.ts";
import { choose, lanes, messageBox, messages, send, sendButton } from "./steps.ts";
import { card, row } from "./waiting-steps.ts";

const firstWords = (page: Page) => page.getByRole("textbox", { name: "С чего начать" });
const start = (page: Page) => page.getByRole("button", { name: "Начать чат" });
const again = (page: Page) => page.getByRole("button", { name: "Ещё раз", exact: true });

/** The names of what the Mac has got, whatever has come first. */
const names = (core: MockCore) => [...core.shelf.kept.values()].map(({ file }) => file.name).toSorted();

/** What the person has said last, as the Mac has it. */
function lastSaid(core: MockCore) {
  const body = core.events.findLast((event) => event.body.kind === "user")!.body;
  return body.kind === "user" ? { text: body.text, files: body.files?.map(({ name }) => name) } : undefined;
}

test("a picture and a file are chosen with the paperclip and go with the words", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("макет.png"), paper("бриф.pdf", 1_240_000));
  await arrived(page, 2);
  await expect(chosen(page).first().getByRole("img", { name: "макет.png" })).toBeVisible();
  await expect(chosen(page).last()).toContainText("бриф.pdfPDF1,2 МБ");

  await send(page, "Вот, посмотри");
  const message = messages(page).last();
  await expect(message).toContainText("Вот, посмотри");
  await expect(message.getByRole("img", { name: "макет.png" })).toBeVisible();
  await expect(message.getByRole("link", { name: "бриф.pdf" })).toBeVisible();
  await expect(chosen(page)).toHaveCount(0);
  await expect(sendButton(page)).toBeDisabled();
  await expect.poll(() => lastSaid(core)).toEqual({ text: "Вот, посмотри", files: ["макет.png", "бриф.pdf"] });
  // Whoever draws it knows how large it is before it is loaded.
  const said = core.events.at(-1)!.body;
  expect(said).toMatchObject({ files: [{ picture: { width: 80, height: 60 } }, { size: 1_240_000 }] });
});

test("a picture from the clipboard goes beside the words, under a name that says something", async ({ page, core }) => {
  for (const [path, field] of [["/chat/safari", messageBox(page)], ["/new", firstWords(page)]] as const) {
    await page.goto(core.url + path);
    await field.click();
    expect(await paste(page, [picture("image.png")])).toBe(true);
    await arrived(page);
    await expect(chosen(page).getByRole("img", { name: /^Картинка \d\d\.\d\d\.png$/ })).toBeVisible();
    await expect(field).toHaveValue("");
  }
});

test("copied words stay words, though a picture of them lies beside on the clipboard", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  // Word, Excel and Figma do this. What is left to the browser it puts in by itself.
  expect(await paste(page, [picture("image.png")], "Итого\t1200")).toBe(false);
  await expect(chosen(page)).toHaveCount(0);
  expect(await paste(page, [], "Просто слова")).toBe(false);

  // Files that were copied in the Finder bring their names, and there "й" may be two letters.
  const copied = ["Новый макет.png", "бриф.pdf"] as const;
  expect(await paste(page, [picture(copied[0]), paper(copied[1])], copied.join("\r").normalize("NFD"))).toBe(true);
  await arrived(page, 2);
  // A picture that was copied in Safari brings its address.
  expect(await paste(page, [picture("image.png")], "https://example.com/pictures/12.png")).toBe(true);
  await arrived(page, 3);
  expect(names(core)).toEqual([expect.stringMatching(/^Картинка/), copied[0], copied[1]].toSorted());
});

test("words for another field are not taken away from it, and nothing goes to a chat behind a dialog", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  await page.getByRole("button", { name: "Добавить пояснение" }).click();
  await expect(page.getByLabel("Пояснение")).toBeFocused();
  expect(await paste(page, [picture("макет.png")])).toBe(false);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeFocused();
  expect(await paste(page, [picture("макет.png")])).toBe(false);
  const held = await carry(dialog, [picture("макет.png")]);
  await page.waitForTimeout(200);
  await expect(page.getByText("Отпусти, чтобы приложить")).toHaveCount(0);
  await held.drop();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(chosen(page)).toHaveCount(0);
});

test("something carried over a chat is told where to let it go, and it goes beside the message", async ({ page, core }) => {
  const hint = page.getByText("Отпусти, чтобы приложить");
  for (const path of ["/chat/safari", "/w/safari", "/new"]) {
    await page.goto(core.url + path);
    await expect(page.getByRole("textbox")).toBeVisible();
    // Anywhere in the chat, not only over the field.
    const place = page.getByRole("heading", { level: 1 });
    const held = await carry(place, [picture("макет.png")]);
    await expect(hint).toBeVisible();
    await held.leave();
    await expect(hint).toHaveCount(0);
    await expect(chosen(page)).toHaveCount(0);
    await (await carry(place, [picture("макет.png"), paper("бриф.pdf")])).drop();
    await arrived(page, 2);
    await expect(hint).toHaveCount(0);
  }
  // Where there is no message to put it to, the page stays as it is instead of making room for the file.
  await page.goto(`${core.url}/accounts`);
  const held = await carry(page.getByRole("heading", { level: 1 }), [picture("макет.png")]);
  await page.waitForTimeout(200);
  await expect(hint).toHaveCount(0);
  await held.drop();
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
});

test("a picture of the chat that is dragged out of it is not offered to the chat again", async ({ page, core }) => {
  const [hint, own] = [page.getByText("Отпусти, чтобы приложить"), "экран.png"];
  saidWith(core, "Вот", [picture(own)]);
  await page.goto(`${core.url}/chat/safari`);
  const image = messages(page).last().getByRole("img", { name: own });
  await image.dispatchEvent("dragstart");
  const held = await carry(image, [picture(own)]);
  await page.waitForTimeout(200);
  await expect(hint).toHaveCount(0);
  await held.drop();
  await expect(chosen(page)).toHaveCount(0);
  // Nobody has told of its end. But a pointer that moves holds nothing any more.
  await image.dispatchEvent("pointermove");
  await (await carry(image, [picture("чужая.png")])).drop();
  await arrived(page);
});

test("a message waits for its files and goes by itself, and nothing written after it overtakes it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("макет.png"));
  await expect(chosen(page).getByRole("progressbar", { name: "макет.png" })).toBeVisible();
  await send(page, "Вот макет");
  const first = messages(page).filter({ hasText: "Вот макет" });
  await expect(first).toContainText("Уйдёт, как только дойдут файлы.");
  await expect(first.getByRole("progressbar", { name: "макет.png" })).toBeVisible();
  await expect(chosen(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("");
  await expect(page.getByRole("group", { name: "Что сказать дальше" })).toHaveCount(0);
  await send(page, "И поправь отступ");
  await expect(row(page, "И поправь отступ")).toBeVisible();
  await expect(card(page)).toContainText("Уйдёт следом за прошлым.");
  expect(core.sent("/messages")).toHaveLength(0);

  release();
  await expect(messages(page).filter({ hasText: "Уйдёт" })).toHaveCount(0);
  await expect(card(page)).toContainText("Уйдёт, когда Claude или Codex закончит");
  await expect(first.getByRole("button", { name: "макет.png" })).toBeVisible();
  expect(core.sent("/messages").map(({ body }) => [body.text, body.files?.length])).toEqual([
    ["Вот макет", 1],
    ["И поправь отступ", undefined],
  ]);
});

test("a message that waits can be put away, with everything that was to go along", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("уже там.png"));
  await arrived(page);
  const release = core.hold("name=в пути.png");
  await attach(page, picture("в пути.png"));
  await send(page, "Передумаю");
  const message = messages(page).filter({ hasText: "Передумаю" });
  await message.getByRole("button", { name: "Убрать" }).click();
  await expect(message).toHaveCount(0);
  release();
  await expect.poll(() => core.sent("DELETE /api/files/").length).toBe(1);
  await page.waitForTimeout(300);
  expect(core.sent("/messages")).toHaveLength(0);
});

test("a file that has not arrived says why, and a press sends it again", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "POST /api/files", how: "drop", times: 2 });
  await attach(page, paper("один.pdf"), paper("два.pdf"), paper("три.pdf"));
  await expect(page.getByText("2 файла не дошли. Нет связи с Mac.")).toBeVisible();
  // One of them, by its own mark, and then all that are left.
  await chosen(page).first().getByRole("button", { name: "Ещё раз: один.pdf" }).click();
  await expect(page.getByText("Файл не дошёл. Нет связи с Mac.")).toBeVisible();
  await again(page).click();
  await arrived(page, 3);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Pressed with something missing, the message tries it once more by itself.
  core.failures.push({ request: "POST /api/files", how: "refuse", problem: "Файл не сохранился" });
  await attach(page, paper("четыре.pdf"));
  await expect(page.getByText("Файл не дошёл. Файл не сохранился")).toBeVisible();
  await send(page, "Со всеми файлами");
  await expect.poll(() => lastSaid(core)?.files).toEqual(["один.pdf", "два.pdf", "три.pdf", "четыре.pdf"]);
});

test("a message whose file does not get through says so and can be sent again", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("макет.png"));
  await send(page, "Вот макет");
  core.failures.push({ request: "POST /api/files", how: "refuse", problem: "Файл не сохранился" });
  release();
  const message = messages(page).filter({ hasText: "Вот макет" });
  await expect(message).toContainText("Не доставлено. Файл не сохранился");
  await message.getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect(message.getByRole("button", { name: "макет.png" })).toBeVisible();
  await expect(message).not.toContainText("Не доставлено");
  await expect.poll(() => lastSaid(core)).toEqual({ text: "Вот макет", files: ["макет.png"] });

  // The files are there, and only the message is lost on its way: they are not sent once more.
  for (const place of [0, 1]) core.actor("safari", place).finish();
  const files = core.sent("POST /api/files").length;
  await attach(page, paper("бриф.pdf"));
  await arrived(page);
  core.failures.push({ request: "/messages", how: "refuse", problem: "На диске нет места" });
  await sendButton(page).click();
  await expect(messages(page).last()).toContainText("Не доставлено. На диске нет места");
  await messages(page).last().getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect.poll(() => lastSaid(core)).toEqual({ text: "", files: ["бриф.pdf"] });
  expect(core.sent("POST /api/files")).toHaveLength(files + 1);
});

test("a file that is cut off with its message goes once more, and then the message, without a press", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("макет.png"));
  await send(page, "Вот макет");
  core.failures.push({ request: "POST /api/files", how: "drop" });
  release();
  const message = messages(page).filter({ hasText: "Вот макет" });
  await expect(message).toContainText("Ждёт связи");
  await expect.poll(() => lastSaid(core)).toEqual({ text: "Вот макет", files: ["макет.png"] });
  await expect(message).not.toContainText("Ждёт связи");
});

test("a cross takes a file back, here and on the Mac, and the keyboard is not lost with it", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("один.png"), picture("два.png"));
  await arrived(page, 2);
  const cross = (name: string) => page.getByRole("button", { name: `Убрать: ${name}` });
  if (isMobile) await cross("один.png").click();
  else await cross("один.png").press("Enter");
  await expect(chosen(page)).toHaveCount(1);
  await expect.poll(() => names(core)).toEqual(["два.png"]);
  if (isMobile) return;
  await expect(cross("два.png")).toBeFocused();
  await cross("два.png").press("Enter");
  await expect(chosen(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
  await expect(sendButton(page)).toBeDisabled();
});

test("what is too much is refused in words, and nothing of it is sent", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const film = { name: "фильм.mov", type: "video/quicktime", bytes: Buffer.alloc(30 * 1024 * 1024 + 1) };
  await attach(page, film, { ...paper("пусто.txt"), bytes: Buffer.alloc(0) }, picture("макет.png"));
  await arrived(page);
  const words = page.getByRole("alert");
  await expect(words).toHaveText(
    "«фильм.mov»: больше 30 МБ, столько не отправить. Если он лежит на Mac, напиши путь. «пусто.txt»: внутри пусто.",
  );
  await page.getByRole("button", { name: "Понятно" }).click();
  await expect(words).toHaveCount(0);

  await attach(page, ...Array.from({ length: 12 }, (_, place) => paper(`лист ${place + 1}.pdf`)));
  await arrived(page, 10);
  await expect(words).toHaveText(
    "К сообщению можно приложить до 10 файлов. Не вошли: «лист 10.pdf», «лист 11.pdf» и ещё 1.",
  );
  expect(core.sent("POST /api/files")).toHaveLength(10);
  // A word about what is not there does not stay after the message has gone.
  await sendButton(page).click();
  await expect(messages(page).last().getByRole("link")).toHaveCount(9);
  await expect(words).toHaveCount(0);
});

test("a chat can begin with nothing but a picture, and is called by it", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await attach(page, picture("Главная, версия 2.png"));
  await arrived(page);
  await start(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Главная, версия 2.png" })).toBeVisible();
  await expect(messages(page).getByRole("button", { name: "Главная, версия 2.png" })).toBeVisible();
  // The Mac is told everything in one piece, so nobody sees the chat empty.
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({ files: [...core.shelf.kept.keys()] });
  expect(core.sent("/messages")).toHaveLength(0);
  // The next one begins with nothing.
  if (!isWide(viewport?.width)) await page.getByRole("link", { name: "Назад" }).click();
  await page.getByRole("link", { name: "Новый чат", exact: true }).click();
  await expect(firstWords(page)).toBeVisible();
  await expect(chosen(page)).toHaveCount(0);
});

test("a task with files goes to those who do it, and the one who checks waits for them", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await choose(page, "Кто проверяет", "Codex Основная");
  await attach(page, picture("макет.png"));
  await arrived(page);
  await start(page).click();
  await expect(messages(page).getByRole("button", { name: "макет.png" })).toBeVisible();
  const chat = core.state.chats.at(-1)!;
  expect(core.sent("POST /api/chats")[0]!.body.files).toBeUndefined();
  expect(core.sent("/messages")[0]!.body).toMatchObject({ text: "", files: [...core.shelf.kept.keys()], to: [chat.members[0]!.id] });
});

test("a new chat does not wait for its files: it opens, and there they come", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("макет.png"), paper("бриф.pdf"));
  await firstWords(page).fill("Собери страницу по макету");
  await start(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(messages(page)).toContainText("Собери страницу по макету");
  await expect(messages(page)).toContainText("Уйдёт, как только дойдут файлы.");
  release();
  await expect(messages(page).getByRole("button", { name: "макет.png" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Собери страницу по макету" })).toBeVisible();
  await expect(lanes(page, "Claude")).toContainText("Думает");
  expect(lastSaid(core)).toEqual({ text: "Собери страницу по макету", files: ["макет.png", "бриф.pdf"] });
});

test("a call with a slash and the choice of who answers are the same with files beside", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("макет.png"));
  await messageBox(page).click();
  await page.keyboard.type("/code-rev");
  await page.keyboard.press("Enter");
  await expect(page.getByText("/code-review знает только Claude, поэтому Codex это сообщение не получит.")).toBeVisible();
  await arrived(page);
  await sendButton(page).click();
  await expect(messages(page).last().locator("code")).toHaveText("/code-review");
  const { body } = core.sent("/messages")[0]!;
  expect(body.to).toEqual([core.actor("safari", 0).id]);
  expect(body.files).toHaveLength(1);
});

test("begun files wait in their chat, and go on arriving while another one is open", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/chat/safari`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("макет.png"));
  const open = async (title: RegExp) => {
    if (!isWide(viewport?.width)) await page.getByRole("link", { name: "Назад" }).click();
    await page.getByRole("link", { name: title }).click();
  };
  await open(/Загрузка видео/);
  await expect(messageBox(page)).toBeVisible();
  await expect(chosen(page)).toHaveCount(0);
  release();
  await expect.poll(() => core.shelf.kept.size).toBe(1);
  await open(/Подложка вкладки/);
  await arrived(page);
  expect(core.sent("POST /api/files")).toHaveLength(1);
});

test("a message with files is taken out into a window, also while one of them is on its way", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no windows to put side by side");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Сравни");
  await attach(page, picture("уже там.png"));
  await arrived(page);
  const release = core.hold("POST /api/files");
  await attach(page, picture("в пути.png"));
  await expect.poll(() => core.sent("POST /api/files").length).toBe(2);
  const opened = page.waitForEvent("popup");
  await page.getByRole("main").getByRole("button", { name: "В отдельном окне" }).click();
  const own = await opened;
  await expect(chosen(own)).toHaveCount(2);
  // They have moved and not been copied.
  await expect(chosen(page)).toHaveCount(0);
  release();
  await arrived(own, 2);
  await own.reload();
  await arrived(own, 2);
  await expect(chosen(own).first().getByRole("img", { name: "уже там.png" })).toBeVisible();
  await sendButton(own).click();
  await expect(picturesIn(messages(own).last())).toHaveCount(2);
  await expect.poll(() => lastSaid(core)).toEqual({ text: "Сравни", files: ["уже там.png", "в пути.png"] });
  await expect(messages(page).last()).toContainText("Сравни");
});

test("of a large picture everybody gets a smaller copy, and the file stays as it is", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("экран.png", 2560, 1440));
  await arrived(page);
  const [kept] = core.shelf.kept.values();
  expect(kept!.file.picture).toEqual({ width: 2000, height: 1125 });
  expect(sizeOf(kept!.bytes)).toEqual({ width: 2560, height: 1440 });
  expect(sizeOf(kept!.copy!)).toEqual({ width: 2000, height: 1125 });

  // One that is small enough is shown as it came, and has no copy.
  await attach(page, picture("кнопка.png", 2000, 90));
  await arrived(page, 2);
  expect([...core.shelf.kept.values()][1]!.copy).toBeUndefined();
});

test("a photo that lies on its side stands up in its copy", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  // Red at the left and blue at the right, with the word that the camera was turned.
  const bytes = await onItsSide(page, 2400, 1200);
  await attach(page, { name: "IMG_0412.jpg", type: "image/jpeg", bytes });
  await arrived(page);
  const [id, kept] = [...core.shelf.kept][0]!;
  expect(kept.file.picture).toEqual({ width: 1000, height: 2000 });
  const colors = await page.evaluate(async (address) => {
    const drawn = await createImageBitmap(await (await fetch(address)).blob(), { imageOrientation: "none" });
    const context = new OffscreenCanvas(drawn.width, drawn.height).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(drawn, 0, 0);
    const at = (y: number) => context.getImageData(500, y, 1, 1).data;
    return [200, 1800].map((y) => (at(y)[0]! > at(y)[2]! ? "red" : "blue"));
  }, `/api/files/${id}?small=true`);
  expect(colors).toEqual(["red", "blue"]);
});

test("what is transparent in a picture is white in its copy and not black", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const letters = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 2400, height: 300 });
    canvas.getContext("2d")!.fillRect(0, 0, 100, 100);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await attach(page, { name: "знак.apng", type: "image/apng", bytes: Buffer.from(letters, "base64") });
  await arrived(page);
  const colors = await page.evaluate(async (address) => {
    const drawn = await createImageBitmap(await (await fetch(address)).blob());
    const context = new OffscreenCanvas(drawn.width, drawn.height).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(drawn, 0, 0);
    return [20, 1000].map((x) => context.getImageData(x, 20, 1, 1).data[0]!);
  }, `/api/files/${[...core.shelf.kept.keys()][0]}?small=true`);
  expect(colors[0]).toBeLessThan(10);
  expect(colors[1]).toBeGreaterThan(245);
});

test("a picture is drawn also when the helper that draws it beside the page cannot be fetched", async ({ page, core }) => {
  await page.route("**/draw.worker-*.js", (route) => route.abort());
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("экран.png", 2560, 1440));
  await arrived(page);
  await expect(chosen(page).getByRole("img", { name: "экран.png" })).toBeVisible();
  expect([...core.shelf.kept.values()][0]!.file.picture).toEqual({ width: 2000, height: 1125 });
});

test("when only the copy is lost on its way, the file itself is not sent again", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/copy", how: "drop" });
  await attach(page, picture("экран.png", 2560, 1440));
  await expect(page.getByText("Файл не дошёл. Нет связи с Mac.")).toBeVisible();
  await again(page).click();
  await arrived(page);
  expect(core.sent("POST /api/files?")).toHaveLength(1);
  expect(core.sent("/copy")).toHaveLength(2);
});

test("what the browser cannot draw is a file like any other", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const broken = { name: "IMG_0413.png", type: "image/png", bytes: Buffer.from("no picture at all") };
  const drawing = { name: "знак.svg", type: "image/svg+xml", bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') };
  await attach(page, broken, drawing);
  await arrived(page, 2);
  await expect(chosen(page).getByRole("img")).toHaveCount(0);
  await expect(chosen(page).last()).toContainText("знак.svgSVG41 Б");
  await sendButton(page).click();
  await expect(messages(page).last().getByRole("link")).toHaveCount(2);
});
