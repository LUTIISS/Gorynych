import type { Page } from "@playwright/test";
import { arrived, attach, fingers, isDrawn, paper, picture, saidWith } from "./file-steps.ts";
import { expect, test } from "./setup.ts";
import { boxOf, leftBelow, messages } from "./steps.ts";

const viewer = (page: Page) => page.getByRole("dialog");
const shown = (page: Page) => viewer(page).getByRole("img");
const thumb = (page: Page, name: string) => messages(page).last().getByRole("button", { name, exact: true });

/** How much larger than whole the picture is, and how far its middle has been moved. */
const view = (page: Page) =>
  shown(page).evaluate((one) => {
    const { a, e, f } = new DOMMatrix(getComputedStyle(one).transform);
    return { scale: Math.round(a * 100) / 100, x: Math.round(e), y: Math.round(f) };
  });

test("a picture has its place before it is loaded, and is never larger than it is", async ({ page, core, viewport }) => {
  saidWith(core, "Вот, посмотри", [picture("экран.png", 1600, 900)]);
  const release = core.hold("GET /api/files/");
  await page.goto(`${core.url}/chat/safari`);
  const before = await boxOf(thumb(page, "экран.png"));
  expect(before.width / before.height).toBeCloseTo(16 / 9, 1);
  // At most 320 px high, and on a phone as wide as the message.
  if (viewport!.width > 700) expect(before.height).toBeCloseTo(320, 0);
  else expect(before.width).toBeGreaterThan(viewport!.width - 60);
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  release();
  await expect.poll(() => isDrawn(thumb(page, "экран.png").getByRole("img"))).toBe(true);
  expect(await boxOf(thumb(page, "экран.png"))).toEqual(before);
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  // As it is shown in a chat, and not the file itself.
  expect(core.sent("GET /api/files/").map(({ path }) => path.split("?")[1])).toEqual(["small=true"]);

  saidWith(core, "И значок", [picture("значок.png", 24, 24)]);
  const small = await boxOf(thumb(page, "значок.png"));
  expect([small.width, small.height]).toEqual([56, 56]);
});

test("a picture that was just sent from here is shown at once and not loaded back", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, picture("экран.png", 2560, 1440), picture("кнопка.png", 300, 90));
  await arrived(page, 2);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  for (const name of ["экран.png", "кнопка.png"]) {
    await expect.poll(() => isDrawn(thumb(page, name).getByRole("img"))).toBe(true);
  }
  await expect.poll(() => core.events.at(-1)!.body.kind).toBe("user");
  await thumb(page, "экран.png").click();
  await expect.poll(() => isDrawn(shown(page))).toBe(true);
  expect(core.sent("GET /api/files/")).toHaveLength(0);
});

