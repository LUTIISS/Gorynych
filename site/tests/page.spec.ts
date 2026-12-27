import { cp, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { goTo, moments } from "../scenes/film.ts";
import { detail, difference } from "../scenes/pictures.ts";
import { deeds, looks, moods, sounds } from "../src/looks.ts";
import { folderOf } from "../src/page.ts";
import { product } from "../src/product.ts";
import { type Language, languages, type SceneName, sceneNames, texts } from "../src/text.ts";
import { complaints, expectSeen, heads, isSeen, open, reached, screens, watchHeads } from "./steps.ts";

const site = join(import.meta.dirname, "..");
const text = texts.ru;
const plain = (words: string) => new RegExp(words.replace(/[.?*+()«»]/g, ".").replace(/\s/g, "\\s+"));
const heading = (page: Page, name: SceneName, language: Language = "ru") =>
  page.getByRole("heading", { name: plain(texts[language].scenes[name].title) });

/** What the window has to show when the words of a scene have come to rest. */
const shows: Record<Language, Record<SceneName, string[]>> = {
  ru: {
    answers: ["Claude", "пустого"],
    check: ["Принято", "Codex", "месте."],
    asks: ["Claude просит разрешения", "git push origin main", "Разрешить"],
    phone: ["Claude просит разрешения", "Разрешить"],
    terminal: ["Выгрузка заказов", "Кто продолжит", "Продолжить здесь"],
    above: ["Доска", "Письмо о заказе", "Codex ждёт ответа"],
    limits: ["Подписки", "Max 20x"],
    yours: [],
  },
  en: {
    answers: ["Claude", "empty"],
    check: ["Approved", "Codex", "there."],
    asks: ["Claude asks for permission", "git push origin main", "Allow"],
    phone: ["Claude asks for permission", "Allow"],
    terminal: ["Order export", "Who continues", "Continue here"],
    above: ["Board", "Order email", "Codex is waiting for an answer"],
    limits: ["Subscriptions", "Max 20x"],
    yours: [],
  },
};
/** A question lies over its list, and the cards of the board fly by themselves. Otherwise there is one screen alone. */
const layers: Partial<Record<SceneName, number>> = { terminal: 2, above: 2 };

test("the page opens without a complaint, asks nobody else and leaves nothing behind", async ({ page, context, baseURL }) => {
  const all = complaints(page);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await open(page);
  for (const moment of Object.values(moments)) await goTo(page, moment, 300);
  expect(all).toEqual([]);
  expect(asked.filter((address) => !address.startsWith(baseURL!) && !address.startsWith("data:"))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

for (const language of languages) {
  test(`every scene can be reached by scrolling, and the window shows what its words say: ${language}`, async ({ page }) => {
    await open(page, `/${folderOf(language)}`);
    for (const name of sceneNames) {
      await goTo(page, moments[name]);
      await expect(heading(page, name, language)).toBeInViewport({ ratio: 1 });
      for (const words of shows[language][name]) await expectSeen(page, words);
      expect(await screens(page), `screens in ${name}`).toBe(layers[name] ?? 1);
    }
    expect(await isSeen(page, shows[language].limits[0]!), "the window has gone up with its stage").toBe(false);
    await expect(page.getByRole("link", { name: plain(texts[language].download) }).last()).toBeInViewport({ ratio: 1 });
  });
}

test("the last words are the last thing on the page: everything else comes before them, and one line after them", async ({ page }) => {
  await open(page);
  const told = await page.evaluate(() => [...document.querySelectorAll("main section, body > footer")].map((one) => one.id || [...one.classList].at(-1)));
  // The two rooms with colour and wood stand in the middle of the film.
  expect(told).toEqual(["answers", "check", "asks", "phone", "looks", "deeds", "terminal", "above", "limits", "news", "tea", "oven", "asked", "yours", "foot"]);
  // The scene and its line are one screen, and with that the page is over.
  await goTo(page, moments.yours, 300);
  const [scene, line] = await Promise.all(["#yours", ".foot"].map(async (one) => (await page.locator(one).boundingBox())!));
  expect(scene!.y).toBeCloseTo(0, 0);
  expect(line!.y).toBeCloseTo(scene!.y + scene!.height, 0);
  expect(line!.y + line!.height).toBeCloseTo(await page.evaluate(() => innerHeight), 0);
});

test("the rooms in the middle go over the window, and it waits behind them for the second part", async ({ page }) => {
  await open(page);
  /** Where the window is and where the words are, and whether a room lies over the window in the middle of the browser. */
  const look = () =>
    page.evaluate(() => {
      const [words, frame] = ["#phone h2", ".window"].map((one) => document.querySelector(one)!.getBoundingClientRect());
      // Nobody can press the stage. Only so the browser tells what is on top there.
      const stage = document.querySelector<HTMLElement>(".stage")!;
      stage.style.pointerEvents = "auto";
      const top = document.elementFromPoint(frame!.left + frame!.width / 2, innerHeight * 0.6)!;
      stage.style.pointerEvents = "";
      return { top: frame!.top, words: words!.top, isCovered: top.closest(".between, .window")!.matches(".between") };
    });
  const from = await page.evaluate(() => document.querySelector(".between")!.getBoundingClientRect().top + scrollY - innerHeight);
  const go = async (over: number) => {
    await page.evaluate((y) => scrollTo(0, y), from + over);
    await page.waitForTimeout(900);
    return look();
  };
  const before = await go(0);
  expect(before.isCovered).toBe(false);
  await expectSeen(page, "Выложено");
  const height = await page.evaluate(() => innerHeight);
  const later = await go(height * 0.55);
  expect(Math.abs(later.top - before.top), "the window stays").toBeLessThan(1);
  expect(Math.abs(before.words - later.words - height * 0.55), "the words go").toBeLessThan(1.5);
  expect(later.isCovered).toBe(true);
  // When the words of the next scene rest, nothing of the rooms is left.
  await goTo(page, 8);
  expect(await page.evaluate(() => document.querySelector(".between")!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1);
  await expectSeen(page, "Из терминала");
});

test("when the film is over the words and the window go up together, as one picture", async ({ page }) => {
  await open(page);
  const places = async (over: number) => {
    await page.evaluate((over) => {
      const film = document.querySelector(".film")!.getBoundingClientRect();
      scrollTo(0, film.bottom + scrollY - document.querySelector(".stage")!.clientHeight + over);
    }, over);
    await page.waitForTimeout(900);
    return page.evaluate(() => ["#limits h2", ".window"].map((one) => document.querySelector(one)!.getBoundingClientRect().top));
  };
  const [words, frame] = await places(0) as [number, number];
  await expectSeen(page, shows.ru.limits[0]!);
  const [later, there] = await places(180) as [number, number];
  // Whole pixels of the screen are smaller than those of the page.
  for (const gone of [words - later, frame - there]) expect(Math.abs(gone - 180)).toBeLessThan(1.5);
});

test("the way to the source is on the page once, beside the last button, and the first one says what it needs", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page.locator(`main a[href="${product.repository}"], header a[href="${product.repository}"], footer a[href="${product.repository}"]`)).toHaveCount(1);
  await expect(page.locator("#yours").getByRole("link", { name: plain(text.source) })).toHaveAttribute("href", product.repository);
  await expect(page.getByText(text.needs)).toBeVisible({ visible: !isMobile });
});

test("only the person moves the page: wherever one stops, it stays", async ({ page }) => {
  await open(page);
  for (const name of [...sceneNames, "check", "answers"] as SceneName[]) {
    await goTo(page, moments[name], 0);
    const asked = await page.evaluate(() => scrollY);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => scrollY), name).toBe(asked);
    // A browser may correct the place at once. The last scene has to begin where the browser does.
    const from = await page.locator("#yours").evaluate((one) => Math.abs(Math.round(one.getBoundingClientRect().top)));
    if (name === "yours") expect(from).toBe(0);
  }
});

test("a conversation from the terminal is found, somebody else takes it over, and what was said is there", async ({ page }) => {
  await open(page);
  await goTo(page, 8.04);
  for (const words of ["Из терминала", "Выгрузка заказов", "ждёт сообщения"]) await expectSeen(page, words);
  const island = (await page.locator(".island").boundingBox())!;
  // Where the head of the list is, well inside the phone.
  const clip = { x: island.x + island.width * 0.12, y: island.y + island.height, width: island.width * 0.5, height: 36 };
  expect(await detail(page, await page.screenshot({ clip }))).toBeGreaterThan(0.02);
  await goTo(page, 8.53);
  await expectSeen(page, "Кто продолжит");
  // The list is darker behind the question, but it is still there.
  expect(await detail(page, await page.screenshot({ clip }))).toBeGreaterThan(0.01);
  await goTo(page, 8.96);
  expect(await screens(page), "nothing lies over the chat").toBe(1);
  for (const words of ["Codex", "Прочёл", "проходит."]) await expectSeen(page, words);
  expect(await isSeen(page, "Кто продолжит")).toBe(false);
  // Claude has begun it, and Codex goes on.
  expect(await heads(page)).toEqual(["up", "in", "up"]);
});

test("the proverb is broken where one would pause, and the download is in sight, on every first screen", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  const good = {
    ru: [
      ["Одна голова хорошо, а три лучше"],
      ["Одна голова хорошо,", "а три лучше"],
      ["Одна голова", "хорошо,", "а три лучше"],
    ],
    en: [["Three heads are better than one"], ["Three heads are", "better than one"]],
  };
  const kinds = languages.flatMap((language) => (["no-preference", "reduce"] as const).map((motion) => [language, motion] as const));
  for (const [language, reducedMotion] of kinds) {
    for (const [width, height] of [[360, 640], [390, 844], [834, 1194], [1024, 768], [1280, 720], [1440, 900]]) {
      const page = await browser.newPage({ viewport: { width: width!, height: height! }, reducedMotion, locale: language });
      await page.goto(info.project.use.baseURL! + `/${folderOf(language)}`);
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const { lines, button, head } = await page.evaluate(() => {
        const letters = document.createTreeWalker(document.querySelector("h1")!, NodeFilter.SHOW_TEXT);
        const lines = new Map<number, string>();
        for (let node = letters.nextNode(); node; node = letters.nextNode()) {
          [...node.textContent!].forEach((letter, place) => {
            const range = document.createRange();
            range.setStart(node!, place);
            range.setEnd(node!, place + 1);
            const { top, width } = range.getBoundingClientRect();
            if (width > 0) lines.set(Math.round(top), (lines.get(Math.round(top)) ?? "") + letter);
          });
        }
        const buttons = [...document.querySelectorAll(".get")].map((one) => one.getBoundingClientRect());
        const inHead = [...document.querySelectorAll<HTMLElement>(".head > *")].filter(({ offsetWidth }) => offsetWidth > 0);
        const sides = inHead.map((one) => one.getBoundingClientRect());
        return {
          lines: [...lines.values()],
          button: buttons.find(({ width }) => width > 0)!.bottom,
          head: {
            /** The least room between two of them, and to the right edge of the browser. */
            room: Math.min(...sides.map(({ right }, place) => (sides[place + 1]?.left ?? innerWidth) - right)),
            isWhole: inHead.every((one) => one.scrollWidth <= one.clientWidth + 1),
          },
        };
      });
      const where = `${language}, ${width}x${height}, ${reducedMotion}`;
      expect(good[language], where).toContainEqual(lines.map((line) => line.replace(/\s+/g, " ").trim()));
      expect(button, where).toBeLessThanOrEqual(height!);
      expect(head.room, `${where}: the head`).toBeGreaterThanOrEqual(15);
      expect(head.isWhole, `${where}: the head`).toBe(true);
      await page.close();
    }
  }
});

