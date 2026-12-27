import type { Page } from "@playwright/test";
import type { Heard } from "../mock/voice.ts";
import { pastTheEdge, tooSmall } from "./checks.ts";
import { expect, SLOWER, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";
import {
  asked,
  breakDown,
  chooser,
  finishButton,
  isHeard,
  LAST_PIECE,
  level,
  listening,
  microphone,
  microphones,
  plugIn,
  pretend,
  refuseMicrophone,
  setVolume,
  speak,
} from "./voice-steps.ts";

const BUILT_IN = "MacBook Pro Microphone";
const RAZER = "Razer Seiren V2 Pro";

/** Each kind of device remembers its own, a phone has other ones than a Mac. */
const settingOf = (isMobile: boolean) => (isMobile ? "voiceMicrophoneIphone" : "voiceMicrophone");
const choice = (page: Page, name: string) => page.getByRole("menuitemradio", { name });
const silence = (page: Page, name: string) =>
  page.getByRole("status").filter({ hasText: `${name} молчит. Проверь, не выключен ли он, или выбери другой микрофон.` });

test.beforeEach(({ page }) => pretend(page, {}));

test("the bar says which microphone listens, and another one can be chosen there in the middle of a sentence", async ({ page, core, isMobile }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Да.";
  };
  await pretend(page, { names: [BUILT_IN, RAZER] });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${BUILT_IN}`);

  await chooser(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Как в системе", BUILT_IN, RAZER]);
  await expect(choice(page, "Как в системе")).toBeChecked();
  await choice(page, RAZER).click();
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  expect(await listening(page)).toBe(RAZER);
  await expect.poll(() => core.state.settings).toEqual({ [settingOf(isMobile)]: RAZER });
  // One goes on as before: the time too, and Enter ends.
  if (!isMobile) await expect(messageBox(page)).toBeFocused();
  await expect(page.getByRole("timer")).toHaveText(/^0:0[2-9]$/);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Да.");
  expect(heard).toHaveLength(1);
  expect(heard[0]!.seconds).toBeGreaterThan(2);
  expect(await microphones(page)).toEqual(["ended", "ended"]);

  // And back.
  await speak(page);
  await chooser(page).click();
  await expect(choice(page, RAZER)).toBeChecked();
  await choice(page, "Как в системе").click();
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${BUILT_IN}`);
  await expect.poll(() => core.state.settings).toEqual({});
});

test("the chosen microphone is found by its name, though it has another id at every start", async ({ page, core, isMobile }) => {
  core.state.settings = { [settingOf(isMobile)]: RAZER };
  await pretend(page, { names: [BUILT_IN, RAZER] });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  expect(await listening(page)).toBe(RAZER);
  // The names were told only with the first one, so that was the one of the system.
  expect(await microphones(page)).toEqual(["ended", "live"]);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");

  // From now on it is asked for by itself.
  await speak(page);
  expect(await microphones(page)).toEqual(["ended", "ended", "live"]);
  const ids = (await asked(page)).map((one) => (one?.audio as MediaTrackConstraints).deviceId);
  expect(ids[0]).toBeUndefined();
  expect(ids[1]).toMatch(/^0\./);
  expect(ids[2]).toBe(ids[1]);
  await page.getByRole("button", { name: "Отмена" }).click();
});

test("in the app nothing but the chosen microphone is ever switched on, so the music in the headphones goes on", async ({ page, core, isMobile }) => {
  core.state.settings = { [settingOf(isMobile)]: RAZER };
  await pretend(page, { names: ["AirPods Pro", BUILT_IN, RAZER], areTold: true });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  expect(await microphones(page)).toEqual(["live"]);
  expect(await listening(page)).toBe(RAZER);
  await page.getByRole("button", { name: "Отмена" }).click();

  // In the settings all of them are there without a press.
  await page.goto(`${core.url}/settings/voice`);
  await page.getByRole("combobox", { name: "Микрофон" }).click();
  await expect(page.getByRole("option")).toHaveText(["Как в системе", "AirPods Pro", BUILT_IN, RAZER]);
  expect(await microphones(page)).toEqual([]);
});

test("a microphone that is not there gives way to the one of the system, and that is said", async ({ page, core, isMobile }) => {
  core.state.settings = { [settingOf(isMobile)]: RAZER };
  await pretend(page, { names: [BUILT_IN] });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${BUILT_IN}`);
  await chooser(page).click();
  await expect(choice(page, RAZER)).toBeChecked();
  await expect(choice(page, RAZER)).toContainText("Сейчас не подключён");
  await expect(page.getByText("не включился")).toHaveCount(0);
  // It is put in while the list is open.
  await plugIn(page, [BUILT_IN, RAZER]);
  await expect(choice(page, RAZER)).not.toContainText("Сейчас не подключён");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  // That has closed the list and nothing else.
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("button", { name: "Отмена" }).click();
  await expect(microphone(page)).toBeVisible();
});

test("a chosen microphone that does not begin gives way to the one of the system, with a word about it", async ({ page, core }) => {
  await pretend(page, { names: [BUILT_IN, RAZER] });
  await page.goto(`${core.url}/chat/safari`);
  await breakDown(page, RAZER);
  await speak(page);
  await chooser(page).click();
  await choice(page, RAZER).click();
  const notice = page.getByText(`${RAZER} не включился, поэтому слушает ${BUILT_IN}.`);
  await expect(notice).toBeVisible();
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${BUILT_IN}`);
  expect(await listening(page)).toBe(BUILT_IN);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");

  // The next time it is the same from the beginning.
  await speak(page);
  expect(await listening(page)).toBe(BUILT_IN);
  await page.getByRole("button", { name: "Отмена" }).click();
});

