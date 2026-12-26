import type { MockCore } from "../mock/core.ts";
import { expect, test } from "./setup.ts";
import { leftBelow, messages } from "./steps.ts";

/** The line is gone for a night, and an agent has given so many answers meanwhile. */
async function night(core: MockCore, answers: number) {
  await core.stop();
  const { id } = core.actor("long");
  for (let one = 1; one <= answers; one += 1) {
    core.keep("long", { kind: "user", text: `Вопрос ночью ${one}`, to: [id] });
    core.keep("long", { kind: "answer", text: `Ответ ночью ${one}.` }, id);
    core.keep("long", { kind: "turn", status: "done" }, id);
  }
  await core.wakeUp();
}

test("whoever comes back after a night sees the end of the chat, and the page does not go through all of it", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText("Ответ 150.")).toBeInViewport();
  await night(long, 400);
  await expect(page.getByText("Ответ ночью 400.")).toBeInViewport({ timeout: 20_000 });
  expect(await leftBelow(page)).toBeLessThanOrEqual(1);
  expect(await messages(page).count(), "one page of it").toBeLessThan(60);
});

test("whoever was reading above when the line broke finds the same words there after a night", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText("Ответ 150.")).toBeInViewport();
  const words = page.getByText("Вопрос 135", { exact: true });
  await words.evaluate((element) => {
    const view = element.closest(".unanchored")!;
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
    view.scrollBy(0, element.getBoundingClientRect().top - view.getBoundingClientRect().top - 60);
  });
  await expect(words).toBeInViewport();
  await expect(page.getByRole("button", { name: "Вниз" })).toBeVisible();
  await night(long, 400);
  await expect(page.getByRole("button", { name: "Новое ниже" })).toBeVisible({ timeout: 20_000 });
  await expect(words).toBeInViewport();
});