test("one head comes out and looks around alone, and then the other two join it", async ({ page }) => {
  const seen = await watchHeads(page);
  await page.goto("/");
  await expect.poll(seen).toContain("up up up");
  const told = await seen();
  const alone = told.indexOf("up, looks away away");
  expect(alone, told.join(" | ")).toBeGreaterThan(-1);
  // Nobody has written anything before all three were there.
  const together = told.indexOf("up up up");
  expect(together).toBeGreaterThan(alone);
  expect(told.slice(0, alone + 1).filter((one) => !one.endsWith("away away"))).toEqual([]);
});

test("whoever writes has its head in the window, and looks out again when it is done", async ({ page }) => {
  const seen = await watchHeads(page);
  await page.goto("/");
  await expect.poll(seen, { message: "all three write" }).toContain("in in in");
  await expect.poll(() => heads(page), { message: "all three are done" }).toEqual(["up", "up", "up"]);
  const before = (await seen()).length;
  await page.getByRole("button", { name: "Напиши тест" }).press("Enter");
  const since = async () => (await seen()).slice(before);
  await expect.poll(since, { message: "a question calls them back" }).toContain("in in in");
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
});

test("the head that has to wait for a yes comes up and looks at the person until the yes is there", async ({ page }) => {
  await open(page);
  // Now and then one of them blinks, and that is over in a moment.
  const expectHeads = (all: string[]) => expect.poll(() => heads(page)).toEqual(all);
  // One works, one looks on, and the third one is not needed.
  await goTo(page, 4.3);
  await expectHeads(["in", "up", "away"]);
  await goTo(page, moments.asks);
  await expectHeads(["up, looks", "up", "away"]);
  await goTo(page, 6.6);
  await expectHeads(["up, looks", "up", "up"]);
  // The push has been worth a flame, and then all of them are as always.
  await goTo(page, 6.95, 3600);
  await expectHeads(["up", "up", "up"]);
});

