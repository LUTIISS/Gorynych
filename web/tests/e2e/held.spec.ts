import type { CDPSession } from "@playwright/test";
import { chat, claudeOwn, codexOwn } from "../mock/world.ts";
import { expect, test } from "./setup.ts";

// The window of the app stands open for days. Whatever a place leaves behind when one goes on is there until the app is closed.
// Only Chrome tells what is held.
test.skip(({ browserName }) => browserName !== "chromium", "WebKit does not say what it holds");

/** All elements that exist, also those that are on no page any more, once everything has gone that nobody holds. */
async function elements(tools: CDPSession): Promise<number> {
  await tools.send("HeapProfiler.enable");
  for (let time = 0; time < 3; time += 1) await tools.send("HeapProfiler.collectGarbage");
  return (await tools.send("Memory.getDOMCounters")).nodes;
}

test("a chat that one has left is let go, with all of its answers", async ({ page, context, core }) => {
  const other = chat("other", "Второй чат", [claudeOwn(), codexOwn()]);
  core.state.chats.push(other);
  for (let round = 0; round < 10; round += 1) {
    core.keep(other.id, { kind: "user", text: `Вопрос ${round}`, to: [other.members[0]!.id] });
    core.keep(other.id, { kind: "answer", text: `Правка в \`src/limits-tabs.tsx\`, строка ${round}.` }, other.members[0]!.id);
    core.keep(other.id, { kind: "turn", status: "done" }, other.members[0]!.id);
  }
  await page.goto(`${core.url}/chat/safari`);
  const tools = await context.newCDPSession(page);
  const walk = async (times: number) => {
    for (let time = 0; time < times; time += 1) {
      for (const [id, words] of [["other", "Вопрос 9"], ["safari", "Подложка тянется"]] as const) {
        await page.locator(`a[href="/chat/${id}"]`).first().click();
        await expect(page.getByText(words).first()).toBeVisible();
      }
    }
  };
  // What is made once and stays comes with the first openings.
  await walk(3);
  const before = await elements(tools);
  await walk(8);
  expect((await elements(tools)) - before, "elements that are held after sixteen more openings").toBeLessThan(200);
});
