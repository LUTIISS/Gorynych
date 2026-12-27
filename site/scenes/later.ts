import type { Actor, MockCore } from "../../web/tests/mock/core.ts";
import { word } from "../../web/tests/mock/language.ts";
import { claudeWork, earlier, later } from "../../web/tests/mock/world.ts";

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

/** What runs for the shop while both of them are at work: a server of this chat, one out of a terminal, one that rests, and what Docker carries. */
export function onItsFeet(core: MockCore) {
  const MB = 1024 * 1024;
  for (const { id } of core.chat("cart").members) core.setMember(id, { state: "working" });
  core.servers.run("shop", "npm run dev", { ports: [5173], chatId: "cart", isKnown: true, hasLog: true, memory: 214 });
  core.servers.run("shop", "http.server 8000", { ports: [8000], memory: 22, folder: "docs" });
  core.servers.rest("shop", "storybook dev", { isKnown: true, chatId: "pay" });
  core.servers.compose("shop", "shop", [
    { name: "db", image: "postgres:16", ports: [5432], memory: 212 * MB },
    { name: "cache", image: "redis:7", ports: [6379], memory: 11 * MB },
    { name: "worker", image: "shop-worker", runs: false },
  ]);
}

/** A few weeks of work: most of what comes with a deed is there, and the rest still lies wrapped up. */
export function dressedUp(core: MockCore) {
  const done = (id: string, days: number) => ({ id, at: earlier(days * 24 * 60 * MINUTE), chatId: "cart" });
  core.chronicle = { done: [done("bun", 1), done("three", 3), done("turnip", 6), done("night", 9), done("check", 14), done("head", 21)], near: [] };
}

/** A Mac mini stands in the same list, and only one of its agents waits for a yes, which can be given from here. */
export function onAnotherMac(core: MockCore) {
  for (const { id } of core.chat("mail").members) core.setMember(id, { state: "idle" });
  core.there.add();
}