test("the three look up at whoever is about to download the app", async ({ page, isMobile }) => {
  test.skip(isMobile, "there is no pointer that comes near");
  await open(page);
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
  await page.getByRole("link", { name: plain(text.download) }).first().hover();
  await expect.poll(() => heads(page), { intervals: [50] }).toEqual(["up, looks", "up, looks", "up, looks"]);
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
});

test("with the keyboard alone one comes from the first scene to the last", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no Page Down");
  await open(page);
  const met = new Set<string>();
  await page.locator("body").press("Tab");
  for (let press = 0; press < 40; press += 1) {
    for (const name of sceneNames) {
      const isHere = await heading(page, name).evaluate((one) => {
        const { top, bottom } = one.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      });
      if (isHere) met.add(name);
    }
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(260);
  }
  expect([...met]).toEqual(sceneNames);
});

test("the Tab key leads from the download over the prepared questions to the end, and into nothing else", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Safari goes to links only when the person has asked for it");
  await open(page);
  await expect(page.getByRole("button", { name: "Напиши тест" })).toBeVisible();
  // What comes after the film is there only for those who have been near it.
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  // The film needs a moment to come back to its beginning, and only there the questions can be asked.
  await expect.poll(() => page.getByRole("button", { name: "Напиши тест" }).count()).toBe(1);
  const rooms = [
    ...looks.map((look) => text.looks.themes[look]),
    text.looks.day,
    text.looks.night,
    text.looks.next,
    ...moods.map((name) => text.looks.moods[name]),
    ...deeds.map((name) => text.deeds.names[name]),
    ...Object.entries(text.news.items).flatMap(([name, [title]]) => [title!, ...(name === "desk" ? [text.out.let, text.desk.allow, text.desk.deny, text.desk.close, text.desk.he] : [])]),
    text.news.all,
    ...sounds.map((name) => text.tea.tunes[name]),
  ];
  const way: string[] = [];
  for (let press = 0; press < 9 + rooms.length + text.asked.questions.length; press += 1) {
    await page.keyboard.press("Tab");
    way.push(await reached(page));
  }
  expect(way).toEqual([
    text.skip,
    texts.en.language,
    text.download,
    "Как лучше починить?",
    "Напиши тест",
    "Что ещё сломается?",
    ...rooms,
    ...text.asked.questions.map(({ ask }) => ask),
    text.download,
    text.source,
    texts.en.language,
  ]);
});