test("a picture is in sight all the way, and does not blink when its message goes", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const release = core.hold("POST /api/files");
  await attach(page, picture("экран.png", 2560, 1440));
  await expect(page.getByRole("img", { name: "экран.png" })).toBeVisible();
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(messages(page).last()).toContainText("Уйдёт, как только дойдут файлы.");
  // In every frame that is drawn from here on.
  await page.evaluate(() => {
    const watched = window as unknown as { frames: number; empty: number };
    Object.assign(watched, { frames: 0, empty: 0 });
    const look = () => {
      const image = [...document.querySelectorAll<HTMLImageElement>("article img")].at(-1);
      watched.frames += 1;
      if (!image?.complete || image.naturalWidth === 0) watched.empty += 1;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  release();
  await expect(thumb(page, "экран.png")).toBeVisible();
  await expect.poll(() => core.events.at(-1)!.body.kind).toBe("user");
  await page.waitForTimeout(300);
  const [frames, empty] = await page.evaluate(() => {
    const watched = window as unknown as { frames: number; empty: number };
    return [watched.frames, watched.empty];
  });
  expect(frames).toBeGreaterThan(5);
  expect(empty).toBe(0);
});

test("several pictures share one shape, other files lie below, and a press saves one", async ({ page, core }) => {
  const names = ["один.png", "два.png", "три.png"];
  saidWith(core, "", [...names.map((name) => picture(name, 390, 844)), paper("бриф.pdf", 1_240_000)]);
  await page.goto(`${core.url}/chat/safari`);
  const boxes = [];
  for (const name of names) boxes.push(await boxOf(thumb(page, name)));
  expect(new Set(boxes.map(({ y }) => Math.round(y))).size).toBe(1);
  expect(new Set(boxes.map(({ width }) => Math.round(width))).size).toBe(1);
  const link = messages(page).last().getByRole("link", { name: "Сохранить файл: бриф.pdf PDF 1,2 МБ" });
  expect((await boxOf(link)).y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height);
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toBe("бриф.pdf");
});

test("a press shows the whole picture over everything, and the keys lead round and back", async ({ page, core, viewport }) => {
  const names = ["один.png", "два.png", "три.png"];
  saidWith(core, "Три варианта", names.map((name, place) => picture(name, 1600, 700 + place * 100)));
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "два.png").click();
  await expect(page.getByRole("dialog", { name: "два.png" })).toBeFocused();
  await expect(viewer(page).getByText("2 из 3", { exact: true })).toBeVisible();
  await expect(viewer(page).getByRole("status").first()).toHaveText("два.png, 2 из 3");
  const box = await boxOf(shown(page));
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport!.width);
  expect(box.width / box.height).toBeCloseTo(2, 1);

  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: "три.png" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: "один.png" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("dialog", { name: "три.png" })).toBeVisible();
  await viewer(page).getByRole("button", { name: "Предыдущая" }).click();
  await expect(page.getByRole("dialog", { name: "два.png" })).toBeVisible();
  // It is in the address, and comes back to the same one.
  await page.reload();
  await expect(page.getByRole("dialog", { name: "два.png" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("closed in any way, it leaves the person where the picture was", async ({ page, core }) => {
  saidWith(core, "Вот", [picture("экран.png", 900, 300)]);
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "экран.png").click();
  // The viewer is a part that comes later. An Escape before it is there closes nothing.
  await expect(shown(page)).toBeVisible();
  // Alone it leads nowhere.
  await expect(viewer(page).getByRole("button", { name: "Следующая" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect(thumb(page, "экран.png")).toBeFocused();

  await thumb(page, "экран.png").click();
  const box = await boxOf(shown(page));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 40);
  await expect(viewer(page)).toHaveCount(0);

  await thumb(page, "экран.png").click();
  await expect(shown(page)).toBeVisible();
  await page.goBack();
  await expect(viewer(page)).toHaveCount(0);
  await expect(messages(page).last()).toContainText("Вот");

  await thumb(page, "экран.png").click();
  await viewer(page).getByRole("button", { name: "Закрыть" }).click();
  await expect(viewer(page)).toHaveCount(0);
});

test("a mouse brings a picture closer with a press and moves it, but not out of sight", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has fingers");
  saidWith(core, "Вот", [picture("экран.png", 2000, 1000)]);
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "экран.png").click();
  await expect.poll(() => isDrawn(shown(page))).toBe(true);
  const box = await boxOf(shown(page));
  // What is under the pointer stays there.
  const at = [box.x + box.width / 4, box.y + box.height / 4] as const;
  await page.mouse.click(...at);
  await expect.poll(async () => (await view(page)).scale).toBe(2);
  expect(await view(page)).toEqual({ scale: 2, x: Math.round(box.width / 4), y: Math.round(box.height / 4) });
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] - 100, at[1] - 50, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => view(page)).toEqual({ scale: 2, x: Math.round(box.width / 4) - 100, y: Math.round(box.height / 4) - 50 });
  await page.mouse.wheel(4000, 0);
  await expect.poll(async () => (await boxOf(shown(page))).x + (await boxOf(shown(page))).width).toBeCloseTo(1280, 0);
  // Two fingers on a trackpad.
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -50);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await view(page)).scale).toBeGreaterThan(3);
  await page.mouse.click(...at);
  await expect.poll(() => view(page)).toEqual({ scale: 1, x: 0, y: 0 });
  await expect(viewer(page)).toBeVisible();
});

