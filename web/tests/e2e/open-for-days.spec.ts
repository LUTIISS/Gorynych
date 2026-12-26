import { expect, test } from "./setup.ts";
import { leftBelow, messages, thread } from "./steps.ts";

test("a chat that stays open while agents write keeps its end, and the rest comes back to whoever goes up", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText("Ответ 150.")).toBeVisible();
  const member = long.actor("long");
  let most = 0;
  for (let round = 151; round <= 450; round += 1) {
    long.store("long", { kind: "user", text: `Вопрос ${round}`, to: [member.id] });
    member.say(`Ответ ${round}.`);
    long.store("long", { kind: "turn", status: "done" }, member.id);
    if (round % 25 !== 0) continue;
    await expect(page.getByText(`Ответ ${round}.`)).toBeInViewport();
    expect(await leftBelow(page)).toBeLessThanOrEqual(1);
    most = Math.max(most, await messages(page).count());
  }
  expect(most, "messages that are drawn at the same time").toBeLessThan(200);
  // From there up to the first one that has come, every one of them once.
  await expect(async () => {
    for (let step = 0; step < 10; step += 1) {
      await thread(page).evaluate((view) => view.scrollBy(0, -2000));
      await page.waitForTimeout(30);
    }
    await expect(page.getByText("Вопрос 151", { exact: true })).toBeAttached({ timeout: 100 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText("Вопрос 300", { exact: true })).toHaveCount(1);
});