test("a prepared question is answered by all three, and the necks of those who write move and come to rest", async ({ page }) => {
  await open(page);
  const question = page.getByRole("button", { name: "Напиши тест" });
  await expect(question).toBeVisible();
  const says = () => page.locator(".stage [role=status]").textContent();
  /** Without the eyes, which may blink at any moment. */
  const necks = () =>
    page.locator(".necks path").evaluateAll((paths) => paths.map((path) => path.getAttribute("d")!.replace(/ZM.*/, "Z")).join());
  // On a busy machine they come to rest later. What they are compared with afterwards has to be the rest itself.
  let still = "";
  await expect.poll(async () => {
    const before = still;
    still = await necks();
    return still === before;
  }, { intervals: [600] }).toBe(true);
  await question.press("Enter");
  await expect.poll(necks, { message: "the necks move" }).not.toBe(still);
  await expect(question).toHaveCount(0);
  for (const words of ["Именно", "проходят."]) await expect.poll(says).toContain(words);
  await expect.poll(necks, { message: "the necks are still again" }).toBe(still);
  // The next question can be asked, and the keyboard is there already.
  await expect(page.getByRole("button", { name: "Что ещё сломается?" })).toBeFocused();
  await page.getByRole("button", { name: "Как лучше починить?" }).press("Enter");
  await expect.poll(says).toContain("Верны оба способа");
});

