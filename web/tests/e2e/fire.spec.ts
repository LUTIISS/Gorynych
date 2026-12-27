import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";

// Heads at work in the list of chats, and what happens when a subscription runs out of fire.

const heads = (page: Page, chatId: string) => page.locator(`[data-chat=${chatId}] [data-doing]`);
const doing = (page: Page, chatId: string) => heads(page, chatId).evaluateAll((all) => all.map((head) => head.getAttribute("data-doing")));
/** Whether something moves: what is seen of an animation, whatever its name is. */
const moves = (page: Page, chatId: string) => heads(page, chatId).locator("path").evaluateAll((all) => all.map((path) => path.getAnimations().length > 0));

const FIVE_HOURS = 5 * 3_600_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
/** The window of five hours at this share, and the week far from its end. */
const spend = (core: MockCore, id: string, used: number, ms = 47 * 60_000) =>
  core.setAccount(id, {
    limits: core.state.accounts.find((one) => one.id === id)!.limits.map((window, place) => (place === 0 ? { ...window, used, resetsAt: later(ms) } : { ...window, used: 20 })),
  });

test("a head stands before a chat for everybody who works there, and how it holds itself says what it does", async ({ page, core, viewport }) => {
  await page.goto(isWide(viewport?.width) ? `${core.url}/new` : `${core.url}/`);
  const [claude, codex] = core.chat("safari").members;
  core.setMember(claude!.id, { state: "working" });
  core.setMember(codex!.id, { state: "working" });
  await expect(heads(page, "safari")).toHaveCount(2);
  expect(await doing(page, "safari")).toEqual(["thinks", "thinks"]);

  core.actor("safari", 0).write("Нашёл место");
  await expect.poll(() => doing(page, "safari")).toEqual(["writes", "thinks"]);
  core.actor("safari", 1).startTool({ id: "t", name: "Команда", title: "pnpm test" });
  await expect.poll(() => doing(page, "safari")).toEqual(["writes", "works"]);

  // Whoever needs the person asks with its fire, and is alone there: beside another head nobody could read that.
  core.actor("safari", 1).ask({ tool: "Команда", title: "git push" });
  await expect.poll(() => doing(page, "safari")).toEqual(["waits"]);
  await expect(heads(page, "safari").locator(".fill-ball")).toBeVisible();
});

test("a head nods only while words come, and stands still the rest of the time", async ({ page, core, viewport }) => {
  await page.goto(isWide(viewport?.width) ? `${core.url}/new` : `${core.url}/`);
  core.setMember(core.chat("safari").members[0]!.id, { state: "working" });
  await expect(heads(page, "safari")).toHaveCount(1);
  expect(await moves(page, "safari")).toEqual([false]);
  core.actor("safari", 0).write("Первые слова ");
  await expect.poll(() => moves(page, "safari")).toEqual([true]);
  // Nothing more comes, and after a breath it is still, though it is as busy as before.
  await expect.poll(() => moves(page, "safari")).toEqual([false]);
  expect(await doing(page, "safari")).toEqual(["writes"]);
});

test("whoever wants no motion sees the same heads, and none of them moves", async ({ page, core, viewport }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(isWide(viewport?.width) ? `${core.url}/new` : `${core.url}/`);
  core.setMember(core.chat("safari").members[0]!.id, { state: "working" });
  core.actor("safari", 0).write("Первые слова");
  await expect.poll(() => doing(page, "safari")).toEqual(["writes"]);
  await expect.poll(() => moves(page, "safari")).toEqual([false]);
});

test("a subscription that runs out of its limit coughs once at its place, and its fire comes back with the next window", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "the limits stand in the sidebar");
  await page.goto(`${core.url}/new`);
  const panel = page.getByRole("region", { name: word("Лимиты подписок", "Subscription limits") });
  const fire = panel.locator("[data-fire]");
  await expect(panel.getByRole("tab").first()).toBeVisible();
  await expect(fire).toHaveCount(0);

  spend(core, "claude/own", 100);
  await expect(fire).toHaveAttribute("data-fire", "coughs");
  // Once, and then it only hangs its head, until the end.
  await expect(fire).toHaveAttribute("data-fire", "spent");
  await page.reload();
  await expect(fire).toHaveAttribute("data-fire", "spent");

  spend(core, "claude/own", 0, FIVE_HOURS);
  await expect(fire).toHaveAttribute("data-fire", "burns");
  await expect(fire).toHaveCount(0);
});

test("an answer that broke off at the limit goes on with another subscription, with one press", async ({ page, core }) => {
  const second = word("claude/Работа", "claude/Work");
  spend(core, "claude/own", 100);
  spend(core, second, 41);
  const [claude] = core.chat("safari").members;
  await page.goto(`${core.url}/chat/safari`);
  core.store("safari", { kind: "user", text: "Почини вкладку", to: [claude!.id] });
  core.store("safari", { kind: "turn", status: "failed", problem: "You've hit your limit" }, claude!.id);
  const main = page.getByRole("main");
  await expect(main).toContainText(word("Лимит кончился: 5 часов", "Out of its limit: 5 hours"));

  await main.getByRole("button", { name: word("Продолжить с Claude Работа", "Go on with Claude Work") }).click();
  await expect.poll(() => core.chat("safari").members.map(({ accountId }) => accountId)).toContain(second);
  const next = core.chat("safari").members.find(({ accountId }) => accountId === second)!;
  await expect.poll(() => core.sent("POST /api/chats/safari/messages").at(-1)?.body).toMatchObject({ to: [next.id] });
  await expect(main).toContainText(word("у него кончился лимит", "its limit has run out"));
});

test("what waits in the line for the one that is used up goes along to the next one", async ({ page, core }) => {
  const second = word("claude/Работа", "claude/Work");
  spend(core, "claude/own", 100);
  spend(core, second, 41);
  const [claude, codex] = core.chat("safari").members;
  core.sayTo("safari", "Почини вкладку", [claude!.id]);
  await page.goto(`${core.url}/chat/safari`);
  await expect.poll(() => core.member(claude!.id).state).toBe("working");
  core.sayTo("safari", "Потом проверь", [claude!.id]);
  core.setMember(codex!.id, { state: "working" });
  core.sayTo("safari", "И ты тоже", [claude!.id, codex!.id]);
  core.actor("safari").finish("failed", "You've hit your limit");
  await page.getByRole("main").getByRole("button", { name: "Продолжить с Claude Работа" }).click();
  await expect.poll(() => core.chat("safari").members.length).toBe(3);
  const next = core.chat("safari").members.find(({ accountId }) => accountId === second)!;
  await expect
    .poll(() => core.chat("safari").line?.map(({ text, to }) => [text, to]))
    .toEqual([["Потом проверь", [next.id]], ["И ты тоже", [next.id, codex!.id]]]);
});

test("nobody is offered when nobody has anything left, and then it says when the fire is back", async ({ page, core }) => {
  for (const { id } of core.state.accounts) spend(core, id, 100);
  const [claude] = core.chat("safari").members;
  await page.goto(`${core.url}/chat/safari`);
  core.store("safari", { kind: "user", text: "Почини вкладку", to: [claude!.id] });
  core.store("safari", { kind: "turn", status: "failed", problem: "You've hit your limit" }, claude!.id);
  const main = page.getByRole("main");
  await expect(main).toContainText(word("сброс через", "resets in"));
  await expect(main.getByRole("button", { name: word("Продолжить с", "Go on with") })).toHaveCount(0);
});
