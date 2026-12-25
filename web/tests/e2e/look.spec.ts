import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { lanes } from "./steps.ts";

const html = (page: Page) => page.locator("html");
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** What `index.css` says for the ground of each palette, light and dark. */
const grounds = {
  graphite: ["rgb(251, 251, 252)", "rgb(23, 23, 26)"],
  plum: ["rgb(245, 244, 241)", "rgb(28, 26, 25)"],
  night: ["rgb(248, 247, 251)", "rgb(20, 18, 27)"],
} as const;

test("the page has the chosen look from the first frame, and changes with it on every device at once", async ({ page, core }) => {
  await page.emulateMedia({ colorScheme: "light" });
  core.state.settings = { theme: "dark", palette: "plum" };
  // Before the page has any settings of its own: the stream does not answer yet.
  const letGo = core.hold("GET /api/stream");
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("status", { name: "Загружаю" }).first()).toBeVisible();
  expect(await ground(page)).toBe(grounds.plum[1]);
  letGo();
  await expect(lanes(page, "Claude").first()).toBeVisible();
  expect(await ground(page)).toBe(grounds.plum[1]);

  // Somebody changes it on the phone.
  core.state.settings = { palette: "night", text: "large" };
  core.push({ type: "settings", settings: core.state.settings, language: "ru" });
  await expect.poll(() => ground(page)).toBe(grounds.night[0]);
  await expect(html(page)).toHaveAttribute("data-text", "large");
  await expect(html(page)).not.toHaveAttribute("data-theme");
  await expect(page.locator("meta[name=theme-color]").first()).toHaveAttribute("content", grounds.night[0]);

  // Nothing that makes sense is stored, so it is the usual one.
  core.push({ type: "settings", settings: { palette: "ultraviolet", theme: 5 }, language: "ru" });
  await expect.poll(() => ground(page)).toBe(grounds.graphite[0]);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => ground(page)).toBe(grounds.graphite[1]);
  await expect(page.locator("meta[name=theme-color]").first()).toHaveAttribute("content", grounds.graphite[1]);
});

/** Everything that can be pressed or read and lies on the strip of 28 px at the upper edge. */
const onTheStrip = (page: Page) =>
  page.evaluate(() => {
    const found = new Set<string>();
    for (let x = 4; x < innerWidth; x += 9) {
      for (const y of [3, 14, 26]) {
        const top = document.elementFromPoint(x, y);
        const thing = top?.closest(
          "a, button, input, textarea, h1, h2, h3, p, kbd, svg, article, [role=option], [role=menu], [role=listbox]",
        );
        if (thing) found.add(`${thing.tagName} ${thing.getAttribute("aria-label") ?? thing.textContent?.slice(0, 30)}`);
      }
    }
    return [...found];
  });