test("whoever scrolls back finds the first screen as it was", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(3000);
  const before = await page.screenshot();
  for (const moment of [4.8, 6.95, 8.96, 11, 14]) await goTo(page, moment, 400);
  await goTo(page, 0, 1200);
  await expect.poll(async () => difference(page, before, await page.screenshot())).toBeLessThan(0.002);
});

const everySize = [
  [360, 560],
  [375, 667],
  [390, 664],
  [430, 739],
  [667, 375],
  [844, 390],
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [1180, 820],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [1440, 1400],
];
/** The other language has the same layout. For its words the narrowest ones of each kind are enough. */
const narrowSizes = [[360, 560], [390, 664], [667, 375], [768, 1024], [1024, 768], [1280, 720]];
for (const [language, sizes] of [["ru", everySize], ["en", narrowSizes]] as const) {
  test(`nothing goes past the edge and nothing lies on the words, however large the browser is: ${language}`, async ({ browser }, info) => {
    test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
    test.setTimeout(240_000);
    for (const [width, height] of sizes) {
      const page = await browser.newPage({ viewport: { width: width!, height: height! }, locale: language });
      await page.goto(`${info.project.use.baseURL}/${folderOf(language)}`);
      await expectInPlace(page, `${width}x${height}`);
      await page.close();
    }
  });
}

test("on the narrowest phone the name and the button have room beside each other", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  for (const language of languages) {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, locale: language, isMobile: true, hasTouch: true });
    await page.goto(`${info.project.use.baseURL}/${folderOf(language)}`);
    await expect(page.locator(".head .get")).toBeVisible();
    const { right } = await page.locator(".head .get").evaluate((one) => one.getBoundingClientRect().toJSON());
    expect(right, language).toBeLessThanOrEqual(320 - 12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), language).toBe(320);
    await page.close();
  }
});

async function expectInPlace(page: Page, size: string) {
  await page.waitForFunction(() => document.querySelectorAll(".screen").length > 5);
  for (const name of sceneNames) {
    await goTo(page, moments[name], 350);
    const found = await page.evaluate((name) => {
      const box = (one: Element) => one.getBoundingClientRect();
      const [words, lead] = [box(document.querySelector(`#${name} .words`)!), box(document.querySelector(`#${name} .lead`)!)];
      // At the end it is the sign that stands above the words or beside them.
      const frame = box(document.querySelector(name === "yours" ? ".nest svg" : ".window")!);
      const beside = document.documentElement.dataset.words === "beside";
      const strip = Number.parseFloat(document.documentElement.style.getPropertyValue("--strip"));
      return {
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        left: words.left,
        right: innerWidth - words.right,
        top: words.top,
        free: beside ? frame.left - words.right : name === "yours" ? words.top - frame.bottom : frame.top - strip - lead.bottom,
        inside: innerWidth - frame.right,
      };
    }, name);
    const where = `${name} at ${size}`;
    expect(found.over, `${where}: wider than the browser`).toBeLessThanOrEqual(0);
    expect(Math.min(found.left, found.right), `${where}: the words at the side`).toBeGreaterThanOrEqual(16);
    expect(found.top, `${where}: the words at the top`).toBeGreaterThanOrEqual(16);
    expect(found.free, `${where}: the words and the window`).toBeGreaterThanOrEqual(4);
    expect(found.inside, `${where}: the window`).toBeGreaterThanOrEqual(8);
  }
}

test("everything that can be pressed is large enough for a finger", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  for (const link of await page.getByRole("link").all()) {
    if (!(await link.isVisible())) continue;
    expect((await link.boundingBox())!.height, (await link.textContent())!).toBeGreaterThanOrEqual(44);
  }
  for (const chip of await page.getByRole("button").all()) expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(40);
});