test("where only one microphone can listen at a time, the recording goes on with the new one as well", async ({ page, core }) => {
  await pretend(page, { names: [BUILT_IN, RAZER], oneAtATime: true });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await chooser(page).click();
  await choice(page, RAZER).click();
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  await expect(page.getByRole("timer")).toHaveText(/^0:0[2-9]$/);
  expect(await listening(page)).toBe(RAZER);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  expect(core.sent(LAST_PIECE)).toHaveLength(1);
});

test("pulled out in the middle, the one of the system gives way to the next, and a chosen one ends with what was said", async ({ page, core }) => {
  await pretend(page, { names: [RAZER, BUILT_IN] });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await plugIn(page, [BUILT_IN]);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${BUILT_IN}`);
  await expect(page.getByRole("timer")).toBeVisible();

  await plugIn(page, [BUILT_IN, RAZER]);
  await chooser(page).click();
  await choice(page, RAZER).click();
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  await plugIn(page, [BUILT_IN]);
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
  expect(core.sent(LAST_PIECE)).toHaveLength(1);
});

test("nobody listens to a mute microphone forever", async ({ page, core }) => {
  await pretend(page, { names: [RAZER], volume: 0 });
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(silence(page, RAZER)).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("alert").filter({ hasText: "Микрофон молчит." })).toBeVisible();
  await expect(silence(page, RAZER)).toHaveCount(0);
  expect(await microphones(page)).toEqual(["ended"]);
});

test("when nothing at all comes, it is said with the name, and the recording begins as soon as something does", async ({ page, core }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Да.";
  };
  await pretend(page, { names: [RAZER], volume: 0 });
  await page.goto(`${core.url}/chat/safari`);
  const before = await underTheRow(page);
  await microphone(page).click();
  await expect(silence(page, RAZER)).toBeVisible();
  await expect(finishButton(page)).toBeDisabled();
  await expect(chooser(page)).toBeVisible();
  // What one presses stays where it was.
  expect(await underTheRow(page)).toBe(before);

  await setVolume(page, RAZER, 0.2);
  await isHeard(page);
  await expect(silence(page, RAZER)).toHaveCount(0);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Да.");
  expect(heard[0]!.silence).toBeLessThan(0.1);
});

test("another microphone can be chosen when one is mute from the beginning", async ({ page, core }) => {
  await pretend(page, { names: [BUILT_IN, RAZER] });
  await page.goto(`${core.url}/chat/safari`);
  await setVolume(page, BUILT_IN, 0);
  await microphone(page).click();
  await expect(silence(page, BUILT_IN)).toBeVisible();
  await chooser(page).click();
  await choice(page, RAZER).click();
  await expect(silence(page, BUILT_IN)).toHaveCount(0);
  await isHeard(page);
  await expect(chooser(page)).toHaveAccessibleName(`Микрофон: ${RAZER}`);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Проверь, пожалуйста, вход.");
});

test("a microphone that falls silent in the middle is told about, and what was said before and after it stays", async ({ page, core }) => {
  const heard: Heard[] = [];
  core.onVoice = (one) => {
    heard.push(one);
    return "Да.";
  };
  await pretend(page, { names: [RAZER] });
  await page.goto(`${core.url}/chat/safari`);
  await speak(page);
  await setVolume(page, RAZER, 0);
  await expect(silence(page, RAZER)).toBeVisible();
  await expect(finishButton(page)).toBeEnabled();
  await setVolume(page, RAZER, 0.2);
  await expect(silence(page, RAZER)).toHaveCount(0);
  await finishButton(page).click();
  await expect(messageBox(page)).toHaveValue("Да.");
  expect(heard[0]!.seconds).toBeGreaterThan(2.5);
  expect(heard[0]!.peak).toBeGreaterThan(0.1);
});

test("a quiet voice is never taken for silence", async ({ page, core }) => {
  // A tenth of what the quietest microphone gives in an empty room.
  await pretend(page, { names: [RAZER], volume: 0.00003 });
  await page.goto(`${core.url}/chat/safari`);
  // Nor is the end of one recording for the next one, right after it.
  for (const end of [finishButton(page), page.getByRole("button", { name: "Отмена" })]) {
    await speak(page);
    await expect(page.getByRole("timer")).toHaveText(/^0:0[2-9]$/);
    await expect(silence(page, RAZER)).toHaveCount(0);
    await end.click();
  }
});

test("the microphone is chosen in the settings as well, and only there somebody has to ask for the names", async ({ page, core, isMobile }) => {
  await pretend(page, { names: [BUILT_IN, RAZER] });
  await page.goto(`${core.url}/settings/voice`);
  const list = page.getByRole("combobox", { name: "Микрофон" });
  await expect(list).toHaveText("Как в системе");
  await list.click();
  await expect(page.getByRole("option")).toHaveText(["Как в системе", "Показать все микрофоны"]);
  expect(await microphones(page)).toEqual([]);
  await page.getByRole("option", { name: "Показать все микрофоны" }).click();
  // The list is open again with the names in it, and nobody listens.
  await expect(page.getByRole("option")).toHaveText(["Как в системе", BUILT_IN, RAZER]);
  expect(await microphones(page)).toEqual(["ended"]);
  await page.getByRole("option", { name: RAZER }).click();
  await expect(list).toHaveText(RAZER);
  await expect.poll(() => core.state.settings).toEqual({ [settingOf(isMobile)]: RAZER });

  await plugIn(page, [BUILT_IN]);
  await expect(page.getByText(`${RAZER} сейчас не подключён, поэтому слушает микрофон, выбранный в системе.`)).toBeVisible();
  await expect(list).toHaveText(RAZER);
  await list.click();
  await page.getByRole("option", { name: "Как в системе" }).click();
  await expect(page.getByText("сейчас не подключён")).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({});
});

test("in the app, whoever is kept from the microphone is led to the settings of macOS", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the app is on the Mac");
  core.app = { atLogin: false };
  await refuseMicrophone(page, "NotAllowedError");
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Горыныча не пускают к микрофону." })).toBeVisible();
  const settings = page.getByRole("button", { name: "Открыть настройки macOS" });
  await settings.click();
  await expect.poll(() => core.sent("POST /api/app/microphone").length).toBe(1);
  // The words that explain it stay, and so does the way to try again.
  await expect(settings).toBeVisible();
  await expect(page.getByRole("button", { name: "Ещё раз" })).toBeVisible();

  // The same in the settings, for whoever asks there for the names.
  await page.goto(`${core.url}/settings/voice`);
  await page.getByRole("combobox", { name: "Микрофон" }).click();
  await page.getByRole("option", { name: "Показать все микрофоны" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Горыныча не пускают к микрофону." })).toBeVisible();
  await settings.click();
  await expect.poll(() => core.sent("POST /api/app/microphone").length).toBe(2);

  // A microphone that is not there cannot be allowed.
  await refuseMicrophone(page, "NotFoundError");
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Микрофон не найден." })).toBeVisible();
  await expect(settings).toHaveCount(0);
});

test("a browser cannot open the settings of macOS and does not offer it", async ({ page, core }) => {
  await refuseMicrophone(page, "NotAllowedError");
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Браузер не дал микрофон." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Открыть настройки macOS" })).toHaveCount(0);
});

test("the name of the microphone finds room in every window, and a finger finds it", async ({ page, core, viewport, isMobile }) => {
  test.setTimeout(60_000 * SLOWER);
  await pretend(page, { names: ["Микрофон на длинной гибкой стойке у окна", RAZER] });
  for (const width of [320, isMobile ? 390 : 560, viewport!.width]) {
    await page.setViewportSize({ width, height: viewport!.height });
    await page.goto(`${core.url}/chat/cases`);
    await speak(page);
    for (const one of [page.getByRole("button", { name: "Отмена" }), chooser(page), level(page), page.getByRole("timer"), finishButton(page)]) {
      await expect(one, `${width}`).toBeInViewport({ ratio: 1 });
    }
    expect((await level(page).boundingBox())!.width, `${width}`).toBeGreaterThan(24);
    expect((await pastTheEdge(page)).past, `${width}`).toEqual([]);
    if (isMobile) expect(await tooSmall(page), `${width}`).toEqual([]);
    await chooser(page).click();
    await expect(choice(page, RAZER)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Отмена" }).click();
  }
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the same is said about a mute microphone", async ({ page, core }) => {
    await pretend(page, { names: [RAZER], volume: 0 });
    await page.goto(`${core.url}/chat/safari`);
    await microphone(page).click();
    await expect(page.getByRole("status").filter({ hasText: `${RAZER} is silent. Check that it is switched on, or choose another microphone.` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Microphone: ${RAZER}` })).toBeVisible();
  });
});

/** How far the row with the buttons is from the lower edge of the window. */
async function underTheRow(page: Page) {
  const { y, height } = await boxOf(page.getByRole("button", { name: /^(Отправить|Готово)$/ }));
  return Math.round(page.viewportSize()!.height - y - height);
}
