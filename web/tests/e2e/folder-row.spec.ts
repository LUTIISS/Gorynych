import type { Page } from "@playwright/test";
import type { PaperInside } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { fingers } from "./file-steps.ts";
import { allDrawn, deck, DESKTOP, nameIn, PROJECT, says, seenIn, slides } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

const TRIP = `${PROJECT}/поездка`;
const wide = (page: Page) => isWide(page.viewportSize()?.width);

/** Photos of a trip, with a note between them and a folder that is no photo. */
function trip(core: MockCore) {
  deck(core);
  const photo = { kind: "picture", picture: { width: 1200, height: 800, plain: true } } as const;
  const [first, second, third] = ["1.jpg", "2.jpg", "10.jpg"];
  for (const name of [first, second, third]) core.papers.put(`${TRIP}/${name}`, photo);
  core.papers.put(`${TRIP}/записка.md`, { kind: "markdown", text: "# Дорога" });
  const of = (name: string, kind: PaperInside["entries"][number]["kind"]) => ({ name, kind, path: `${TRIP}/${name}` });
  core.papers.put(TRIP, {
    kind: "folder",
    inside: [of("черновики", "folder"), of("1.jpg", "picture"), of("2.jpg", "picture"), of("10.jpg", "picture"), of("записка.md", "markdown")],
  });
}

const row = (page: Page) => seenIn(page).getByRole("group", { name: "Файлы этой папки" });
const step = (page: Page, name: "Следующий файл" | "Предыдущий файл") => row(page).getByRole("button", { name });
const title = (page: Page) => seenIn(page).getByRole("heading").first();

async function openTrip(page: Page, core: MockCore) {
  trip(core);
  says(core, "Фото лежат в поездка/");
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "поездка").click();
  await seenIn(page).getByRole("button", { name: "1.jpg" }).click();
  await allDrawn(seenIn(page));
}

test("the files of a folder are leafed through, and a step back leads to the folder", async ({ page, core }) => {
  await openTrip(page, core);
  await expect(row(page)).toContainText("1 из 4");
  await expect(step(page, "Предыдущий файл")).toHaveAttribute("aria-disabled", "true");
  const at = await boxOf(step(page, "Следующий файл"));
  for (const [name, place] of [
    ["2.jpg", "2 из 4"],
    ["10.jpg", "3 из 4"],
  ] as const) {
    await step(page, "Следующий файл").click();
    await expect(seenIn(page).getByRole("img", { name })).toBeVisible();
    await expect(row(page)).toContainText(place);
  }
  await allDrawn(seenIn(page));
  // The finger stays where it is.
  expect(await boxOf(step(page, "Следующий файл"))).toEqual(at);
  await step(page, "Следующий файл").click();
  await expect(seenIn(page).getByRole("heading", { name: "Дорога" })).toBeVisible();
  await expect(row(page)).toContainText("4 из 4");
  await expect(step(page, "Следующий файл")).toHaveAttribute("aria-disabled", "true");
  await step(page, "Предыдущий файл").click();
  await expect(seenIn(page).getByRole("img", { name: "10.jpg" })).toBeVisible();

  if (wide(page)) {
    // One tab for the folder and one for whatever is seen of it.
    await expect(seenIn(page).getByRole("list", { name: "Открытые файлы" }).getByRole("listitem")).toHaveText([/поездка/, /10\.jpg/]);
  } else {
    await page.goBack();
    await expect(seenIn(page).getByRole("button", { name: "1.jpg" })).toBeVisible();
    await expect(row(page)).toHaveCount(0);
  }
});

