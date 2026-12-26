import { device } from "../mock/core.ts";
import { expect, test } from "./setup.ts";
import { lanes, messages, send } from "./steps.ts";
import { arrived, card } from "./waiting-steps.ts";

const LOST = "Нет связи с Mac, переподключаюсь";

test("an answer cut in the middle goes on from the same place, with nothing lost or doubled", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  const lane = lanes(page, "Claude").last();
  claude.write("Срок задан ");
  await expect(lane).toContainText("Срок задан");

  await core.stop();
  // Meanwhile the Mac goes on: this block is finished, there was an action, and the next block has begun.
  claude.write("в настройках прокси.");
  claude.endBlock();
  claude.tool("Чтение", "nginx.conf");
  claude.write("Меняю 60 секунд ");
  await expect(page.getByText(LOST)).toBeVisible();
  await expect(lane).toContainText("Срок задан");

  await core.wakeUp();
  await expect(lane).toContainText("Меняю 60 секунд");
  await expect(page.getByText(LOST)).toHaveCount(0);
  claude.write("на 600.");
  await expect(lane).toContainText("Меняю 60 секунд на 600.");
  claude.finish();
  await expect(lane).not.toContainText("Пишет");

  const words = await lane.innerText();
  for (const once of ["Срок задан в настройках прокси.", "Чтение nginx.conf", "Меняю 60 секунд на 600."]) {
    expect(words.split(once), once).toHaveLength(2);
  }
  expect(core.sent("GET /api/stream").at(-1)!.path).toMatch(/\?after=\d+&/);
});

test("what is sent without a connection waits for it quietly, and goes by itself and in its order", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await core.stop();
  await send(page, "Первое");
  await send(page, "Второе");
  const first = messages(page).filter({ hasText: "Первое" });
  await expect(first).toContainText("Ждёт связи");
  await expect(first).not.toContainText("Не доставлено");
  await expect(card(page)).toContainText("Второе");
  await expect(page.getByText(LOST)).toBeVisible();

  await core.wakeUp();
  await expect(first).not.toContainText("Ждёт связи");
  await arrived(page, "Второе");
  expect(core.sent("/messages").map(({ body }) => body.text)).toEqual(["Первое", "Второе"]);
  expect(core.chat("safari").line?.map(({ text }) => text)).toEqual(["Второе"]);
});

test("after a long time without a connection nothing goes by itself any more", async ({ page, core }) => {
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await core.stop();
  await send(page, "Вчерашнее");
  const message = messages(page).filter({ hasText: "Вчерашнее" });
  await expect(message).toContainText("Ждёт связи");
  await page.clock.fastForward(11 * 60_000);
  await core.wakeUp();
  await expect(message).toContainText("Не доставлено. Связи не было слишком долго.");
  expect(core.sent("/messages")).toHaveLength(0);
  await message.getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect(message).not.toContainText("Не доставлено");
  expect(core.sent("/messages")).toHaveLength(1);
});

test("a short break is healed without a word", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  const before = core.sent("GET /api/stream").length;
  await page.evaluate((words) => {
    const seen = window as unknown as { sawLost: boolean };
    seen.sawLost = false;
    new MutationObserver(() => {
      if (document.body.innerText.includes(words)) seen.sawLost = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, LOST);

  core.dropStreams();
  claude.say("Пришло во время разрыва.");
  await expect(lanes(page, "Claude").last()).toContainText("Пришло во время разрыва.");
  expect(core.sent("GET /api/stream").length).toBeGreaterThan(before);
  expect(await page.evaluate(() => (window as unknown as { sawLost: boolean }).sawLost)).toBe(false);
});

test("a missed piece of an answer is noticed and brought back", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  claude.write("Один ");
  await expect(lanes(page, "Claude").last()).toContainText("Один");
  // Something was written that never came to the page.
  const push = core.push.bind(core);
  core.push = () => {};
  claude.write("два ");
  core.push = push;
  claude.write("три");
  await expect(lanes(page, "Claude").last()).toContainText("Один два три");
});

test("a window that is seen again goes on with its line, and nothing is loaded anew", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  await expect.poll(() => core.listeners).toBe(1);
  const before = core.sent("GET /api/stream").length;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => core.sent("POST /api/page").length, "the Mac hears that somebody looks").toBe(1);
  core.actor("video").say("Уже снова видно.");
  await expect(page.getByText("Уже снова видно.")).toHaveCount(1);
  expect(core.sent("GET /api/stream")).toHaveLength(before);
});

test("a window that is seen again and cannot say so begins a new line, which says it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  const before = core.sent("GET /api/stream").length;
  core.failures.push({ request: "POST /api/page", how: "drop" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => core.sent("GET /api/stream").length).toBe(before + 1);
  expect(core.sent("GET /api/stream").at(-1)!.path).toContain("seen=true");
});

