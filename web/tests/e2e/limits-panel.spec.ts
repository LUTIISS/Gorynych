import type { Page } from "@playwright/test";
import type { Settings } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { manyAccounts } from "../mock/world.ts";
import { cutWords, hindrances, tooSmall } from "./checks.ts";
import { expect, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

// The limits at the bottom of the sidebar. In the engine of an iPhone this is the screen of an iPad, with a finger.
test.use({ viewport: { width: 1180, height: 820 } });

const PANEL = "aside section[aria-label]";
const panel = (page: Page) => page.getByRole("region", { name: word("Лимиты подписок", "Subscription limits") });
const title = (page: Page) => panel(page).getByRole("button", { name: word("Лимиты подписок", "Subscription limits") });
const tabs = (page: Page) => panel(page).getByRole("tab");
const one = (page: Page, name: string) => panel(page).getByRole("tab", { name });
const details = (page: Page) => panel(page).getByRole("tabpanel");
/** What stands in the line and lies on something else there. */
const onTop = (page: Page) =>
  panel(page).evaluate((panel) => {
    const all = [...panel.querySelectorAll("[aria-expanded], [role=tab]")].map((one) => ({ one, box: one.getBoundingClientRect() }));
    return all.flatMap(({ one, box }, place) =>
      all
        .slice(place + 1)
        .filter(({ box: other }) => box.right > other.left + 0.5 && other.right > box.left + 0.5 && box.bottom > other.top + 0.5 && other.bottom > box.top + 0.5)
        .map((other) => `${one.textContent} and ${other.one.textContent} on each other`),
    );
  });
/** What is heard of each: all of it, whatever is seen. */
const names = (page: Page) => tabs(page).locator(".sr-only").allTextContents();
/** What is seen of each beside its mark and its bar. */
const seen = (page: Page) => tabs(page).locator("[aria-hidden]:has(svg)").evaluateAll((all) => all.map((one) => (one as HTMLElement).innerText.replace(/\s+/g, " ").trim()));

const folded = (core: MockCore) => {
  core.state.settings = { ...core.state.settings, limitsFolded: true };
};

/** The settings are changed on another device. A page that is just connecting anew finds them as well. */
function settle(core: MockCore, settings: Settings) {
  core.state.settings = settings;
  core.push({ type: "settings", settings, language: core.state.language });
}

test("every subscription stays in sight while the limits are folded, the fullest first", async ({ page, core }) => {
  core.state.accounts = manyAccounts().slice(0, 6);
  await page.goto(`${core.url}/chat/safari`);
  const all = ["Claude Работа, 93%", "Claude Студия, 80%", "Claude Основная, 71%", "Codex Работа, 51%", "Codex Основная, 34%", "Antigravity Основная, 12%"];
  await expect.poll(() => names(page)).toEqual(all);
  await expect(details(page)).toContainText("Claude Работа");
  await title(page).click();
  await expect(details(page)).toHaveCount(0);
  expect(core.state.settings).toEqual({ limitsFolded: true });
  expect(await names(page)).toEqual(all);
  await expect(panel(page).getByRole("tab", { selected: true })).toHaveCount(0);

  // The bar under each mark is as long as the window that counts is full.
  const lengths = await tabs(page).evaluateAll((all) =>
    all.map((one) => {
      const bar = one.lastElementChild!;
      return Math.round((bar.firstElementChild!.getBoundingClientRect().width / bar.getBoundingClientRect().width) * 100);
    }),
  );
  for (const [place, least] of [93, 80, 71, 51, 34, 12].entries()) expect(Math.abs(lengths[place]! - least), all[place]).toBeLessThanOrEqual(2);
  // Those that will run out soon have a colour each, the others share a quiet one.
  const colors = await tabs(page).evaluateAll((all) => all.map((one) => getComputedStyle(one.lastElementChild!.firstElementChild!).backgroundColor));
  expect(new Set(colors).size).toBe(3);
  expect(new Set(colors.slice(2)).size).toBe(1);
  await page.reload();
  await expect.poll(() => names(page)).toEqual(all);
});

test("two of one program are told apart by a letter, and a number stands only where there is room for it", async ({ page, core, isMobile }) => {
  folded(core);
  const shows = async (count: number) => {
    core.state.accounts = manyAccounts().slice(0, count);
    await page.goto(`${core.url}/chat/safari`);
    await expect(tabs(page)).toHaveCount(count);
    return seen(page);
  };
  expect(await shows(1)).toEqual(["71%"]);
  await expect(title(page)).toHaveText("Лимиты");
  expect(await shows(3)).toEqual(["Р 93%", "71%", "34%"]);
  expect(await shows(4)).toEqual(["Р 93%", "", "Р", ""]);
  // Five places for a finger take the whole line.
  expect(await shows(5)).toEqual([isMobile ? "Р" : "Р 93%", "", "Р", "", ""]);
});

test("a press opens the one that was pressed, the line of all stays where it is, and another press folds it", async ({ page, core }) => {
  core.state.accounts = manyAccounts().slice(0, 6);
  folded(core);
  await page.goto(`${core.url}/chat/safari`);
  await expect(tabs(page)).toHaveCount(6);
  const places = () => tabs(page).evaluateAll((all) => all.map((one) => JSON.stringify(one.getBoundingClientRect())));
  const before = await places();
  const [line, lowest] = [await boxOf(title(page)), await boxOf(panel(page))];

  await one(page, "Codex Основная").click();
  await expect(details(page)).toContainText("Codex Основная");
  await expect(details(page)).toContainText("Plus");
  await expect(one(page, "Codex Основная")).toHaveAttribute("aria-selected", "true");
  expect(core.state.settings).toEqual({});
  expect(await places()).toEqual(before);
  // Less is known about this one, and still nothing moves but the upper edge.
  const tall = await boxOf(panel(page));
  await one(page, "Antigravity Основная").click();
  await expect(details(page)).toContainText("Antigravity Основная");
  expect(await places()).toEqual(before);
  expect((await boxOf(panel(page))).height).toBeLessThan(tall.height - 30);
  expect(await boxOf(title(page))).toEqual(line);

  await one(page, "Antigravity Основная").click();
  await expect(details(page)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ limitsFolded: true });
  expect(await boxOf(panel(page))).toEqual(lowest);
  expect(await places()).toEqual(before);
  // The title remembers which one was looked at.
  await title(page).click();
  await expect(details(page)).toContainText("Antigravity Основная");
});

