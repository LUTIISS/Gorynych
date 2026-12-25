import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { findField, folderDialog, openFolder, pathField } from "./folder-steps.ts";
import { expect } from "./setup.ts";
import { chooser, finishButton, microphone, pretend, speak, speakIntoNothing } from "./voice-steps.ts";

// Scenes for the camera in shots.spec.ts.

interface Scene {
  name: string;
  path: string;
  act?(page: Page, core: MockCore): Promise<void>;
}

const folders = "/projects?open=folders";
/** The view is kept on the Mac. A phone has only the list, whatever is kept there. */
const seen = async (page: Page, core: MockCore, folderView: string) => {
  core.state.settings = { folderView };
  await page.reload();
  await expect(folderDialog(page).getByText("Documents")).toBeVisible();
};
const goTo = async (page: Page, path: string) => {
  await pathField(page).fill(path);
  await pathField(page).press("Enter");
};

export const folderScenes: Scene[] = [
  { name: "folders-home", path: folders },
  {
    name: "folders",
    path: folders,
    act: async (page) => {
      await openFolder(page, "Projects");
      await openFolder(page, "recipes");
      await expect(folderDialog(page).getByText("photos")).toBeVisible();
    },
  },
  {
    name: "folders-listed",
    path: folders,
    act: async (page) => {
      await openFolder(page, "Projects");
      await openFolder(page, "gorynych");
      await expect(folderDialog(page).getByText("packaging")).toBeVisible();
    },
  },
  {
    name: "folders-deep",
    path: folders,
    act: async (page) => {
      await goTo(page, "~/Projects/gorynych/web/src/components");
      await expect(folderDialog(page).getByText("ui", { exact: true })).toBeVisible();
    },
  },
  {
    name: "folders-tree",
    path: folders,
    act: async (page, core) => {
      await seen(page, core, "tree");
      await goTo(page, "~/Projects/gorynych/web");
      await expect(folderDialog(page).getByText("tests", { exact: true })).toBeVisible();
    },
  },
  {
    name: "folders-list",
    path: folders,
    act: async (page, core) => {
      await seen(page, core, "list");
      await goTo(page, "~/Projects");
      await expect(folderDialog(page).getByText("recipes")).toBeVisible();
    },
  },
  {
    name: "folders-found",
    path: folders,
    act: async (page) => {
      await findField(page).fill("s");
      await expect(folderDialog(page).getByText("~/Projects/studio-site", { exact: true })).toBeVisible();
    },
  },
  {
    name: "folders-nothing",
    path: folders,
    act: async (page) => {
      await findField(page).fill(word("ракета", "rocket"));
      await expect(folderDialog(page).getByText(word("Папок с таким названием нет", "There are no folders with this name"))).toBeVisible();
    },
  },
  {
    name: "folders-refused",
    path: folders,
    act: async (page) => {
      await openFolder(page, "Documents");
      await expect(folderDialog(page).getByText(word("macOS не пускает Горыныча", "macOS does not let Gorynych"))).toBeVisible();
    },
  },
  {
    name: "folders-wrong-path",
    path: folders,
    act: async (page) => {
      await goTo(page, "~/Projcts/site");
      await expect(folderDialog(page).getByText(word("Такой папки нет", "There is no such folder"))).toBeVisible();
    },
  },
];

const microphones = ["Razer Seiren V2 Pro", "MacBook Pro Microphone", "Studio Display Microphone"];

/** The microphone has to be a pretend one before the page asks for it. */
const speaking = async (page: Page) => {
  await pretend(page, { names: microphones });
  await page.reload();
  await speak(page);
};

export const voiceScenes: Scene[] = [
  {
    name: "voice",
    path: "/chat/order",
    act: async (page, core) => {
      core.ears.along = () => word("Открой страницу настроек, убери лишние кнопки и проверь, что на телефоне ничего не съезжает. Потом", "Open the settings page, remove the buttons that nobody needs, and check that nothing moves on a phone. Then");
      await speaking(page);
      await expect(page.locator("[data-understood]")).toBeVisible();
    },
  },
  { name: "voice-new-chat", path: "/new", act: speaking },
  {
    name: "voice-microphones",
    path: "/chat/order",
    act: async (page) => {
      await speaking(page);
      await chooser(page).click();
      await expect(page.getByRole("menuitemradio")).toHaveCount(4);
    },
  },
  { name: "voice-mute", path: "/chat/order", act: speakIntoNothing },
  {
    name: "voice-writing",
    path: "/chat/order",
    act: async (page, core) => {
      await speaking(page);
      core.hold("last=true");
      await finishButton(page).click();
      await expect(page.getByText(word("Распознаю", "Writing it down"))).toBeVisible();
    },
  },
  {
    name: "voice-failed",
    path: "/chat/order",
    act: async (page, core) => {
      await speaking(page);
      core.failures.push({ request: "POST /api/voice", how: "refuse", problem: word("Не получилось распознать речь.", "The speech could not be turned into text."), times: 2 });
      await finishButton(page).click();
      await expect(page.getByRole("button", { name: word("Ещё раз", "Try again"), exact: true })).toBeVisible();
    },
  },
  {
    name: "voice-silent",
    path: "/chat/order",
    act: async (page, core) => {
      core.onVoice = () => "";
      await speaking(page);
      await finishButton(page).click();
      await expect(page.getByText(word("Ничего не услышал", "Nothing was heard"))).toBeVisible();
    },
  },
  {
    name: "voice-model",
    path: "/chat/order",
    act: async (page, core) => {
      core.setVoice({ ready: false });
      await microphone(page).click();
      await expect(page.getByRole("button", { name: word("Скачать", "Download") })).toBeVisible();
    },
  },
  {
    name: "voice-fetching",
    path: "/chat/order",
    act: async (page, core) => {
      core.setVoice({ ready: false, fetched: 42 });
      await microphone(page).click();
      await expect(page.getByText(word("Скачано 42%", "42% downloaded"))).toBeVisible();
    },
  },
];