test("coming back to the page on a phone catches up at once", async ({ page, context, core }) => {
  core.devices.push(device("iphone", "iPhone"));
  await context.addCookies([core.phoneCookie()]);
  await page.goto(`${core.phoneUrl}/chat/video`);
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  await expect.poll(() => core.listeners).toBe(1);
  const after = core.lastSeq;
  const before = core.sent("GET /api/stream").length;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => core.sent("GET /api/stream").length).toBe(before + 1);
  expect(core.sent("GET /api/stream").at(-1)!.path).toContain(`/api/stream?after=${after}&`);
  await expect.poll(() => core.listeners).toBe(1);
  core.actor("video").say("Уже по новой линии.");
  await expect(page.getByText("Уже по новой линии.")).toHaveCount(1);
});

test("a stream that has died without a word is noticed, and one that is only quiet is left alone", async ({ page, core }) => {
  await page.clock.install();
  await page.goto(`${core.url}/chat/video`);
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  await expect.poll(() => core.listeners).toBe(1);
  const streams = () => core.sent("GET /api/stream").length;
  const before = streams();
  for (let turn = 0; turn < 3; turn += 1) {
    await page.clock.fastForward(20_000);
    core.breathe();
    // The browser hands it on in its own time.
    await page.waitForTimeout(150);
  }
  expect(streams()).toBe(before);
  await page.clock.fastForward(26_000);
  await expect.poll(streams).toBe(before + 1);
  await expect.poll(() => core.listeners).toBe(1);
  core.actor("video").say("Уже по новой линии.");
  await expect(page.getByText("Уже по новой линии.")).toHaveCount(1);
});

test("a message written while the connection is missing goes by itself when it is back", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(messages(page).last()).toBeVisible();
  await core.stop();
  await expect(page.getByText(LOST)).toBeVisible();
  await send(page, "Из лифта");
  const message = messages(page).filter({ hasText: "Из лифта" });
  await expect(message).toContainText("Ждёт связи");
  await core.wakeUp();
  await expect(page.getByText(LOST)).toHaveCount(0);
  await expect(message).not.toContainText("Ждёт связи");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
});

test("a chat that could not be read is read by itself when the connection is back", async ({ page, core }) => {
  core.failures.push({ request: "/chats/safari/events", how: "drop", times: Number.POSITIVE_INFINITY });
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("heading", { name: "Чат не загрузился" })).toBeVisible();
  await core.stop();
  await expect(page.getByText(LOST)).toBeVisible();
  core.failures.length = 0;
  await core.wakeUp();
  await expect(page.getByText("Берём вариант Claude")).toBeVisible();
});

test("a Mac that is silent from the very beginning is named, and the page goes on trying", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/hello", how: "drop", times: Number.POSITIVE_INFINITY });
  await page.goto(`${core.url}/accounts`);
  await expect(page.getByRole("heading", { name: "Mac не отвечает" })).toBeVisible();
  core.failures.length = 0;
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
});

test.describe("before the script of the page is there", () => {
  const WAIT = "Mac отвечает медленно. Горыныч откроется сам.";
  const chats = "Подложка вкладки";

  test("whoever has to wait is told so, although the styles have not come either", async ({ page, core }) => {
    let come = () => {};
    const slow = new Promise<void>((resolve) => (come = resolve));
    await page.route(/\/assets\/index-.+\.(js|css)$/, async (route) => {
      await slow;
      await route.continue();
    });
    await page.goto(core.url, { waitUntil: "commit" });
    await expect(page.getByText(WAIT)).toBeVisible();
    // A browser paints nothing that stands behind a style sheet which has not come.
    const isBefore = () => {
      const styles = document.querySelector("link[rel=stylesheet]")!;
      return Boolean(document.querySelector(".wait")!.compareDocumentPosition(styles) & Node.DOCUMENT_POSITION_FOLLOWING);
    };
    expect(await page.evaluate(isBefore)).toBe(true);
    come();
    await expect(page.getByText(chats).first()).toBeVisible();
    await expect(page.getByText(WAIT)).toHaveCount(0);
  });

  for (const kind of ["js", "css"]) {
    test(`a page whose ${kind} file was lost on the way opens by itself as soon as the Mac answers`, async ({ page, core }) => {
      let isGone = true;
      await page.route(new RegExp(`/assets/index-.+\\.${kind}$`), (route) => (isGone ? route.abort() : route.continue()));
      // The Mac does not answer the first time either.
      let asked = 0;
      await page.route(core.url + "/", (route) => (route.request().isNavigationRequest() || ++asked > 1 ? route.continue() : route.abort()));
      await page.goto(core.url, { waitUntil: "commit" });
      await expect.poll(() => asked, { timeout: 10_000 }).toBe(1);
      isGone = false;
      await expect(page.getByText(chats).first()).toBeVisible({ timeout: 15_000 });
    });
  }

  test("what gets lost later does not take the open page away", async ({ page, core }) => {
    await page.clock.install();
    await page.goto(core.url);
    await expect(page.getByText(chats).first()).toBeVisible();
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          Object.assign(window, { isTheSame: true });
          document.head.append(Object.assign(document.createElement("script"), { src: "/assets/nowhere.js", onerror: resolve }));
        }),
    );
    await page.clock.fastForward(5000);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => "isTheSame" in window)).toBe(true);
  });
});
