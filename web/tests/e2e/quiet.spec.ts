import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { chat, claudeOwn } from "../mock/world.ts";
import { expect, isWide, ROUNDS, test } from "./setup.ts";
import { lanes } from "./steps.ts";

/** Every message and every answer says when it was. So the times that the page writes tell how much of the chat was drawn. */
async function openCounted(page: Page, long: MockCore) {
  await page.addInitScript(() => {
    const counted = { times: 0 };
    Object.assign(window, { counted });
    const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!;
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      get() {
        counted.times += 1;
        return format.get!.call(this);
      },
    });
  });
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeVisible();
  const times = () => page.evaluate(() => (window as unknown as { counted: { times: number } }).counted.times);
  expect(await times(), "the first time all of it is drawn, and that is counted").toBeGreaterThan(50);
  return times;
}

test("news of other chats do not have the open one drawn anew", async ({ page, long, viewport }) => {
  const other = chat("other", "Второй чат", [claudeOwn()]);
  long.state.chats.push(other);
  const times = await openCounted(page, long);
  const before = await times();
  for (let turn = 1; turn <= 5; turn += 1) {
    other.title = `Второй чат, ${turn}`;
    long.pushChat("other");
    // On a phone nothing of the other chat is in sight, and there is nothing to wait for.
    if (isWide(viewport?.width)) await expect(page.locator('a[href="/chat/other"]').first()).toContainText(other.title);
    else await page.waitForTimeout(150);
  }
  expect((await times()) - before).toBeLessThan(50);
});

test("what is said and done in a long chat has nothing drawn anew that was over before it", async ({ page, long }) => {
  const times = await openCounted(page, long);
  const claude = long.actor("long");
  long.store("long", { kind: "user", text: "Ещё одно", to: [claude.id] });
  long.setMember(claude.id, { state: "working" });
  const answer = lanes(page, "Claude").last();
  await expect(page.getByText("Ещё одно")).toBeVisible();
  const before = await times();
  for (let step = 1; step <= 10; step += 1) {
    claude.tool("Чтение", `src/view-${step}.ts`);
    claude.write(`Шаг ${step} из `);
    await expect(answer).toContainText(`Шаг ${step} из `);
    claude.say("десяти.");
    await expect(answer).toContainText(`Шаг ${step} из десяти.`);
  }
  claude.finish();
  await expect(answer.locator("time")).toHaveCount(1);
  expect((await times()) - before, "it would be a hundred times and more for each step").toBeLessThan(150);
});