test("whoever does not read the language of the page finds the way to the other one at once", async ({ browser }, info) => {
  const { baseURL, viewport, isMobile, hasTouch } = info.project.use;
  const visit = async (locale: string, language: Language) => {
    const page = await browser.newPage({ viewport, isMobile, hasTouch, locale });
    await page.goto(`${baseURL}/${folderOf(language)}`);
    await expect(heading(page, "answers", language)).toBeVisible();
    return page;
  };
  const way = (page: Page, to: Language) => page.locator(".head").getByRole("link", { name: texts[to].language });
  for (const [locale, here, there] of [["en-US", "ru", "en"], ["ru-RU", "en", "ru"]] as const) {
    const page = await visit(locale, here);
    await expect(way(page, there)).toBeInViewport({ ratio: 1 });
    await way(page, there).click();
    await expect(heading(page, "answers", there)).toBeVisible();
    // Here it is at home. On a phone the head of the page has the download again, and the way back is at the end.
    await expect(page.getByRole("link", { name: plain(texts[there].download) }).first()).toBeInViewport({ ratio: 1 });
    await expect(way(page, here)).toBeVisible({ visible: !isMobile });
    await expect(page.locator(".foot").getByRole("link", { name: texts[here].language })).toHaveAttribute("lang", here);
    await page.close();
  }
});

test("a question is answered where it stands, and a link leads right into an answer", async ({ page }) => {
  const { questions } = text.asked;
  const answer = (id: string) => page.locator(`#asked #${id}`);
  await open(page);
  await expect(answer("terminal")).toBeHidden();
  await page.locator("#asked summary", { hasText: questions.find(({ id }) => id === "terminal")!.ask }).press("Enter");
  await expect(answer("terminal")).toBeVisible();
  await expect(answer("back")).toBeHidden();
  // The names of the answers are in links that are out in the world.
  expect(questions.map(({ id }) => id)).toEqual(texts.en.asked.questions.map(({ id }) => id));
  await page.goto("about:blank");
  await page.goto("/#delete");
  await expect(answer("delete")).toBeInViewport();
});

test("nobody is kept out: axe finds nothing in any scene, nor on the page without motion", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await open(page);
  for (const name of sceneNames) {
    await goTo(page, moments[name]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const told = violations.map(({ id, nodes }) => `${name}: ${id} ${nodes.map(({ html }) => html.slice(0, 120)).join()}`);
    expect(told).toEqual([]);
  }
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const still = await context.newPage();
  for (const language of languages) {
    await still.goto(new URL(`/${folderOf(language)}`, page.url()).href);
    const { violations } = await new AxeBuilder({ page: still }).analyze();
    expect(violations.map(({ id }) => `${language}: ${id}`)).toEqual([]);
  }
  await context.close();
});

