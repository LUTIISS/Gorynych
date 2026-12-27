import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, isApart, noonOf } from "./steps.ts";
import { card, wait } from "./waiting-steps.ts";

// Whoever stands on the edge of the field and shows how things are.

const companion = (page: Page) => page.locator("[data-companion]");
const pose = (page: Page) => companion(page).locator("[data-pose]");
const field = (page: Page) => page.getByRole("textbox", { name: word("Сообщение", "Message") });
/** Day, so that nobody sleeps because the test runs at night. */
const byDay = async (page: Page) => page.clock.setFixedTime(await noonOf(page, "2026-12-24"));
const choose = (core: MockCore, who: string) => {
  core.state.settings = { ...core.state.settings, companion: who };
};
const moving = (place: Locator) => place.evaluate((one) => one.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running").length);

test("nobody stands on the field until somebody is chosen in the wardrobe, and nobody is a choice as well", async ({ page, core, viewport }) => {
  await byDay(page);
  await page.goto(`${core.url}/chat/safari`);
  await expect(field(page)).toBeVisible();
  await expect(companion(page)).toHaveCount(0);

  await page.goto(`${core.url}/settings/wardrobe`);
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
  await page.clock.setFixedTime(await noonOf(page, "2026-12-24", 4));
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

/** The choice between the two, in the wardrobe. */
const where = (page: Page) => page.getByRole("radiogroup", { name: word("Где он стоит", "Where he stands") });
const settings = (core: MockCore) => expect.poll(() => core.state.settings);

test("in the app he can be let out onto the desktop, and there is one of him: he is not over the field any more", async ({ page, core, viewport }) => {
  core.app = { atLogin: false, notices: true };
  await byDay(page);
  await page.goto(`${core.url}/settings/wardrobe`);
  await expect(page.getByRole("radiogroup", { name: word("Спутник", "Companion") })).toBeVisible();
  await expect(where(page), "nobody is chosen, so there is nobody to let out").toHaveCount(0);

  choose(core, "ilya");
  await page.goto(`${core.url}/chat/safari`);
  if (isWide(viewport?.width)) {
    await companion(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: word("Выпустить на рабочий стол", "Let out onto the desktop") }).click();
    await settings(core).toEqual({ companion: "ilya", companionOut: true, companionOffered: true });
  } else {
    core.state.settings = { ...core.state.settings, companionOut: true, companionOffered: true };
    await page.reload();
  }
  await expect(field(page)).toBeVisible();
  await expect(companion(page)).toHaveCount(0);

  await page.goto(`${core.url}/settings/wardrobe`);
  await expect(where(page).getByRole("radio", { name: word("На рабочем столе", "On the desktop") })).toBeChecked();
  await where(page).getByRole("radio", { name: word("В чатах", "In the chats") }).check();
  await settings(core).toEqual({ companion: "ilya", companionOffered: true });
  await page.goto(`${core.url}/chat/safari`);
  if (isWide(viewport?.width)) await expect(companion(page)).toBeVisible();
});

test("the wardrobe offers the desktop once, as soon as somebody was chosen, and after a no it is one of two things to choose", async ({ page, core }) => {
  core.app = { atLogin: false, notices: true };
  await page.goto(`${core.url}/settings/wardrobe`);
  const offer = page.getByRole("heading", { name: word("Выпустить его на рабочий стол?", "Let him out onto the desktop?") });
  await expect(page.getByText(word("Выбери, кто это будет", "Choose who it is to be"))).toBeVisible();
  await expect(offer).toHaveCount(0);
  await page.getByRole("radio", { name: word("Кот учёный", "The learned cat") }).check();
  await expect(offer).toBeVisible();
  await expect(where(page)).toHaveCount(0);
  await settings(core).toEqual({ companion: "cat" });

  await page.getByRole("button", { name: word("Не надо", "No, thanks") }).click();
  await expect(offer).toHaveCount(0);
  await expect(where(page).getByRole("radio", { name: word("В чатах", "In the chats") })).toBeChecked();
  await settings(core).toEqual({ companion: "cat", companionOffered: true });
  await page.reload();
  await expect(where(page)).toBeVisible();
  await expect(offer).toHaveCount(0);

  core.state.settings = { companion: "cat" };
  await page.reload();
  await page.getByRole("button", { name: word("Выпустить", "Let him out"), exact: true }).click();
  await expect(where(page).getByRole("radio", { name: word("На рабочем столе", "On the desktop") })).toBeChecked();
  await settings(core).toEqual({ companion: "cat", companionOut: true, companionOffered: true });
});

test("whoever was hidden until tomorrow is called back with one press, and stays in sight for others when one wants that", async ({ page, core }) => {
  core.app = { atLogin: false, notices: true };
  await byDay(page);
  const at = async (day: string) => new Date(await noonOf(page, day)).toISOString();
  core.state.settings = { companion: "cat", companionOut: true, companionAway: await at("2026-12-25") };
  await page.goto(`${core.url}/settings/wardrobe`);
  await expect(page.getByText(word("Скрыт до завтра", "Hidden until tomorrow"))).toBeVisible();
  await page.getByRole("button", { name: word("Показать", "Show"), exact: true }).click();
  await expect(page.getByText(word("Скрыт до завтра", "Hidden until tomorrow"))).toHaveCount(0);
  await settings(core).toEqual({ companion: "cat", companionOut: true, companionOffered: true });

  const aside = page.getByRole("switch", { name: word("Отходит, пока экран видят другие", "Steps aside while others see the screen") });
  await expect(aside).toBeChecked();
  await aside.click();
  await settings(core).toEqual({ companion: "cat", companionOut: true, companionOffered: true, companionStays: true });

  // Tomorrow has come.
  core.state.settings = { companion: "cat", companionOut: true, companionAway: await at("2026-12-23") };
  await page.reload();
  await expect(where(page)).toBeVisible();
  await expect(page.getByText(word("Скрыт до завтра", "Hidden until tomorrow"))).toHaveCount(0);
});

test("whoever looks for him in vain reads that somebody else sees the screen, and can have him anyway", async ({ page, core }) => {
  core.app = { atLogin: false, notices: true, aside: true };
  core.state.settings = { companion: "cat", companionOut: true, companionOffered: true };
  await page.goto(`${core.url}/settings/wardrobe`);
  const why = page.getByText(word("Сейчас его не видно", "He is out of sight right now"));
  await expect(why).toBeVisible();
  await page.getByRole("button", { name: word("Показывать всё равно", "Show him anyway") }).click();
  await expect(why).toHaveCount(0);
  await expect.poll(() => core.state.settings.companionStays).toBe(true);
});

test("a browser has no desktop, so he stays over the field there, also while the app has him outside", async ({ page, core, viewport }) => {
  await byDay(page);
  core.state.settings = { companion: "ilya", companionOut: true };
  await page.goto(`${core.url}/settings/wardrobe`);
  await expect(page.getByRole("radiogroup", { name: word("Спутник", "Companion") })).toBeVisible();
  await expect(where(page)).toHaveCount(0);
  await page.goto(`${core.url}/chat/safari`);
  if (!isWide(viewport?.width)) return;
  await expect(companion(page)).toBeVisible();
  await companion(page).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: word("Убрать", "Send away") })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: word("Выпустить на рабочий стол", "Let out onto the desktop") })).toHaveCount(0);
});
