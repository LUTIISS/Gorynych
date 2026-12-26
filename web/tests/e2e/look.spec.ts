import type { Locator, Page } from "@playwright/test";
import { palettes } from "../../src/state/look.ts";
import { fromLibrary } from "../mock/from-library.ts";
import { openOverview } from "./overview-steps.ts";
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

/** How far what is chosen stands out from what it lies on, in every palette by day and by night: 1 is not at all. */
const standsOut = (chosen: Locator) =>
  chosen.evaluate((row, palettes) => {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const lightOf = (colours: string[]) => {
      for (const colour of colours) {
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
      }
      const [red, green, blue] = [...pen.getImageData(0, 0, 1, 1).data].map((one) => (one / 255 <= 0.04045 ? one / 255 / 12.92 : ((one / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue! + 0.05;
    };
    const { dataset, style } = document.documentElement;
    const found: Record<string, number> = {};
    (row as HTMLElement).style.transition = "none";
    for (const palette of palettes) {
      dataset.palette = palette;
      for (const theme of ["light", "dark"]) {
        dataset.theme = theme;
        style.colorScheme = theme;
        const under: string[] = [];
        for (let one = row.parentElement; one; one = one.parentElement) under.unshift(getComputedStyle(one).backgroundColor);
        const [ground, own] = [lightOf(under), lightOf([...under, getComputedStyle(row).backgroundColor])];
        found[`${palette}, ${theme}`] = Math.max(ground, own) / Math.min(ground, own);
      }
    }
    return found;
  }, palettes);

test("which page of the settings, which skill and which of its versions is open can be seen in every palette", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone shows one thing at a time");
  await page.setViewportSize({ width: 1440, height: 900 });
  fromLibrary(core);
  const main = page.getByRole("main");
  const places: { path: string; chosen: Locator }[] = [
    { path: "/settings/look", chosen: main.getByRole("navigation").getByRole("link", { name: "Вид", exact: true }) },
    { path: "/skills/yours%3Aux-copy", chosen: main.locator("ul a[aria-current=page]") },
    { path: "/skills/yours%3Aux-copy", chosen: main.locator("ol a[aria-current=true]") },
  ];
  for (const { path, chosen } of places) {
    await page.goto(core.url + path);
    // One of the older versions, because the newest is the skill itself
    if (chosen === places[2]!.chosen) await main.locator("ol a").nth(2).click();
    await expect(chosen).toHaveCount(1);
    const weak = Object.entries(await standsOut(chosen)).filter(([, far]) => far < 1.1);
    expect(weak, path).toEqual([]);
  }
});

test("the bark of the birch is on the sidebar, and on nothing that has words up to its edge", async ({ page, core, viewport }) => {
  core.state.settings = { palette: "birch", theme: "light" };
  await page.goto(`${core.url}/chat/safari`);
  // It stands beside the chat, and over it on a phone.
  await openOverview(page);
  const drawn = await page
    .locator(".bg-sidebar")
    .evaluateAll((all) => all.filter((one) => getComputedStyle(one).backgroundImage.includes("url(")).map((one) => one.getAttribute("aria-label")));
  expect(drawn).toEqual(isWide(viewport?.width) ? ["Боковая панель"] : []);
});

test("for whoever wants no motion every change is there at once, and not a frame later", async ({ page, core }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Claude").first()).toBeVisible();
  const seen = await page.evaluate(() => {
    document.body.style.paddingTop = "40px";
    return getComputedStyle(document.body).paddingTop;
  });
  expect(seen).toBe("40px");
});