test("in a window of the app nothing lies on the strip that belongs to macOS, and the colours go up to the edge", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "the app is for the Mac");
  core.app = { atLogin: false, notices: true };
  const openModes = (page: Page) => page.getByRole("button", { name: /^Режим/ }).click();
  const places: { path: string; size?: { width: number; height: number }; act?(page: Page): Promise<void> }[] = [
    { path: "/chat/order" },
    { path: "/new" },
    { path: "/settings" },
    { path: "/chats?open=search" },
    // So low that the dialog takes all there is.
    { path: "/chat/safari?open=settings", size: { width: 1280, height: 480 } },
    // The sidebar is a strip of icons here.
    { path: "/chat/order", size: { width: 820, height: 700 } },
    { path: "/w/order", size: { width: 560, height: 780 } },
    { path: "/w/order?open=settings", size: { width: 380, height: 420 } },
    { path: "/w/order?open=search", size: { width: 380, height: 420 } },
    // Menus grow up from the field for the message, as far as they are let.
    { path: "/chat/order", size: { width: 1100, height: 560 }, act: openModes },
    { path: "/w/order", size: { width: 380, height: 420 }, act: openModes },
  ];
  for (const { path, size, act } of places) {
    await test.step(`${path} ${size?.width ?? ""}${act ? ", with its menu" : ""}`, async () => {
      await page.setViewportSize(size ?? viewport!);
      await page.goto(core.url + path);
      await expect(page.getByRole("status", { name: "Загружаю" })).toHaveCount(0);
      if (path.includes("open=")) await expect(page.getByRole("dialog")).toBeVisible();
      await act?.(page);
      await page.waitForTimeout(250);
      expect(await onTheStrip(page)).toEqual([]);
    });
  }

  // The three buttons lie on one ground, also where the sidebar is only a strip of icons.
  const BUTTONS = 70;
  await page.setViewportSize({ width: 820, height: 700 });
  await page.goto(`${core.url}/chat/order`);
  expect((await page.getByRole("complementary").boundingBox())!.width).toBeGreaterThan(BUTTONS);

  await page.setViewportSize(viewport!);
  await page.goto(`${core.url}/chat/order`);
  await expect(page.getByRole("complementary")).toBeVisible();
  const colorAt = (x: number) =>
    page.evaluate((x) => {
      let one: Element | null = document.elementFromPoint(x, 1);
      while (one && getComputedStyle(one).backgroundColor === "rgba(0, 0, 0, 0)") one = one.parentElement;
      return getComputedStyle(one ?? document.body).backgroundColor;
    }, x);
  const side = await page.getByRole("complementary").evaluate((one) => getComputedStyle(one).backgroundColor);
  expect(await colorAt(40)).toBe(side);
  expect(await colorAt(700)).toBe(await ground(page));

  // In a browser there is no such strip, and no room is given away for it.
  core.app = undefined;
  await page.goto(`${core.url}/chat/order`);
  await expect(page.getByRole("complementary")).toBeVisible();
  const top = await page.getByRole("complementary").getByRole("link", { name: "Горыныч", exact: true }).boundingBox();
  expect(top!.y).toBeLessThan(28);
});

test("found words, limits and those who wait have the colours of their meaning in every palette", async ({ page, core }) => {
  const seen = new Set<string>();
  for (const palette of ["graphite", "plum", "sand", "night"]) {
    core.state.settings = { palette };
    await page.goto(`${core.url}/chat/order`);
    const asks = page.getByText("Codex просит разрешения");
    await expect(asks).toBeVisible();
    seen.add(await asks.evaluate((one) => getComputedStyle(one).color));
  }
  expect(seen.size).toBe(1);
});

