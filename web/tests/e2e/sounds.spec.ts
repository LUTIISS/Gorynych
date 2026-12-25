import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Sound } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import type { Hushed } from "../mock/unplugged.ts";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";
import { lanes, messageBox } from "./steps.ts";
import { finishButton, pretend, speak } from "./voice-steps.ts";

const names = new Map(
  ["strum", "bell", "pot"].map((name) => {
    const file = readFileSync(new URL(`../../src/news/sounds/${name}.wav`, import.meta.url));
    return [file.reduce((sum, byte) => sum + byte, 0), name];
  }),
);

const noted = (page: Page) =>
  page.evaluate(() => {
    const { heard, opened } = (window as unknown as { hushed: Hushed }).hushed;
    return { heard, opened };
  });
/** What the page would have sounded until now. Nothing of it reaches the speakers of this machine (tests/mock/unplugged.ts). */
const heard = async (page: Page) => (await noted(page)).heard.map((sum) => names.get(sum));

const ring = (core: MockCore, chatId: string, sound: Sound) => core.push({ type: "rings", chatId, sound });
/** Long enough for a sound that must not come. */
const settle = (page: Page) => page.waitForTimeout(400);

const notices = (page: Page) => page.getByRole("region", { name: "Уведомления", exact: true });

async function open(page: Page, address: string) {
  await page.goto(address);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
}

test("an open page is silent until it was touched, then it calls the person to other chats, and not to the one in sight", async ({
  page,
  core,
}) => {
  await open(page, `${core.url}/chat/safari`);
  ring(core, "toast", "ready");
  await settle(page);
  expect(await noted(page)).toEqual({ heard: [], opened: 0 });

  await messageBox(page).click();
  ring(core, "safari", "asks");
  await settle(page);
  expect(await heard(page)).toEqual([]);
  ring(core, "toast", "ready");
  await expect.poll(() => heard(page)).toEqual(["bell"]);
});

test("many that end at once are heard once, a question comes through, and after a while there is a sound again", async ({ page, core }) => {
  await page.clock.install();
  await open(page, `${core.url}/chat/safari`);
  await messageBox(page).click();
  for (const chat of ["toast", "order", "video"]) ring(core, chat, "ready");
  ring(core, "toast", "wrong");
  await expect.poll(() => heard(page)).toEqual(["bell"]);
  ring(core, "order", "asks");
  await expect.poll(() => heard(page)).toEqual(["bell", "strum"]);
  ring(core, "video", "asks");
  await settle(page);
  expect(await heard(page)).toEqual(["bell", "strum"]);
  await page.clock.fastForward(5000);
  ring(core, "toast", "wrong");
  await expect.poll(() => heard(page)).toEqual(["bell", "strum", "pot"]);
});

test("two pages of one browser make one sound, and none about a chat that one of them has in sight", async ({ page, context, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone shows one page at a time");
  const other = await context.newPage();
  await open(page, `${core.url}/chat/safari`);
  await other.goto(`${core.url}/chat/video`);
  for (const one of [page, other]) await messageBox(one).click();
  const both = async () => [...(await heard(page)), ...(await heard(other))];
  ring(core, "safari", "ready");
  ring(core, "video", "ready");
  await settle(page);
  expect(await both()).toEqual([]);
  ring(core, "toast", "ready");
  await expect.poll(both).toEqual(["bell"]);
  await settle(page);
  expect(await both()).toEqual(["bell"]);
});

test("in the app the page sounds only while its main window is in front, and the notices of macOS do it otherwise", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "the app is for the Mac");
  core.app = { atLogin: false, notices: true };
  await page.addInitScript(() => {
    Document.prototype.hasFocus = () => (window as { isBehind?: boolean }).isBehind !== true;
  });
  const setBehind = (is: boolean) => page.evaluate((is) => void Object.assign(window, { isBehind: is }), is);
  await open(page, `${core.url}/chat/safari`);
  await messageBox(page).click();
  await setBehind(true);
  ring(core, "toast", "asks");
  await settle(page);
  expect(await heard(page)).toEqual([]);
  await setBehind(false);
  ring(core, "toast", "asks");
  await expect.poll(() => heard(page)).toEqual(["strum"]);

  // A window with one chat speaks for no other.
  await open(page, `${core.url}/w/safari`);
  await messageBox(page).click();
  ring(core, "toast", "asks");
  await settle(page);
  expect(await heard(page)).toEqual([]);
});

test("while one dictates there is no sound that the microphone would hear", async ({ page, core }) => {
  await pretend(page);
  await page.addInitScript(() => {
    // The pretended microphone brings a context of its own, and this is how a sound begins in it.
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      (window as unknown as { hushed: Hushed }).hushed.heard.push(this.buffer!.length);
      return start.apply(this, when);
    };
  });
  await open(page, `${core.url}/chat/safari`);
  await speak(page);
  ring(core, "toast", "asks");
  await settle(page);
  expect((await noted(page)).heard).toEqual([]);
  await finishButton(page).click();
  await expect(messageBox(page)).not.toHaveValue("");
  ring(core, "toast", "asks");
  await expect.poll(async () => (await noted(page)).heard).toHaveLength(1);
});

test("each sound can be listened to and switched off, and what one is not told of has none", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/notices`);
  const line = (name: string) => notices(page).getByRole("switch", { name: new RegExp(`^${name}`) });
  const listen = (name: string) => notices(page).getByRole("button", { name: `Послушать: ${name}`, exact: true });
  for (const name of ["Агент ждёт ответа", "Готово", "Не получилось"]) await expect(line(name)).toBeChecked();
  await expect(notices(page)).toContainText("Громкость и режим «Не беспокоить» берутся из macOS.");

  await line("Готово").click();
  await expect(line("Готово")).not.toBeChecked();
  await expect.poll(() => core.state.settings).toEqual({ soundReady: false });
  // One can listen to it all the same, as often as one likes.
  await listen("Готово").click();
  await expect.poll(() => heard(page)).toEqual(["bell"]);
  await listen("Готово").click();
  await listen("Не получилось").click();
  await expect.poll(() => heard(page)).toEqual(["bell", "bell", "pot"]);
  await line("Готово").click();
  await expect.poll(() => core.state.settings).toEqual({});

  await notices(page).getByRole("radio", { name: "Когда нужен я" }).check();
  await expect(line("Агент ждёт ответа")).toBeEnabled();
  for (const name of ["Готово", "Не получилось"]) {
    await expect(line(name)).toBeDisabled();
    await expect(line(name)).not.toBeChecked();
  }
  await expect(listen("Готово")).toBeEnabled();
  await notices(page).getByRole("radio", { name: "Никогда" }).check();
  await expect(line("Агент ждёт ответа")).toBeDisabled();
});

test("on a phone it is said that a closed page has only the sound of the system", async ({ page, context, core, phone, isMobile }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/notices`);
  const said = isMobile ? "уведомление звучит как все на iPhone" : "уведомление звучит так, как решит система";
  await expect(notices(page)).toContainText(said);
  await expect(notices(page)).toContainText("То, что здесь выключено, придёт молча.");
});

test("no page of any test can be heard on this machine", async ({ page, core, browser }) => {
  const elsewhere = await browser.newContext();
  for (const one of [page, await elsewhere.newPage()]) {
    await one.goto(core.url);
    expect(await one.evaluate(() => AudioContext.toString().includes("native code"))).toBe(false);
  }
  await elsewhere.close();
});