test("the arrows of the keyboard lead from photo to photo, and a text keeps them for itself", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  await openTrip(page, core);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(title(page)).toContainText("10.jpg");
  await page.keyboard.press("ArrowLeft");
  await expect(title(page)).toContainText("2.jpg");
  // With the buttons the focus stays on the same one.
  await step(page, "Следующий файл").focus();
  await page.keyboard.press("Enter");
  await expect(title(page)).toContainText("10.jpg");
  await expect(step(page, "Следующий файл")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(title(page)).toContainText("записка.md");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(200);
  await expect(title(page)).toContainText("записка.md");
  // Whoever writes moves in the words.
  await page.getByRole("textbox", { name: "Сообщение" }).fill("да");
  await step(page, "Предыдущий файл").click();
  await page.getByRole("textbox", { name: "Сообщение" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(200);
  await expect(title(page)).toContainText("10.jpg");
});

test("a finger leads to the next photo, and the one after it is here already", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a mouse has the arrows");
  await openTrip(page, core);
  await expect.poll(() => core.sent("/papers/file").some(({ path }) => decodeURIComponent(path).includes("2.jpg"))).toBe(true);
  const photo = seenIn(page).getByRole("img");
  const hand = await fingers(photo);
  await hand.down(0, 60, 0);
  await hand.move(0, -60, 0);
  await hand.up(0, -60, 0);
  await expect(title(page)).toContainText("2.jpg");
  const again = await fingers(photo);
  await again.down(0, -60, 0);
  await again.move(0, 60, 0);
  await again.up(0, 60, 0);
  await expect(title(page)).toContainText("1.jpg");
});

test("a photo that a chat has named leads through its folder as well, and a file of code does not", async ({ page, core }) => {
  trip(core);
  core.papers.put(`${TRIP}/1.jpg`, { kind: "picture", picture: { width: 1200, height: 800, plain: true } });
  core.papers.put(`${PROJECT}/run.sh`, { kind: "code", text: "echo 1" });
  core.papers.put(PROJECT, { kind: "folder", inside: ["a.sh", "run.sh"].map((name) => ({ name, kind: "code", path: `${PROJECT}/${name}` })) });
  core.papers.put(`${DESKTOP}/фото.jpg`, { kind: "picture", picture: { width: 1200, height: 800, plain: true } });
  core.papers.put(DESKTOP, { kind: "folder" });
  says(core, `Снимок поездка/2.jpg, запуск в run.sh, и ${DESKTOP}/фото.jpg`);
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "2.jpg").click();
  await expect(row(page)).toContainText("2 из 4");
  if (!wide(page)) await page.goBack();
  await nameIn(page, "run.sh").click();
  await expect(seenIn(page).locator('[data-line="1"]')).toContainText("echo 1");
  await expect(row(page)).toHaveCount(0);
  if (!wide(page)) await page.goBack();
  // The desktop is not shown as a whole, so there is no way through it.
  await nameIn(page, "фото.jpg").click();
  await allDrawn(seenIn(page));
  await expect(row(page)).toHaveCount(0);
});

test("a file that cannot be shown is no dead end, and a document has a row of its own for its pages", async ({ page, core }) => {
  trip(core);
  const of = (name: string, kind: "pdf" | "other") => ({ name, kind, path: `${TRIP}/${name}` });
  core.papers.put(`${TRIP}/a.bin`, { kind: "other", but: "not_drawn" });
  core.papers.put(`${TRIP}/b.pdf`, { kind: "pdf", pages: slides(3) });
  core.papers.put(TRIP, { kind: "folder", inside: [of("a.bin", "other"), of("b.pdf", "pdf")] });
  says(core, "Всё в поездка/");
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "поездка").click();
  await seenIn(page).getByRole("button", { name: "a.bin" }).click();
  await expect(row(page)).toContainText("1 из 2");
  await step(page, "Следующий файл").click();
  await allDrawn(seenIn(page));
  await expect(row(page)).toContainText("Файл 2 из 2");
  await expect(seenIn(page).getByRole("status").filter({ hasText: "1 из 3" })).toBeVisible();
  // Nothing sticks out on the narrowest screen.
  if (!wide(page)) {
    await page.setViewportSize({ width: 360, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});
