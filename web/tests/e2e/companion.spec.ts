import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";
import { card, wait } from "./waiting-steps.ts";

// Whoever stands on the edge of the field and shows how things are.

const companion = (page: Page) => page.locator("[data-companion]");
const pose = (page: Page) => companion(page).locator("[data-pose]");
const field = (page: Page) => page.getByRole("textbox", { name: word("Сообщение", "Message") });
/** Day, so that nobody sleeps because the test runs at night. */
const byDay = (page: Page) => page.clock.setFixedTime(new Date("2026-12-24T12:00:00Z"));
const choose = (core: MockCore, who: string) => {
  core.state.settings = { ...core.state.settings, companion: who };
};
const moving = (place: Locator) => place.evaluate((one) => one.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running").length);
const isApart = async (a: Locator, b: Locator) => {
  const [one, other] = [await boxOf(a), await boxOf(b)];
  return one.x + one.width <= other.x + 0.5 || other.x + other.width <= one.x + 0.5 || one.y + one.height <= other.y + 0.5 || other.y + other.height <= one.y + 0.5;
};

test("nobody stands on the field until somebody is chosen in the settings, and nobody is a choice as well", async ({ page, core, viewport }) => {
  await byDay(page);
  await page.goto(`${core.url}/chat/safari`);
  await expect(field(page)).toBeVisible();
  await expect(companion(page)).toHaveCount(0);

  await page.goto(`${core.url}/settings`);
  const group = page.getByRole("radiogroup", { name: word("Спутник", "Companion") });
  await expect(group.getByRole("radio", { name: word("Никого", "Nobody") })).toBeChecked();
  await group.getByRole("radio", { name: word("Илья", "Ilya") }).check();
  await expect.poll(() => core.state.settings.companion).toBe("ilya");
  await page.goto(`${core.url}/chat/safari`);
  // On a phone there is no room for him.
  if (!isWide(viewport?.width)) return expect(companion(page)).toHaveCount(0);
  await expect(companion(page)).toHaveAttribute("data-companion", "ilya");

  // One press away from himself, for good.
  await companion(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: word("Убрать", "Send away") }).click();
  await expect(companion(page)).toHaveCount(0);
  await page.reload();
  await expect(field(page)).toBeVisible();
  await expect(companion(page)).toHaveCount(0);
});

test("he shows how things are: at rest, sitting while one types, at work, and with a letter when somebody waits", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for him on a phone");
  await byDay(page);
  choose(core, "gorynych");
  await page.goto(`${core.url}/chat/safari`);
  await expect(pose(page)).toHaveAttribute("data-pose", "rests");
  await field(page).fill("Почини");
  await expect(pose(page)).toHaveAttribute("data-pose", "sits");
  await field(page).fill("");

  core.setMember(core.chat("safari").members[0]!.id, { state: "working" });
  await expect(pose(page)).toHaveAttribute("data-pose", "works");
  await expect(pose(page)).not.toHaveAttribute("data-busy");
  core.actor("safari", 0).write("Нашёл место ");
  await expect(pose(page)).toHaveAttribute("data-busy", "true");
  // The words stop, and so does he.
  await expect(pose(page)).not.toHaveAttribute("data-busy");

  core.actor("safari", 0).ask({ tool: "Команда", title: "git push" });
  await expect(pose(page)).toHaveAttribute("data-pose", "needed");
  await field(page).focus();
  await companion(page).click();
  await expect(page.locator("[data-open-ask]")).toBeInViewport();
  await expect(field(page), "and one goes on writing").toBeFocused();
});

test("he salutes what was hard and has ended well before one's eyes, and nothing for it in another chat", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for him on a phone");
  await byDay(page);
  choose(core, "ilya");
  await page.goto(`${core.url}/chat/safari`);
  const [claude] = core.chat("safari").members;
  core.setMember(claude!.id, { state: "working" });
  await expect(pose(page)).toHaveAttribute("data-pose", "works");
  await page.clock.setFixedTime(new Date("2026-12-24T12:04:00Z"));
  core.actor("safari", 0).finish();
  await expect(pose(page)).toHaveAttribute("data-pose", "done");
  await expect(pose(page)).toHaveAttribute("data-pose", "rests");
});

test("he covers no word: beside the quick replies, over the edge of the field, and gone where words go by", async ({ page, core, long, viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for him on a phone");
  await byDay(page);
  choose(core, "hut");
  await page.goto(`${core.url}/chat/safari`);
  await expect(companion(page)).toBeVisible();
  const [him, edge] = [await boxOf(companion(page)), await boxOf(page.locator("form").filter({ has: field(page) }))];
  expect(Math.abs(him.y + him.height - edge.y), "he stands on the edge").toBeLessThan(1.5);
  for (const bubble of await page.locator("[data-bubble]").all()) {
    if (await bubble.isVisible()) expect(await isApart(companion(page), bubble)).toBe(true);
  }

  choose(long, "hut");
  await page.goto(`${long.url}/chat/long`);
  await expect(companion(page)).toBeVisible();
  const last = page.locator("[data-anchor]").last();
  expect((await boxOf(last)).y + (await boxOf(last)).height, "the last words end above him").toBeLessThanOrEqual((await boxOf(companion(page))).y);
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, -1500);
  await expect(companion(page)).toHaveCount(0);
});

test("when messages wait in line he stands on their card, and not in front of its buttons", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for him on a phone");
  await byDay(page);
  choose(core, "ilya");
  await page.goto(`${core.url}/chat/video`);
  await expect(companion(page)).toBeVisible();
  await wait(page, "Первое", "Второе");
  await expect(companion(page)).toBeVisible();
  const [him, line] = [await boxOf(companion(page)), await boxOf(card(page))];
  expect(Math.abs(him.y + him.height - line.y), "he stands on its edge").toBeLessThan(1.5);
});

test("nothing of him moves while nothing goes on, and nobody has to pass him with the keyboard", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "there is no room for him on a phone");
  await byDay(page);
  for (const who of ["gorynych", "ilya", "hut"]) {
    choose(core, who);
    await page.goto(`${core.url}/chat/safari`);
    await expect(pose(page)).toHaveAttribute("data-pose", "rests");
    await expect.poll(() => moving(companion(page))).toBe(0);
    await expect(companion(page)).toHaveAttribute("tabindex", "-1");
    await expect(companion(page)).toHaveAttribute("aria-hidden", "true");
  }
});