test("if the script does not come, the page still says everything with words and pictures", async ({ page }) => {
  await page.route("**/site.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".stage")).toBeHidden();
  await expect(page.getByRole("img", { name: plain(text.scenes.answers.picture) })).toBeVisible();
});

for (const [who, options] of [
  ["without scripts", { javaScriptEnabled: false }],
  ["for those who want no motion", { reducedMotion: "reduce" }],
] as const) {
  test(`${who} it is a plain page: every scene has its words and its picture`, async ({ browser, baseURL }, info) => {
    const { viewport, isMobile, userAgent, deviceScaleFactor } = info.project.use;
    const page = await browser.newPage({ viewport, isMobile, userAgent, deviceScaleFactor, ...options });
    const all = complaints(page);
    await page.goto(baseURL!);
    await expect(page.locator(".stage")).toBeHidden();
    for (const name of sceneNames) {
      await expect(heading(page, name)).toBeVisible();
      if (name === "yours") continue;
      const picture = page.getByRole("img", { name: plain(text.scenes[name].picture) });
      await picture.scrollIntoViewIfNeeded();
      await expect(picture).toHaveJSProperty("complete", true);
      await expect.poll(() => picture.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(700);
      const { width, height } = (await picture.boundingBox())!;
      const real = await picture.evaluate((one: HTMLImageElement) => one.naturalWidth / one.naturalHeight);
      expect(width / height, "the picture is not pressed together").toBeCloseTo(real, 1);
    }
    await expect(page.getByRole("link", { name: plain(text.download) }).last()).toHaveAttribute("href", /releases\/latest/);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    expect(all).toEqual([]);
    await page.close();
  });
}

test("a phone that has been turned shows the same as a page that was opened on its side", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  await goTo(page, moments.phone);
  const onItsSide = { width: 734, height: 343 };
  await page.setViewportSize(onItsSide);
  const other = await page.context().newPage();
  await other.setViewportSize(onItsSide);
  await open(other);
  const seen = async (one: Page, moment: number) => {
    await one.bringToFront();
    // At the end they need a moment to lie down.
    await goTo(one, moment, 2600);
    return one.screenshot({ animations: "disabled" });
  };
  for (const moment of [moments.asks, moments.above, moments.yours]) {
    const [turned, opened] = [await seen(page, moment), await seen(other, moment)];
    expect(await difference(page, turned, opened), `at ${moment}`).toBeLessThan(0.01);
  }
});

test("the folder works from any place, also from the disk", async ({ page }) => {
  const folder = test.info().outputPath("Some folder", "страница");
  await cp(join(site, "dist"), folder, { recursive: true });
  const all = complaints(page);
  for (const language of languages) {
    await open(page, pathToFileURL(join(folder, folderOf(language), "index.html")).href);
    await goTo(page, moments.above);
    for (const words of shows[language].above) await expectSeen(page, words);
    expect(await page.evaluate(() => [...document.fonts].filter(({ status }) => status === "loaded").length)).toBeGreaterThan(3);
  }
  expect(all).toEqual([]);
});

test("on a slow phone the first screen is there within two seconds and does not jump, and the script is small", async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== "chromium", "only Chrome can be slowed down");
  const weigh = async (name: string) => gzipSync(await readFile(join(site, "dist", name))).length / 1024;
  expect(await weigh("site.js")).toBeLessThan(80);
  // Two windows of the app are in it, that of the Mac and that of the phone. Whatever the first of them gets makes this heavier, and what is
  // meant stands below: the first screen is there in time.
  for (const language of languages) expect(await weigh(`${folderOf(language)}index.html`)).toBeLessThan(42);
  await page.setViewportSize({ width: 390, height: 664 });
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  const slow = { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 };
  await session.send("Network.emulateNetworkConditions", slow);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto("/");
  await page.waitForTimeout(3500);
  const entries = <T extends PerformanceEntry>(type: string) =>
    page.evaluate(
      (type) =>
        new Promise<T[]>((done) => {
          const told = new PerformanceObserver((list) => done(list.getEntries().map((entry) => entry.toJSON())));
          told.observe({ type, buffered: true });
          setTimeout(() => done([]), 300);
        }),
      type,
    );
  const paints = await entries("largest-contentful-paint");
  const jumps = await entries<PerformanceEntry & { value: number }>("layout-shift");
  info.annotations.push({ type: "first screen", description: `${Math.round(paints.at(-1)!.startTime)} ms` });
  expect(paints.at(-1)!.startTime).toBeLessThan(2000);
  expect(jumps.reduce((sum, { value }) => sum + value, 0)).toBeLessThan(0.02);
});

test("the name and the address stand in one file only", async () => {
  test.skip(test.info().project.name !== "chrome");
  const skipped = /^(node_modules|dist|shots|test-results)\b|pnpm-lock/;
  const files = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name).slice(site.length + 1))
    .filter((path) => !skipped.test(path) && /\.(ts|css|html|json|yaml|svg)$/.test(path));
  expect(files.length).toBeGreaterThan(40);
  const { name, latin, repository, address } = product;
  const told: string[] = [];
  for (const path of files) {
    const words = await readFile(join(site, path), "utf8");
    if ([name, latin, repository, new URL(address).hostname].some((one) => words.includes(one))) told.push(path);
  }
  expect(told).toEqual(["src/product.ts"]);
  // The app may be called otherwise for a while, but not here.
  const called = /app: \{\s*name: "([^"]+)"/.exec(await readFile(join(site, "../web/src/text/ru.ts"), "utf8"))![1]!;
  const own = ["index.html", "wide.js", "phone.js", "rooms-wide.js", "rooms-phone.js"];
  for (const file of ["404.html", "site.js", ...languages.flatMap((one) => own.map((name) => folderOf(one) + name))]) {
    const words = await readFile(join(site, "dist", file), "utf8");
    expect(words, file).not.toMatch(/%(name|latin)%/);
    if (called !== name && called !== latin) expect(words, file).not.toContain(called);
  }
  expect(await readFile(join(site, "dist/index.html"), "utf8")).toContain(`<title>${name}`);
});

