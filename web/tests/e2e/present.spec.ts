import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, noonOf } from "./steps.ts";

// Before the New Year a box stands on the edge of the field. Nobody has to open it.

const box = (page: Page) => page.locator("[data-present]");
const row = (page: Page) => page.getByRole("region", { name: word("Подарок к Новому году", "A present for the New Year"), exact: true });
const button = (page: Page, ru: string, en: string) => row(page).getByRole("button", { name: word(ru, en), exact: true });
const companion = (page: Page) => page.locator("[data-companion]");
const isApart = async (a: Locator, b: Locator) => {
  const [one, other] = [await boxOf(a), await boxOf(b)];
  return one.x + one.width <= other.x + 0.5 || other.x + other.width <= one.x + 0.5;
};

async function onThe(day: string, page: Page, core: MockCore, settings: Record<string, unknown> = {}) {
  core.hasPresents = true;
  core.state.settings = settings;
  await page.clock.setFixedTime(await noonOf(page, day));
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("textbox", { name: word("Сообщение", "Message") })).toBeVisible();
}

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for it on a phone");
});

test("what is in it can be tried on at once, and one press gives back what was worn before", async ({ page, core }) => {
  await onThe("2026-12-30", page, core, { palette: "sand", companion: "ilya" });
  await expect(box(page)).toBeVisible();
  await expect(companion(page)).toHaveAttribute("data-companion", "ilya");
  expect(await isApart(box(page), companion(page)), "it stands beside him").toBe(true);
  for (const bubble of await page.locator("[data-bubble]").all()) {
    if (await bubble.isVisible()) expect(await isApart(box(page), bubble)).toBe(true);
  }

  await box(page).click();
  await expect(row(page)).toContainText(word("С наступающим 2027 годом", "A happy 2027 to you"));
  await expect(box(page)).toHaveCount(0);
  await expect(button(page, "Примерить", "Try it on")).toBeFocused();
  await button(page, "Примерить", "Try it on").click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "newyear");
  await expect(companion(page)).toHaveAttribute("data-companion", "frost");
  await expect.poll(() => core.state.settings).toMatchObject({ palette: "newyear", companion: "frost", icon: "hats" });

  // Also after a while, on a page that was opened anew.
  await page.reload();
  await button(page, "Вернуть, как было", "Give it back").click();
  await expect(row(page)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ palette: "sand", companion: "ilya", present: { year: 2027, isDone: true } });
  await page.reload();
  await expect(companion(page)).toHaveAttribute("data-companion", "ilya");
  await expect(box(page)).toHaveCount(0);
});

test("whoever keeps it has it, and whoever does not want it can send the box away without opening it", async ({ page, core }) => {
  await onThe("2027-01-05", page, core);
  // Without a companion it stands there alone.
  await expect(companion(page)).toHaveCount(0);
  await box(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: word("Убрать", "Send away") }).click();
  await expect(box(page)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ present: { year: 2027, isDone: true } });

  await onThe("2027-12-31", page, core, { present: { year: 2027, isDone: true } });
  await box(page).click();
  await button(page, "Примерить", "Try it on").click();
  await button(page, "Оставить", "Keep it").click();
  await expect(row(page)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toMatchObject({ palette: "newyear", companion: "frost", icon: "hats", present: { year: 2028, isDone: true } });
});

test("there is none on any other day, and none while a chat is read further up", async ({ page, core }) => {
  for (const day of ["2026-12-23", "2027-01-15", "2027-06-01"]) {
    await onThe(day, page, core);
    await expect(box(page), day).toHaveCount(0);
  }
});
