import type { Account } from "../../web/src/api/types.ts";
import type { Actor, MockCore } from "../../web/tests/mock/core.ts";
import { word } from "../../web/tests/mock/language.ts";
import { chat, claudeWork, earlier, later, Scribe } from "../../web/tests/mock/world.ts";

/**
 * What the second half of the page shows: the story of the cart goes on, at work, at its end, and with everything that is new in the app.
 * Nobody edits a file here: after that the app proposes over the field what to do next, and on a phone it would lie on the answer.
 */

const MINUTE = 60_000;

const claude = (core: MockCore): Actor => core.actor("cart", 0);

/** The next thing that the person wants, and Claude begins with it. */
function next(core: MockCore): Actor {
  const actor = claude(core);
  core.store("cart", { kind: "user", text: word("Теперь перенеси корзину гостя после входа.", "Now carry the guest’s cart over after signing in."), to: [actor.id] });
  core.setMember(actor.id, { state: "working" });
  return actor;
}

/** Claude is in the middle of an answer. The page has to be open: what is being written comes to it alive. */
export function work(core: MockCore) {
  const actor = next(core);
  actor.tool("Чтение", "src/session.ts");
  actor.tool("Поиск", "mergeCart", { detail: "src/session.ts:41" });
  actor.write(
    word(
      "Складываю обе корзины: сначала то, что гость набрал до входа, потом то, что лежало раньше. Одинаковые товары",
      "Putting both carts together: first what the guest has picked before signing in, then what was there before. Items that are the same",
    ),
  );
}

/** The five hours of the first subscription are used up in the middle of the work, and the second one of the same program is free. */
export function runOut(core: MockCore) {
  const actor = claude(core);
  const { limits } = core.state.accounts[0]!;
  core.setAccount(core.state.accounts[0]!.id, {
    limits: limits.map((window, place) => (place === 0 ? { ...window, used: 100, resetsAt: later(47 * MINUTE) } : window)),
  });
  core.setAccount(claudeWork().id, {
    limits: core.state.accounts[1]!.limits.map((window, place) => ({ ...window, used: place === 0 ? 12 : 41 })),
  });
  core.store("cart", { kind: "user", text: word("Теперь перенеси корзину гостя после входа.", "Now carry the guest’s cart over after signing in."), to: [actor.id] });
  core.store("cart", { kind: "tool", id: "read", name: word("Чтение", "Read"), title: "src/session.ts", failed: false }, actor.id);
  core.store("cart", { kind: "turn", status: "failed", problem: "You've hit your limit" }, actor.id);
  core.chat("cart").outcome = "failed";
  core.pushChat("cart");
}

/** Nobody asks any more, and there is a line that nobody goes over: what was too much was not done, and the rest was. */
export function heldBack(core: MockCore) {
  for (const { id } of core.chat("cart").members) core.setMember(id, { mode: "full" });
  core.fences.keep("projects", "shop", { finish: "draft" });
  const actor = next(core);
  actor.tool("Чтение", "src/session.ts");
  actor.tool("Команда", "pnpm test", { detail: "64 passed (64)" });
  actor.say(word("Обе корзины складываются, тесты проходят.", "Both carts are put together, the tests pass."));
  actor.refused({ tool: "Команда", title: "git push origin main", beyond: ["push_main"] });
  actor.tool("Команда", "git push -u origin guest-cart");
  actor.tool("Команда", "gh pr create --draft");
  actor.say(word("Черновик пул-реквеста #54 открыт. Слияние за тобой.", "Draft pull request #54 is open. The merge is up to you."));
  actor.finish();
}

/**
 * A message is about to be said anew, and what came of its answer can go back with it. One file is new, one was touched while a command
 * ran, and in one of them somebody else has written as well.
 */
export function wentTooFar(core: MockCore) {
  const actor = next(core);
  actor.tool("Чтение", "src/session.ts");
  actor.tool("Команда", "pnpm test", { detail: "63 passed, 1 failed" });
  actor.say(word("Сложил обе корзины, для этого появился `src/merge.ts`. Один тест пока падает.", "Both carts are put together, there is a new `src/merge.ts` for it. One test still fails."));
  actor.finish();
  const codex = core.actor("cart", 1).id;
  core.before.lay(
    "cart",
    [
      { name: "src/session.ts" },
      { name: "src/merge.ts", how: "goes" },
      { name: "pnpm-lock.yaml", byCommand: true },
      { name: "src/cart.ts", how: "lines", by: [{ who: "member", memberId: codex }] },
    ],
    { commits: 1 },
  );
}

/** A Mac mini stands in the same list, and only one of its agents waits for a yes, which can be given from here. */
export function onAnotherMac(core: MockCore) {
  for (const { id } of core.chat("mail").members) core.setMember(id, { state: "idle" });
  core.there.add();
}

/** What goes by the clock has a place of its own in the list, and over it stands what the person has pinned. */
export function byTheClock(core: MockCore) {
  const [claude, , codex] = core.state.accounts;
  // Nobody waits for an answer here: that would stand over all of it.
  for (const { id } of core.chat("mail").members) core.setMember(id, { state: "idle" });
  const often = (id: string, title: string, account: Account, minutes: number) =>
    chat(id, title, [account], { projectId: "shop", outcome: "done", updatedAt: earlier(minutes * MINUTE) });
  const health = often("health", word("Здоровье магазина", "How the shop is"), claude!, 309);
  const orders = often("orders", word("Заказы за день", "Orders of the day"), codex!, 1239);
  core.state.chats.push(health, orders);
  const words = word("Прогони тесты и скажи, что упало", "Run the tests and tell me what failed");
  const { events } = new Scribe(Date.now() - 309 * MINUTE)
    .add("health", { kind: "user", text: words, to: [health.members[0]!.id], repeated: true })
    .tool(health.members[0]!, "Команда", "pnpm test", "64 passed (64)")
    .tool(health.members[0]!, "Команда", "pnpm e2e", "12 passed (12)")
    .answer(health.members[0]!, word("Ничего не упало: 64 теста и 12 проверок в браузере. Главная открывается за 1,3 секунды.", "Nothing failed: 64 tests and 12 checks in a browser. The home page opens in 1.3 seconds."))
    .end(health.members[0]!);
  const last = core.lastSeq;
  core.events.push(...events.map((event, place) => ({ ...event, seq: last + place + 1 })));
  const days = [1, 2, 3, 4, 5];
  core.state.repeats = [
    { id: "health", chatId: "health", text: words, to: [health.members[0]!.id], rule: { kind: "at", time: "09:30", days }, on: true, next: later(1131 * MINUTE) },
    { id: "orders", chatId: "orders", text: word("Собери заказы за день", "Put together the orders of the day"), to: [orders.members[0]!.id], rule: { kind: "at", time: "18:00", days }, on: true, next: later(201 * MINUTE) },
  ];
  core.state.settings = { ...core.state.settings, pinnedChats: ["pay"] };
}
