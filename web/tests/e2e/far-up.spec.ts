import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { expect, ROUNDS, test } from "./setup.ts";
import { arrows, change, changeField, sendChange } from "./message-steps.ts";
import { commandKey, leftBelow, messages, thread } from "./steps.ts";

/** So many messages of the person are in the chat, three events each: eighteen pages, of which the page has the last one. */
const ALL = 600;

function grow(core: MockCore) {
  for (let round = ROUNDS + 1; round <= ALL; round += 1) {
    const { id } = core.actor("long", round % 2);
    core.keep("long", { kind: "user", text: `Вопрос ${round}`, to: [id] });
    core.keep("long", { kind: "answer", text: `Ответ ${round}.\n\nЕщё абзац, чтобы ответ занимал место.` }, id);
    core.keep("long", { kind: "turn", status: "done" }, id);
  }
}

const question = (page: Page, round: number) => thread(page).getByText(`Вопрос ${round}`, { exact: true });
const answer = (page: Page, round: number) => thread(page).getByText(`Ответ ${round}.`, { exact: true });
const down = (page: Page) => page.getByRole("button", { name: /^(Вниз|Новое ниже)$/ });
const asked = (core: MockCore) => core.sent("GET /api/chats/long/events").map(({ path }) => new URL(path, core.url).search);

/** Message 20, as a found message is opened: `seq` 58 of 1800. */
async function openFarUp(page: Page, core: MockCore) {
  grow(core);
  await page.goto(`${core.url}/chat/long?at=58`);
  await expect(question(page, 20)).toBeInViewport();
}

/** What begins first in sight, and where. */
const readsAt = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector(".unanchored");
    const { top = 0 } = view?.getBoundingClientRect() ?? {};
    const first = [...(view?.querySelectorAll("article") ?? [])].find((one) => one.getBoundingClientRect().top >= top);
    return first && { words: first.innerText, top: Math.round(first.getBoundingClientRect().top - top) };
  });

async function isAtEnd(page: Page) {
  await expect(answer(page, ALL)).toBeInViewport();
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  await expect(down(page)).toHaveCount(0);
}

test("a message hundreds of messages up is there with one request, and one reads on from it without a gap to the end", async ({ page, long }) => {
  await openFarUp(page, long);
  expect(asked(long)).toEqual(["?limit=100", "?limit=300&around=58"]);
  expect(await messages(page).count(), "only what stands around it is drawn").toBeLessThan(100);

  // Whoever scrolls on finds every message once, and none is missing where one page follows on the other.
  const read = new Set<number>();
  await expect(async () => {
    const seen = await messages(page).evaluateAll((all) => all.map((one) => Number(/Вопрос (\d+)/.exec(one.textContent)![1])));
    expect(seen).toEqual(seen.map((_, place) => seen[0]! + place));
    for (const round of seen) read.add(round);
    await thread(page).evaluate((view) => view.scrollTo(0, view.scrollHeight));
    expect(read.size).toBe(ALL);
  }).toPass({ intervals: [50], timeout: 20_000 });
  await isAtEnd(page);
  // And there it is the chat again, which goes on.
  long.actor("long").say("Дальше по новой просьбе.");
  await expect(page.getByText("Дальше по новой просьбе.")).toBeInViewport();
});

test("from far up the end is one press away, and nobody is led back from there", async ({ page, long, isMobile }) => {
  await openFarUp(page, long);
  await down(page).click();
  await isAtEnd(page);
  const before = asked(long).length;
  // The address still names the message, and there is news of the chat.
  long.chat("long").title = "Другое имя";
  long.pushChat("long");
  await expect(page.getByRole("heading", { name: "Другое имя" }).first()).toBeAttached();
  if (!isMobile) {
    await page.keyboard.press(`${await commandKey(page)}+f`);
    await page.getByRole("search").getByRole("searchbox").press("Escape");
    await expect(page.getByRole("search")).toHaveCount(0);
  }
  await isAtEnd(page);
  expect(asked(long)).toHaveLength(before);
});

test("a question of an agent is told about far up as well, and leads to the end", async ({ page, long }) => {
  await openFarUp(page, long);
  long.actor("long", 1).ask({ tool: "Команда", title: "pnpm dev", detail: "pnpm dev" });
  await page.getByRole("button", { name: "Codex ждёт ответа" }).click();
  await expect(page.getByRole("button", { name: "Разрешить" })).toBeInViewport({ ratio: 1 });
  await expect(question(page, 20)).toHaveCount(0);
});

