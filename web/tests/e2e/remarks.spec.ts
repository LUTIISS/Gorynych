import type { Page } from "@playwright/test";
import { allDrawn, DECK, deck, nameIn, PROJECT, says, seenIn } from "./paper-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { messageBox, sendButton } from "./steps.ts";

const remark = (page: Page, words: string) => seenIn(page).getByRole("button", { name: words, exact: true });
/** Whoever gets the message. */
const chip = (page: Page, name: string) => page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: new RegExp(`^${name}`) });
const wide = (page: Page) => isWide(page.viewportSize()?.width);

test("what one has to say about a page goes into the field, and to whoever has made the file", async ({ page, core }) => {
  const codex = core.actor("safari", 1).id;
  deck(core);
  core.papers.put(DECK, { kind: "pdf", pages: Array.from({ length: 14 }, () => [960, 540]), by: codex });
  // Claude only speaks of it.
  says(core, `Codex положил презентацию сюда: ${DECK}`);
  await page.goto(`${core.url}/chat/safari`);
  await expect(chip(page, "Claude")).toHaveAttribute("aria-pressed", "true");
  await nameIn(page, "RU_AIK").click();
  await allDrawn(seenIn(page));
  await seenIn(page).getByRole("img", { name: "Страница 2 из 14" }).click();
  await remark(page, "Написать о странице 2").click();
  // On a phone the file makes way for the field, beside the chat it stays.
  await expect(seenIn(page)).toHaveCount(wide(page) ? 1 : 0);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.type("крупнее заголовок");
  const words = "«RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf», стр. 2: крупнее заголовок";
  await expect(messageBox(page)).toHaveValue(words);
  await expect(chip(page, "Claude")).toHaveAttribute("aria-pressed", "false");
  await expect(chip(page, "Codex")).toHaveAttribute("aria-pressed", "true");
  await sendButton(page).click();
  await expect.poll(() => core.sent("POST /api/chats/safari/messages").at(-1)?.body).toMatchObject({ text: words, to: [codex] });
  // Only this message was meant for one of them.
  await expect(chip(page, "Claude")).toHaveAttribute("aria-pressed", "true");
});

test("a remark goes under what stands in the field already, and says which lines or words are meant", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "words are selected with a mouse here");
  core.papers.put(`${PROJECT}/src/app.ts`, { kind: "code", text: Array.from({ length: 40 }, (_, at) => `const a${at + 1} = ${at + 1};`).join("\n") });
  core.papers.put(`${PROJECT}/план.md`, { kind: "markdown", text: "# План\n\nСначала **шапка**, потом отступы.\n\nПисьма после праздников." });
  says(core, "Код в src/app.ts:7, план в план.md");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Посмотрел");
  await nameIn(page, "app.ts:7").click();
  await remark(page, "Написать о строке 7").click();
  await expect(messageBox(page)).toHaveValue("Посмотрел\n«app.ts», строка 7: ");
  const line = (number: number) => seenIn(page).locator(`[data-line="${number}"]`);
  const [from, to] = [await line(12).boundingBox(), await line(16).boundingBox()];
  await page.mouse.move(from!.x + 60, from!.y + 8);
  await page.mouse.down();
  await page.mouse.move(to!.x + 120, to!.y + 8, { steps: 5 });
  await page.mouse.up();
  await remark(page, "Написать о строках 12–16").click();
  await expect(messageBox(page)).toHaveValue("Посмотрел\n«app.ts», строка 7:\n«app.ts», строки 12–16: ");

  await messageBox(page).fill("");
  await nameIn(page, "план.md").click();
  await expect(remark(page, "Написать о файле")).toBeVisible();
  await seenIn(page).getByText("Сначала").click({ clickCount: 3 });
  await remark(page, "Написать о выделенном").click();
  await expect(messageBox(page)).toHaveValue("«план.md», «Сначала шапка, потом отступы.»: ");
});

test("where nobody answers any more there is nobody to write to", async ({ page, core }) => {
  core.papers.put(`${PROJECT}/a.md`, { kind: "markdown", text: "Слова" });
  core.keep("thrown", { kind: "answer", text: "Письмо в ~/Projects/gorynych/a.md" }, core.actor("thrown").id);
  await page.goto(`${core.url}/chat/thrown`);
  await page.getByRole("link", { name: "a.md" }).click();
  await expect(seenIn(page).getByText("Слова")).toBeVisible();
  await expect(seenIn(page).getByRole("button", { name: /^Написать/ })).toHaveCount(0);
});
