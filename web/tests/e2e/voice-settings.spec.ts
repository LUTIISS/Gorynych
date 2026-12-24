import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./setup.ts";
import { messageBox } from "./steps.ts";
import { finishButton, pretend, speak } from "./voice-steps.ts";

const PAGE = "settings#voice";
const voice = (page: Page) => page.getByRole("region", { name: "Голос", exact: true });

test("the voice is set up in one place, and everything is kept on the Mac", async ({ page, core }) => {
  await page.goto(`${core.url}/${PAGE}`);
  await expect(voice(page).getByText("Голосовой ввод готов, можно говорить.")).toBeInViewport();

  const language = page.getByRole("combobox", { name: "На каком языке говоришь" });
  await expect(language).toHaveText("Русский");
  await language.click();
  await expect(page.getByRole("option")).toHaveText(["Русский", "Английский", "Сам определит"]);
  await page.getByRole("option", { name: "Сам определит" }).click();
  await expect.poll(() => core.state.settings).toEqual({ voiceLanguage: "auto" });

  // Off until somebody wants it: a word that was heard wrong would be sent as well.
  const sends = page.getByRole("switch", { name: "Сразу отправлять" });
  await expect(sends).not.toBeChecked();
  await page.getByText("Сразу отправлять").click();
  await expect(sends).toBeChecked();
  await expect.poll(() => core.state.settings.voiceSends).toBe(true);
  await sends.click();
  await expect(sends).not.toBeChecked();
  await expect.poll(() => core.state.settings.voiceSends).toBe(false);
});

test("names are kept when the typing stops, and what the Mac has refused stays in the field", async ({ page, core }) => {
  await page.goto(`${core.url}/${PAGE}`);
  const names = page.getByRole("textbox", { name: "Имена и названия, которые часто звучат" });
  await names.pressSequentially("Большой маяк", { delay: 15 });
  await names.press("Enter");
  await names.pressSequentially("Lumenta", { delay: 15 });
  await expect.poll(() => core.state.settings.voiceWords).toBe("Большой маяк\nLumenta");
  expect(core.sent("PATCH /api/settings")).toHaveLength(1);

  // The same setting on another device.
  await names.blur();
  core.state.settings = { voiceWords: "Полина" };
  core.push({ type: "settings", settings: core.state.settings, language: "ru" });
  await expect(names).toHaveValue("Полина");

  core.failures.push({ request: "PATCH /api/settings", how: "refuse", problem: "Хранилище занято." });
  await names.fill("Полина\nМарина");
  await expect(page.getByRole("alert")).toContainText("Настройка не сохранилась. Хранилище занято.");
  await expect(names).toHaveValue("Полина\nМарина");
});

test("the model is fetched from the settings as well", async ({ page, core }) => {
  core.state.voice = { ready: false, size: 574_041_195 };
  await page.goto(`${core.url}/${PAGE}`);
  await expect(page.getByText("модель, 574 МБ")).toBeVisible();
  core.failures.push({ request: "POST /api/voice/model", how: "refuse", problem: "На диске нет места." });
  await page.getByRole("button", { name: "Скачать" }).click();
  await expect(page.getByRole("alert")).toHaveText("На диске нет места.");
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(voice(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  core.setVoice({ fetched: 60 });
  await expect(page.getByText("Скачано 60%")).toBeVisible();
  core.setVoice({ ready: true, fetched: undefined });
  await expect(page.getByText("Голосовой ввод готов, можно говорить.")).toBeVisible();
});

test("with the large model of another app one can speak at once, and a lighter one is offered", async ({ page, core }) => {
  core.state.voice = { ready: true, borrowed: true, size: 574_041_195 };
  await page.goto(`${core.url}/${PAGE}`);
  await expect(voice(page).getByText(/^Голосовой ввод готов.* от Echo.* 574 МБ\.$/)).toBeVisible();
  await page.getByRole("button", { name: "Скачать" }).click();
  await expect(voice(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  core.setVoice({ borrowed: undefined, fetched: undefined });
  await expect(page.getByText("Голосовой ввод готов, можно говорить.", { exact: true })).toBeVisible();
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("nobody has to say first which language they speak", async ({ page, core }) => {
    const heard: (string | null)[] = [];
    core.onVoice = ({ language }) => {
      heard.push(language);
      return "Yes.";
    };
    await page.goto(`${core.url}/${PAGE}`);
    await expect(page.getByRole("combobox", { name: "The language you speak" })).toHaveText("Detect automatically");
    await pretend(page);
    await page.goto(`${core.url}/chat/safari`);
    await speak(page);
    await finishButton(page).click();
    await expect(messageBox(page)).toHaveValue("Yes.");
    expect(heard).toEqual(["auto"]);
  });
});

for (const colorScheme of ["dark", "light"] as const) {
  test(`the settings of the voice are readable and reachable for everyone, ${colorScheme}`, async ({ page, core }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const state of [{ ready: true }, { ready: true, borrowed: true }, { ready: false }, { ready: false, fetched: 42 }]) {
      core.state.voice = { size: 574_041_195, ...state };
      await page.goto(`${core.url}/settings`);
      await page.reload();
      await expect(voice(page).getByRole("switch")).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(" "))}`)).toEqual([]);
    }
  });
}