test("the app takes another icon, and what each is about is told while the mouse is on it", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/settings`);
  const group = page.getByRole("radiogroup", { name: word("Значок", "Icon"), exact: true });
  const of = (name: string) => group.getByRole("radio", { name, exact: true });
  const about = group.locator("xpath=following-sibling::p[1]");
  await group.scrollIntoViewIfNeeded();
  await expect(group.getByRole("radio")).toHaveCount(11);
  await expect(of(word("Три головы", "Three heads"))).toBeChecked();
  // Each of them is really there, and none is only its name.
  const seen = await group.locator("img").evaluateAll((all) => Promise.all(all.map(async (one) => (await (one as HTMLImageElement).decode(), (one as HTMLImageElement).naturalWidth))));
  expect(seen.every((width) => width > 0)).toBe(true);

  const egg = of(word("Игла в яйце", "Needle in an egg"));
  if (isWide(viewport?.width)) {
    await egg.hover();
    await expect(about).toContainText(word("Там, где и лежал", "Where it has always been"));
    expect(core.state.settings.icon, "to look at it is not to take it").toBeUndefined();
  }
  await egg.click();
  await expect.poll(() => core.state.settings.icon).toBe("egg");
  await expect(egg).toBeChecked();
  await expect(egg).toHaveAccessibleDescription(new RegExp(word("Там, где и лежал", "Where it has always been")));
  // A phone finds it here when the page is put on the Home Screen.
  const link = page.locator("link[rel=apple-touch-icon]");
  await expect(link).toHaveAttribute("href", "/icons/choice/egg.png");
  expect((await page.request.get(`${core.url}/icons/choice/egg.png`)).headers()["content-type"]).toContain("image/png");

  // The arrows go through them like through every set of this kind, and the usual one leaves nothing behind in the settings.
  await of(word("С Новым годом", "Happy New Year")).click();
  if (isWide(viewport?.width)) await page.keyboard.press("ArrowLeft");
  else await of(word("Три головы", "Three heads")).click();
  await expect(of(word("Три головы", "Three heads"))).toBeChecked();
  await expect.poll(() => core.state.settings.icon ?? null).toBeNull();
  await expect(link).toHaveAttribute("href", "/icons/apple-touch-icon.png");
});

test("a theme of the library lights the page, draws beside the field where there is room, and fetches only what it shows", async ({ page, core, viewport }) => {
  const fetched: string[] = [];
  page.on("request", (request) => void (/\/assets\/(day|night)-/.test(request.url()) && fetched.push(request.url())));
  core.state.settings = { theme: "dark", palette: "lake" };
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Claude").first()).toBeVisible();
  const shore = page.locator(".theme-shore");
  const light = () => page.evaluate(() => getComputedStyle(document.body).backgroundImage);
  expect(await light()).toContain("radial-gradient");
  if (!isWide(viewport?.width)) {
    await expect(shore).toBeHidden();
    return expect(fetched).toEqual([]);
  }
  await expect(shore).toBeVisible();
  await expect.poll(() => fetched.length).toBe(1);
  expect(fetched[0]).toContain("/night-");
  // The field stands in front of it, and nothing that can be read or pressed lies on it.
  const words = await page.evaluate(() => {
    const strip = document.querySelector(".theme-shore")!.getBoundingClientRect();
    const field = document.querySelector("form:has(textarea)")!.getBoundingClientRect();
    return [...document.querySelectorAll("main p, main button, main a, main textarea, main label")].filter((one) => {
      const box = one.getBoundingClientRect();
      const isOnIt = box.bottom > strip.top + 1 && box.top < strip.bottom - 1 && box.width > 0;
      return isOnIt && (box.left < field.left - 1 || box.right > field.right + 1);
    }).length;
  });
  expect(words).toBe(0);

  // One of the four that are only colours has neither.
  core.state.settings = { theme: "dark" };
  core.push({ type: "settings", settings: core.state.settings, language: "ru" });
  await expect.poll(light).not.toContain("gradient");
  await expect.poll(() => shore.evaluate((one) => getComputedStyle(one).backgroundImage)).toBe("none");
});

test("all themes are one choice in the settings, those with a light in a part of their own", async ({ page, core }) => {
  await page.goto(`${core.url}/settings`);
  const group = page.getByRole("radiogroup", { name: word("Палитра", "Palette"), exact: true });
  await expect(group.getByRole("radio")).toHaveCount(12);
  await expect(group).toContainText(word("Опыты", "Experiments"));
  await group.getByRole("radio", { name: word("Шахта", "Mine") }).check({ force: true });
  await expect.poll(() => core.state.settings.palette).toBe("mine");
  await expect(html(page)).toHaveAttribute("data-palette", "mine");
  await expect(group.getByRole("radio", { checked: true })).toHaveCount(1);
});

test("a chat goes out softly over the field, and only where light falls on it that takes a mask", async ({ page, core, viewport }) => {
  const strip = () =>
    page.evaluate(() => {
      const { maskImage, opacity } = getComputedStyle(document.querySelector(".theme-fade")!, "::before");
      return { hasMask: maskImage !== "none", isSeen: opacity === "1" };
    });
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Claude").first()).toBeVisible();
  expect(await strip()).toEqual({ hasMask: false, isSeen: true });

  core.push({ type: "settings", settings: { palette: "stove" }, language: "ru" });
  await expect(html(page)).toHaveAttribute("data-palette", "stove");
  // A phone paints a mask anew with everything that scrolls beneath it, so it has none, and no strip where light comes from below.
  expect(await strip()).toEqual(isWide(viewport?.width) ? { hasMask: true, isSeen: true } : { hasMask: false, isSeen: false });
});
