import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, test } from "./setup.ts";

// What a new version has brought: once by itself in the window of the app, and always in the settings.

/** An update has just come, and `seen` is the version before it. */
function updated(core: MockCore, version: string, seen: string | undefined) {
  core.isUpdated = true;
  core.version = version;
  core.state.settings.seenVersion = seen;
}

const inside = (page: Page) => page.getByRole("dialog", { name: word("Горыныч обновился", "Gorynych is up to date") });

test("after an update the window of the app says once what is new, also of the versions that were jumped over", async ({ page, core }) => {
  updated(core, "0.16.1", "0.15.2");
  core.app = { atLogin: false };
  await page.goto(`${core.url}/chat/safari`);
  await expect(inside(page)).toContainText(word("Больше не падает на командах с Docker", "No more crashes at commands with Docker"));
  await expect(inside(page)).toContainText(word("Серверы рядом с чатом", "Servers beside the chat"));
  await expect(inside(page)).not.toContainText("0.15.2");
  await expect(inside(page), "what is not there yet is not told either").not.toContainText("0.17.0");
  await expect.poll(() => core.state.settings.seenVersion).toBe("0.16.1");
  await inside(page).getByRole("button", { name: word("Понятно", "Got it") }).click();
  await expect(inside(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(inside(page)).toHaveCount(0);
});

test("one press leads from the news to the place", async ({ page, core }) => {
  updated(core, "0.13.1", "0.13.0");
  core.app = { atLogin: false };
  await page.goto(`${core.url}/board`);
  await inside(page).getByRole("link", { name: word("Показать: Расписание: запустить сейчас", "Show me: On a schedule, or right now") }).click();
  await expect(page).toHaveURL(/\/settings\/clock$/);
  await expect(inside(page)).toHaveCount(0);
});

test("neither a phone nor somebody who has just begun is told by itself", async ({ page, core }) => {
  updated(core, "0.16.0", undefined);
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(inside(page)).toHaveCount(0);
  expect(core.state.settings.seenVersion).toBeUndefined();

  core.state.chats = [];
  core.app = { atLogin: false };
  await page.goto(`${core.url}/board`);
  await expect.poll(() => core.state.settings.seenVersion).toBe("0.16.0");
  await expect(inside(page)).toHaveCount(0);
});

test("the settings keep all versions, with the newest open", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/fresh`);
  const all = page.getByRole("region", { name: word("Что нового", "What’s New") });
  const one = (version: string) => all.getByRole("button", { name: new RegExp(`^${version}`) });
  await expect(all.getByRole("button", { expanded: true })).toHaveCount(1);
  await expect(one("0.13.0")).toContainText(word("Летопись", "The Chronicle"));
  await one("0.13.0").click();
  await expect(all).toContainText(word("Возьми в руку, покрути, брось", "Take one into your hand, turn it, throw it"));
});
