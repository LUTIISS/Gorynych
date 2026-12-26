import type { Page } from "@playwright/test";
import { someChronicle } from "../mock/chronicle.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";

// What the app wears: themes, companions and icons, and a mirror with all of it together.

const html = (page: Page) => page.locator("html");
const shelf = (page: Page, ru: string, en: string) => page.getByRole("radiogroup", { name: word(ru, en), exact: true });
const mirror = (page: Page) => page.getByRole("region", { name: word("Как это выглядит вместе", "How it looks together"), exact: true });
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test("a theme is put on with a press, and goes back with a word about it when the Mac does not take it", async ({ page, core }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${core.url}/settings/wardrobe`);
  const themes = shelf(page, "Палитра", "Palette");
  const of = (ru: string, en: string) => themes.getByRole("radio", { name: word(ru, en), exact: true });
  await expect(themes.getByRole("radio")).toHaveCount(12);
  await expect(of("Графит", "Graphite")).toBeChecked();
  await of("Песок", "Sand").check();
  await expect(html(page)).toHaveAttribute("data-palette", "sand");
  await expect.poll(() => core.state.settings).toEqual({ palette: "sand" });

  // Every picture has the colours of its own theme, whatever the page has.
  const pictures = await themes.locator("[data-palette]").evaluateAll((all) => all.map((one) => getComputedStyle(one).backgroundColor));
  expect(new Set(pictures).size).toBe(pictures.length);
  expect(pictures[2]).toBe(await ground(page));

  core.failures.push({ request: "PATCH /api/settings", how: "refuse", problem: word("Хранилище занято.", "The store is busy.") });
  await of("Шахта", "Mine").click();
  await expect(page.getByText(word("Хранилище занято.", "The store is busy."))).toBeVisible();
  await expect(html(page)).toHaveAttribute("data-palette", "sand");
  await expect(of("Песок", "Sand")).toBeChecked();

  // Those with a light of their own belong to the same choice, and the usual one is no setting at all.
  await of("Шахта", "Mine").check();
  await expect(html(page)).toHaveAttribute("data-palette", "mine");
  await expect(themes.getByRole("radio", { checked: true })).toHaveCount(1);
  await of("Графит", "Graphite").check();
  await expect.poll(() => core.state.settings).toEqual({});
  await expect(html(page)).not.toHaveAttribute("data-palette");
});

test("the mirror shows whoever is chosen, and everything he can do", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/wardrobe`);
  const pose = mirror(page).locator("[data-pose]");
  await expect(pose).toHaveCount(0);
  await expect(mirror(page)).toContainText(word("Выбери спутника", "Choose a companion"));
  await shelf(page, "Спутник", "Companion").getByRole("radio", { name: word("Серый волк", "The grey wolf") }).check();
  await expect(pose).toHaveAttribute("data-pose", "rests");
  const shows = mirror(page).getByRole("group");
  await expect(shows.getByRole("button")).toHaveCount(7);
  // Side by side as far as there is room, also on a phone: never one below the other.
  const rows = await shows.getByRole("button").evaluateAll((all) => new Set(all.map((one) => one.getBoundingClientRect().top)).size);
  expect(rows).toBeLessThanOrEqual(4);
  for (const [ru, en, name] of [["Идёт работа", "At work", "works"], ["Кончился лимит", "Out of its limit", "spent"], ["Ночь", "Night", "sleeps"]] as const) {
    await shows.getByRole("button", { name: word(ru, en), exact: true }).click();
    await expect(pose).toHaveAttribute("data-pose", name);
    await expect(shows.getByRole("button", { pressed: true })).toHaveText(word(ru, en));
  }
  // The drawing of a theme stands in the mirror as it does in a chat.
  await shelf(page, "Палитра", "Palette").getByRole("radio", { name: word("Озеро", "Lake"), exact: true }).check();
  await expect.poll(() => mirror(page).locator(".theme-mirror").evaluate((one) => getComputedStyle(one).backgroundImage)).toContain(".svg");
});

test("the app takes another icon, and what each is about is told while the mouse is on it", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/settings/wardrobe`);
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

test("what comes with a deed is open once it is done, and until then lies there wrapped up", async ({ page, core }) => {
  core.chronicle = someChronicle();
  core.state.settings = { chronicleTold: ["bun", "fish", "check", "things"] };
  await page.goto(`${core.url}/settings/wardrobe`);
  const themes = shelf(page, "Палитра", "Palette");
  const icons = page.getByRole("radiogroup", { name: word("Значок", "Icon"), exact: true });
  await expect(themes.locator("[data-parcel]")).toHaveCount(3);
  await expect(icons.locator("[data-parcel]")).toHaveCount(6);
  // It says as much as the chronicle does: how far it is, a riddle for the next one, and of the others nothing.
  await expect(themes.locator("[data-parcel=thirty]")).toContainText(word("21 коммит из 33", "21 commits of 33"));
  await expect(themes.locator("[data-parcel=wolf]")).toContainText(word("Развернётся сам. За что, не скажем.", "It unwraps itself. What for, nobody says."));
  const choir = icons.getByRole("button", { name: word(/^Свёрток\. Один ответ хорошо/, /^A parcel\. /) });
  await choir.click();
  await expect(icons.locator("xpath=following-sibling::p[1]")).toContainText(word("Один ответ хорошо", "One answer"));
  expect(core.state.settings.icon).toBeUndefined();

  await themes.getByRole("radio", { name: word("Разбитое корыто", "Square one") }).check();
  await expect(html(page)).toHaveAttribute("data-palette", "trough");
  await icons.getByRole("radio", { name: word("Колобок", "On the run") }).check();
  await expect.poll(() => core.state.settings.icon).toBe("bun");

  // Another one is done while the page lies open elsewhere, and what was wrapped up is there.
  core.chronicle = { ...core.chronicle, done: [{ id: "iron", at: new Date().toISOString(), chatId: "safari" }, ...core.chronicle.done] };
  await page.reload();
  await expect(themes.getByRole("radio", { name: word("Кузница", "Forge") })).toBeVisible();
});

for (const chronicle of ["all", "off"]) {
  test(`whoever does not want to play has everything at once: ${chronicle}`, async ({ page, core }) => {
    core.state.settings = { chronicle };
    await page.goto(`${core.url}/settings/wardrobe`);
    await expect(shelf(page, "Палитра", "Palette").getByRole("radio")).toHaveCount(16);
    await expect(page.getByRole("radiogroup", { name: word("Значок", "Icon"), exact: true }).getByRole("radio")).toHaveCount(19);
    await expect(page.locator("[data-parcel]")).toHaveCount(0);
  });
}

test("a thing that came along from another Mac stays on, and a chronicle that does not open shuts nothing", async ({ page, core }) => {
  core.state.settings = { palette: "smithy" };
  await page.goto(`${core.url}/settings/wardrobe`);
  const themes = shelf(page, "Палитра", "Palette");
  await expect(themes.getByRole("radio", { name: word("Кузница", "Forge") })).toBeChecked();
  await expect(themes.locator("[data-parcel]")).toHaveCount(3);
  core.failures.push({ request: "GET /api/chronicle", how: "refuse", problem: word("Летопись занята.", "The chronicle is busy.") });
  await page.reload();
  await expect(themes.getByRole("radio")).toHaveCount(16);
});