test("two fingers bring a picture closer, and one leads to the next", async ({ page, core }) => {
  saidWith(core, "Вот", [picture("один.png", 1200, 800), picture("два.png", 1200, 800)]);
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "один.png").click();
  await expect.poll(() => isDrawn(shown(page))).toBe(true);
  const hand = await fingers(shown(page));
  await hand.down(0, -40, 0);
  await hand.down(1, 40, 0);
  await hand.move(0, -80, 0);
  await hand.move(1, 80, 0);
  await expect.poll(() => view(page)).toEqual({ scale: 2, x: 0, y: 0 });
  await hand.up(0, -80, 0);
  // The one that is left moves it, and this is no swipe.
  await hand.move(1, 20, 0);
  await hand.up(1, 20, 0);
  await expect.poll(async () => (await view(page)).x).toBe(-60);
  await expect(page.getByRole("dialog", { name: "один.png" })).toBeVisible();
  await hand.down(0, -80, 0);
  await hand.down(1, 80, 0);
  await hand.move(0, -10, 0);
  await hand.move(1, 10, 0);
  await hand.up(0, -10, 0);
  await hand.up(1, 10, 0);
  await expect.poll(() => view(page)).toEqual({ scale: 1, x: 0, y: 0 });

  // Followed, and let go too early.
  await hand.down(0, 0, 0);
  await hand.move(0, -20, 0);
  await expect.poll(async () => (await view(page)).x).toBe(-20);
  await page.waitForTimeout(200);
  await hand.up(0, -20, 0);
  await expect.poll(async () => (await view(page)).x).toBe(0);
  await expect(page.getByRole("dialog", { name: "один.png" })).toBeVisible();
  await hand.down(0, 100, 0);
  await hand.move(0, -60, 4);
  await hand.up(0, -60, 4);
  await expect(page.getByRole("dialog", { name: "два.png" })).toBeVisible();
  await expect.poll(() => view(page)).toEqual({ scale: 1, x: 0, y: 0 });
});

test("the original opens beside the page and can be saved", async ({ page, core }) => {
  const [id] = saidWith(core, "Вот", [picture("экран.png", 1600, 900)]);
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "экран.png").click();
  const original = viewer(page).getByRole("link", { name: "Открыть оригинал" });
  await expect(original).toHaveAttribute("href", `/api/files/${id}`);
  const opened = page.waitForEvent("popup");
  await original.click();
  await (await opened).close();
  await expect(shown(page)).toHaveAttribute("src", `/api/files/${id}?small=true`);
  const download = page.waitForEvent("download");
  await viewer(page).getByRole("link", { name: "Сохранить" }).click();
  expect((await download).suggestedFilename()).toBe("экран.png");
});

test("in a window of the app, which has no tabs, the original takes the place of the picture and comes closer", async ({
  page,
  core,
}) => {
  const [id, broken] = saidWith(core, "Вот", [picture("экран.png", 1600, 900), picture("IMG_0412.png", 1600, 900)]);
  const { bytes, ...kept } = core.shelf.kept.get(broken!)!;
  core.shelf.kept.set(broken!, { ...kept, bytes: Buffer.from("only the camera can read this"), copy: bytes });
  core.app = { atLogin: false };
  await page.goto(`${core.url}/chat/safari`);
  await thumb(page, "экран.png").click();
  await expect.poll(() => isDrawn(shown(page))).toBe(true);
  const release = core.hold(`GET /api/files/${id}`);
  const original = viewer(page).getByRole("link", { name: "Открыть оригинал" });
  await original.click();
  await expect(viewer(page).getByText("Открываю оригинал")).toBeVisible();
  release();
  await expect(shown(page)).toHaveAttribute("src", `/api/files/${id}`);
  await expect.poll(async () => (await view(page)).scale).toBeGreaterThanOrEqual(2);
  await expect(viewer(page).getByText("Открываю оригинал")).toHaveCount(0);

  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: "IMG_0412.png" })).toBeVisible();
  await original.click();
  await expect(viewer(page).getByText("Оригинал здесь не открылся. Его можно сохранить.")).toBeVisible();
  await expect.poll(() => isDrawn(shown(page))).toBe(true);
});

test("a picture that could not be loaded says its name, and comes when the Mac is back", async ({ page, core }) => {
  saidWith(core, "Вот", [picture("экран.png", 800, 400)]);
  core.failures.push({ request: "GET /api/files/", how: "refuse", problem: "Такого файла больше нет", times: 2 });
  await page.goto(`${core.url}/chat/safari`);
  const button = thumb(page, "экран.png");
  await expect(button).toHaveText("экран.png");
  // A press tries again, and does not open what is not there.
  await button.click();
  await expect(button).toHaveText("экран.png");
  await expect(viewer(page)).toHaveCount(0);
  await core.stop();
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeVisible();
  await core.wakeUp();
  await expect.poll(() => button.getByRole("img").count()).toBe(1);
  await expect.poll(() => isDrawn(button.getByRole("img"))).toBe(true);
});