test("an address where nothing is says so, shows who it was, and leads back", async ({ page }) => {
  const all = complaints(page);
  const answer = await page.goto("/some/where/else");
  expect(answer!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: plain(text.missing.title) })).toBeVisible();
  // With the letters of the page a heading may take two lines.
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  expect(await page.evaluate(() => [...document.fonts].some(({ status }) => status === "loaded"))).toBe(true);
  await expect(page.getByRole("img", { name: plain(text.missing.picture) })).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".culprit [fill='var(--smoke)']")).toHaveCount(1);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
  const back = page.getByRole("link", { name: plain(text.missing.back) });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(heading(page, "answers")).toBeVisible();
  // The answer itself is a 404, and the browser says so. Nothing else has failed.
  expect(all.filter((one) => !/404/.test(one) || !/some\/where\/else|Failed to load/.test(one))).toEqual([]);
});

const once = () => test.skip(test.info().project.name !== "chrome", "the files are the same everywhere");
const built = (folder: string) => (file: string) => readFile(join(folder, file), "utf8");
const all = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map(([, found]) => found!);

test("the web host, messengers and search engines find what they need, for each language", async () => {
  once();
  const read = built(join(site, "dist"));
  const { address, name, latin } = product;
  const addresses = { ru: `${address}/`, en: `${address}/en/` };
  expect((await read("CNAME")).trim()).toBe(new URL(address).hostname);
  expect(await read("robots.txt")).toContain(`Sitemap: ${address}/sitemap.xml`);
  expect(all(await read("sitemap.xml"), /<loc>([^<]+)</g)).toEqual(Object.values(addresses));
  expect(await read("404.html")).toContain('content="noindex"');
  for (const language of languages) {
    const page = await read(`${folderOf(language)}index.html`);
    const own = addresses[language];
    expect(page).toContain(`<html lang="${language}">`);
    expect(page).toContain(`<title>${{ ru: name, en: latin }[language]}`);
    expect(page).toContain(`<link rel="canonical" href="${own}">`);
    expect(page).toContain(`<meta property="og:url" content="${own}">`);
    expect(page).toContain(`<meta property="og:image" content="${own}picture.png">`);
    const others = [...page.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)];
    expect(others.map(([, one, where]) => [one, where])).toEqual([...Object.entries(addresses), ["x-default", addresses.en]]);
    const picture = await readFile(join(site, "dist", folderOf(language), "picture.png"));
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

test("whatever a page asks for is there, and the English one has nothing Russian in it, not even in the window", async () => {
  once();
  const read = built(join(site, "dist"));
  for (const language of languages) {
    const folder = folderOf(language);
    const page = await read(`${folder}index.html`);
    const around = page.replace(/<(template|style)\b[^]*?<\/\1>/g, "");
    const near = all(around, /(?:src|srcset|href|data-sound)="([^":#]+)"/g);
    expect(near.length).toBeGreaterThan(15);
    for (const one of [...near, ...all(page, /url\("([^"]+)"\)/g), "wide.js", "phone.js", "rooms-wide.js", "rooms-phone.js"]) {
      const file = join(site, "dist", folder, one);
      await expect(readFile(file.endsWith("/") ? join(file, "index.html") : file), `${folder}${one}`).resolves.toBeTruthy();
    }
  }
  const words = await Promise.all(["index.html", "wide.js", "phone.js", "rooms-wide.js", "rooms-phone.js"].map((file) => read(`en/${file}`)));
  const ways = /lang="ru">[^<]+</g;
  expect(all(words.join("").replace(ways, ""), /(.{0,40}[а-яё].{0,40})/gi)).toEqual([]);
  const missing = await read("404.html");
  for (const language of languages) expect(missing).toContain(`<div lang="${language}">`);
  expect(/<div lang="en">[^]*?<\/div>/.exec(missing)![0]).not.toMatch(/[а-яё]/i);
});