test("pointing at one tells whose it is, which window counts and when it starts again", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a finger does not point, it opens");
  folded(core);
  await page.goto(`${core.url}/chat/safari`);
  await one(page, "Claude Работа").hover();
  await expect(page.getByRole("tooltip")).toHaveText(/^Claude Работа5 часов: 93%, сброс через 4[78] мин$/);
  // On its way to the next one, as a hand moves it.
  const next = await boxOf(one(page, "Codex Основная"));
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2, { steps: 8 });
  await expect(page.getByRole("tooltip")).toHaveText(/^Codex ОсновнаяНеделя: 34%, сброс через 5 дн 23 ч$/);
  // Told about, it does not open.
  await expect(details(page)).toHaveCount(0);
});

test("the keyboard walks along the line, opens one and folds it again", async ({ page, core }) => {
  folded(core);
  await page.goto(`${core.url}/chat/safari`);
  await one(page, "Claude Работа").focus();
  await page.keyboard.press("ArrowRight");
  await expect(one(page, "Claude Основная")).toBeFocused();
  // Said after the name, for those who listen.
  await expect(one(page, "Claude Основная")).toHaveAccessibleDescription(/^5 часов, сброс через 2 ч 1[23] мин$/);
  await expect(details(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(details(page)).toContainText("Claude Основная");
  await expect(one(page, "Claude Основная")).toBeFocused();
  // Now that it is open, it shows each of them on the way.
  await page.keyboard.press("ArrowRight");
  await expect(details(page)).toContainText("Codex Основная");
  await page.keyboard.press("Space");
  await expect(details(page)).toHaveCount(0);
  await expect(one(page, "Codex Основная")).toBeFocused();
  await expect(title(page)).toHaveAttribute("aria-expanded", "false");
});

test("five subscriptions stand in one line on an iPad, each large enough for a finger", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a mouse needs less");
  core.state.accounts = manyAccounts().slice(0, 5);
  for (const settings of [{ limitsFolded: true }, {}, { limitsFolded: true, text: "large" }]) {
    core.state.settings = settings;
    await page.goto(`${core.url}/chat/safari`);
    await expect(tabs(page)).toHaveCount(5);
    const tops = await tabs(page).evaluateAll((all) => all.map((one) => one.getBoundingClientRect().top));
    expect(new Set(tops).size, JSON.stringify(settings)).toBe(1);
    expect(await tooSmall(page)).toEqual([]);
  }
});

test("in every look the limits are readable for everyone, folded and open", async ({ page, core }) => {
  core.state.accounts = manyAccounts();
  await page.goto(`${core.url}/chat/safari`);
  // Every ground with every letter in every theme is counted in src/themes/themes.test.ts.
  for (const [theme, palette] of [["light", "graphite"], ["dark", "graphite"], ["light", "sand"], ["dark", "night"]] as const) {
    for (const limitsFolded of [true, false]) {
      settle(core, { theme, palette, limitsFolded });
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      // The usual one leaves no mark.
      await expect.poll(async () => (await page.locator("html").getAttribute("data-palette")) ?? "graphite").toBe(palette);
      await expect(details(page)).toHaveCount(limitsFolded ? 0 : 1);
      expect.soft(await hindrances(page, PANEL), `${theme}, ${palette}, ${limitsFolded ? "folded" : "open"}`).toEqual([]);
    }
  }
});

for (const language of ["ru", "en"] as const) {
  test.describe(language === "ru" ? "in Russian" : "in English", () => {
    test.use({ language });

    test("no word about the limits is cut off or lies on another, however wide the sidebar is and however large the letters", async ({ page, core }) => {
      const failures: string[] = [];
      for (const count of [1, 3, 5, 6, 8]) {
        core.state.accounts = manyAccounts().slice(0, count);
        core.state.accounts[0]!.limits.push({ key: "seven_day_sonnet", label: word("Неделя, Sonnet", "Week, Sonnet"), used: 100 });
        await page.goto(`${core.url}/chat/safari`);
        await expect(tabs(page)).toHaveCount(count);
        await page.evaluate(() => document.fonts.ready);
        for (const text of ["small", "large"]) {
          for (const limitsFolded of [true, false]) {
            settle(core, { text, limitsFolded });
            await expect(page.locator("html")).toHaveAttribute("data-text", text);
            await expect(details(page)).toHaveCount(limitsFolded ? 0 : 1);
            for (const width of [200, 220, 236, 252, 268, 280, 300, 330, 360, 400]) {
              await page.evaluate((width) => document.documentElement.style.setProperty("--spacing-sidebar", `${width}px`), width);
              const cut = [...(await cutWords(page, PANEL)), ...(await onTop(page))];
              if (cut.length > 0) failures.push(`${count}, ${text}, ${limitsFolded ? "folded" : "open"}, ${width} px: ${cut.join(" | ")}`);
            }
          }
        }
      }
      expect(failures).toEqual([]);
    });
  });
}
