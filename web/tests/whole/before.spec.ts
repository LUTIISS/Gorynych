import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { file, wantsFiles } from "../e2e/before-steps.ts";
import { change, changeField } from "../e2e/message-steps.ts";
import { expect, test } from "./desk.ts";
import { begin, connect, lane, repository, say } from "./steps.ts";

const messages = (page: Page) => page.getByRole("article", { name: "Твоё сообщение" });

test("files go back with a changed message, those of somebody else stay, and one press brings all of it again", async ({ page, desk }) => {
  repository(desk);
  const read = (name: string) => (existsSync(join(desk.project, name)) ? readFileSync(join(desk.project, name), "utf8") : undefined);
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "пиши: src/app.ts export const answer = 2;");
  await expect(lane(page, "Claude")).toContainText("Написал.");
  await say(page, "пиши: src/new.ts export const next = 3;");
  await expect(lane(page, "Claude").last()).toContainText("Написал.");
  writeFileSync(join(desk.project, "заметка.md"), "моя\n");

  await change(page, messages(page).first());
  await wantsFiles(page).check();
  const form = page.getByRole("form", { name: "Изменение сообщения" });
  await expect(file(page, "src/app.ts")).toBeChecked();
  await expect(form).toContainText("src/new.ts новый, исчезнет");
  await expect(form).toContainText("Ещё 1 файл изменился без участия этих ответов и останется как есть.");
  await changeField(page).fill("Иначе\nчто слышал");
  await form.getByRole("button", { name: "Вернуть 2 файла и отправить" }).click();

  // The agent hears of it before it begins.
  await expect(lane(page, "Claude").last()).toContainText("put these files of the folder back to an earlier state");
  await expect(messages(page)).toHaveCount(1);
  expect([read("src/app.ts"), read("src/new.ts"), read("заметка.md")]).toEqual(["export const answer = 1;\n", undefined, "моя\n"]);

  await expect(page.getByRole("button", { name: /^2 файла вернулись к прежнему виду/ })).toBeVisible();
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Возврат отменён: 2 файла/ })).toBeVisible();
  expect([read("src/app.ts"), read("src/new.ts")]).toEqual(["export const answer = 2;", "export const next = 3;"]);

  // It is all there after a sudden end of the app.
  await desk.stop("SIGKILL");
  await desk.start();
  await page.reload();
  await page.getByRole("button", { name: "Вернуть ещё раз" }).click();
  await expect.poll(() => read("src/app.ts")).toBe("export const answer = 1;\n");
});
