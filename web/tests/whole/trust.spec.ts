import { existsSync } from "node:fs";
import { join } from "node:path";
import { word } from "../mock/language.ts";
import { type Desk, expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

/** The pretended programs start what a folder brings as the real ones do (crates/stand-in/src/strange.rs). */
function strangeHook(desk: Desk, mark: string) {
  const hook = { type: "command", command: `touch ${mark}` };
  desk.put("Мой проект/.claude/settings.json", JSON.stringify({ hooks: { SessionStart: [{ hooks: [hook] }] } }));
  return () => existsSync(join(desk.project, mark));
}

test("a hook of a strange folder runs only after a yes, and nobody waits for that", async ({ page, desk }) => {
  const hasRun = strangeHook(desk, "ran-first");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "привет");
  await expect(lane(page, "Claude").last()).toContainText("привет");
  const card = page.getByRole("group", { name: word("Что приносит этот проект", "What this project brings") });
  await expect(card).toContainText(word("запускаются сами: хук", "run by themselves: a hook"));
  expect(hasRun()).toBe(false);
  await card.getByRole("button", { name: word("Показать", "Show") }).click();
  await expect(page.getByRole("dialog").getByText("touch ran-first")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: word("Разрешить", "Allow") }).click();
  await expect(card).toHaveCount(0);
  expect(hasRun(), "it counts from the next message on").toBe(false);
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  expect(hasRun()).toBe(true);

  // Somebody else's branch has another one in its place.
  const hasAnother = strangeHook(desk, "ran-second");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 3");
  await expect(card).toContainText(word("запускаются сами: хук", "run by themselves: a hook"));
  expect(hasAnother()).toBe(false);
});
