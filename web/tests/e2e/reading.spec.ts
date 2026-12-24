import { expect, isWide, test } from "./setup.ts";
import { lanes, thread } from "./steps.ts";

const looks = (core: { sent(request: string): { body: { seq: number } }[] }, chat: string) =>
  core.sent(`POST /api/chats/${chat}/look`).map(({ body }) => body.seq);

test("what comes into the chat in front of me is read at once, and never shows up as new", async ({ page, core, viewport }) => {
  // An answer from yesterday that nobody has looked at.
  await page.goto(`${core.url}/chat/cases`);
  await expect(lanes(page, "Antigravity")).toBeVisible();
  await expect.poll(() => core.chat("cases").unread).toBe(false);
  expect(looks(core, "cases")).toEqual([core.events.filter(({ chatId }) => chatId === "cases").at(-1)!.seq]);

  await page.goto(`${core.url}/chat/video`);
  await expect(lanes(page, "Claude")).toBeVisible();
  // Every mark that this chat gets, also for a blink.
  if (isWide(viewport?.width)) {
    await page.evaluate(() => {
      const watched = window as unknown as { marks: Set<string | null> };
      watched.marks = new Set();
      const mark = document.querySelector("[data-chat=video] [data-status]")!;
      new MutationObserver(() => watched.marks.add(document.querySelector("[data-chat=video] [data-status]")!.getAttribute("data-status"))).observe(
        mark,
        { attributes: true },
      );
    });
  }
  core.actor("video").say("Нашёл причину.");
  core.actor("video").finish();
  await expect.poll(() => core.chat("video").unread).toBe(false);
  if (isWide(viewport?.width)) {
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => [...(window as unknown as { marks: Set<string> }).marks])).toEqual(["quiet"]);
  }
});

test("a chat behind another window, or read further up, is not taken for read", async ({ page, core }) => {
  await page.addInitScript(() => {
    const front = window as unknown as { inFront: boolean };
    front.inFront = false;
    document.hasFocus = () => front.inFront;
  });
  const come = (there: boolean) =>
    page.evaluate((there) => {
      (window as unknown as { inFront: boolean }).inFront = there;
      window.dispatchEvent(new Event(there ? "focus" : "blur"));
    }, there);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  core.actor("safari", 1).say("Ещё одно замечание.");
  core.actor("safari", 1).finish();
  await expect(page.getByText("Ещё одно замечание.")).toBeAttached();
  await page.waitForTimeout(300);
  expect(looks(core, "safari")).toEqual([]);

  // The person has gone up to read something, and then comes back to this window.
  await thread(page).evaluate((view) => view.scrollTo(0, 0));
  await expect(page.getByRole("button", { name: "Вниз" })).toBeVisible();
  await come(true);
  await page.waitForTimeout(300);
  expect(looks(core, "safari")).toEqual([]);
  expect(core.chat("safari").unread).toBe(true);

  await page.getByRole("button", { name: "Вниз" }).click();
  await expect.poll(() => core.chat("safari").unread).toBe(false);
});

test("when the Mac has not heard that a chat was read, it is told again", async ({ page, core }) => {
  core.failures.push({ request: "/look", how: "drop", times: 2 });
  await page.goto(`${core.url}/chat/cases`);
  await expect.poll(() => looks(core, "cases").length).toBeGreaterThan(0);
  expect(core.chat("cases").unread).toBe(true);
  core.failures.length = 0;
  // Something new in the same chat is a new reason.
  core.actor("cases", 0).say("Поправил опечатку.");
  core.actor("cases", 0).finish();
  await expect.poll(() => core.chat("cases").unread).toBe(false);
});