test("a message far up that is changed says who is at work at the end, and is the end of the chat then", async ({ page, long }) => {
  await openFarUp(page, long);
  const claude = long.actor("long");
  long.store("long", { kind: "user", text: "Последнее", to: [claude.id] });
  long.setMember(claude.id, { state: "working" });
  await change(page, messages(page).filter({ has: page.getByText("Вопрос 20", { exact: true }) }));
  await expect(page.locator("form[data-changing]")).toContainText("Claude");
  await changeField(page).fill("Вопрос 20 иначе");
  // The first time the Mac refuses it. It stands where it can be sent again, with the reason.
  long.failures.push({ request: "POST /api/chats/long/messages", how: "refuse", problem: "На диске нет места" });
  await sendChange(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "На диске нет места" })).toBeInViewport();
  await expect(question(page, 20), "and the chat goes to its old end").toHaveCount(0);
  await page.getByRole("button", { name: "Отправить ещё раз" }).click();

  await expect(thread(page).getByText("Вопрос 20 иначе", { exact: true })).toBeInViewport();
  await expect(question(page, 19)).toBeAttached();
  await expect(question(page, 21).or(question(page, ALL))).toHaveCount(0);
  await expect(down(page)).toHaveCount(0);
});

test("what was changed far up shows its two versions there, and one looks at the other without leaving the place", async ({ page, long }) => {
  await openFarUp(page, long);
  await change(page, messages(page).filter({ has: page.getByText("Вопрос 20", { exact: true }) }));
  await changeField(page).fill("Вопрос 20 иначе");
  await sendChange(page).click();
  await expect(thread(page).getByText("Вопрос 20 иначе", { exact: true })).toBeInViewport();
  await expect(question(page, 19)).toBeAttached();
  // It has grown long again since, so the message is far up once more.
  for (let round = 1; round <= 200; round += 1) long.keep("long", { kind: "user", text: `Потом ${round}`, to: [long.actor("long").id] });
  const { seq } = long.events.find(({ chatId, body }) => chatId === "long" && body.kind === "user" && body.text === "Вопрос 20 иначе")!;
  await page.goto(`${long.url}/chat/long?at=${seq}`);
  await expect(thread(page).getByText("Вопрос 20 иначе", { exact: true })).toBeInViewport();
  const ways = arrows(page, "Варианты сообщения");
  await expect(ways).toContainText("2 из 2");
  await ways.getByRole("button").first().click();
  await expect(question(page, 20)).toBeInViewport();
  await ways.getByRole("button").last().click();
  await expect(thread(page).getByText("Вопрос 20 иначе", { exact: true })).toBeInViewport();
  await expect(thread(page).getByText("Потом 1", { exact: true })).toBeAttached();
});

test("whoever was reading far up comes back there with one request, and pages that did not load can be asked for again", async ({ page, long }) => {
  await openFarUp(page, long);
  await down(page).click();
  await isAtEnd(page);
  await page.goto(`${long.url}/chat/long?at=58`);
  await expect(question(page, 20)).toBeInViewport();
  // Away from the found message, and out of the chat.
  await thread(page).evaluate(async (view) => {
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
    view.scrollBy(0, 1500);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100)));
  });
  const place = await readsAt(page);
  await page.evaluate(() => window.history.pushState(null, "", "/chats"));
  await expect(thread(page)).toHaveCount(0);
  const before = asked(long).length;
  await page.evaluate(() => window.history.pushState(null, "", "/chat/long"));
  await expect.poll(() => readsAt(page)).toEqual(place);
  expect(asked(long).slice(before)).toEqual([expect.stringMatching(/^\?limit=300&around=\d+$/)]);

  long.failures.push({ request: "GET /api/chats/long/events", how: "refuse", problem: "Не сейчас" });
  await expect(async () => {
    await thread(page).evaluate((view) => view.scrollTo(0, view.scrollHeight));
    await expect(page.getByText("Следующие сообщения не загрузились.")).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 10_000 });
  const last = await messages(page).count();
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect.poll(() => messages(page).count()).toBeGreaterThan(last);
});
