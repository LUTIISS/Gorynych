import { chat, claudeOwn } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";

test("news of other chats do not have the open one drawn anew", async ({ page, long, viewport }) => {
  const other = chat("other", "Второй чат", [claudeOwn()]);
  long.state.chats.push(other);
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText("Ответ 150.")).toBeVisible();
  // Every message and every answer says when it was. So the times that are written tell how much of the chat was drawn.
  await page.evaluate(() => {
    const counted = { times: 0 };
    Object.assign(window, { counted });
    const write = Date.prototype.toLocaleTimeString;
    Date.prototype.toLocaleTimeString = function (locales?: Intl.LocalesArgument, how?: Intl.DateTimeFormatOptions) {
      counted.times += 1;
      return write.call(this, locales, how);
    };
    const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!;
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      get() {
        counted.times += 1;
        return format.get!.call(this);
      },
    });
  });
  const times = () => page.evaluate(() => (window as unknown as { counted: { times: number } }).counted.times);
  long.pushChat("long");
  await expect.poll(times, "its own news do").toBeGreaterThan(50);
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
