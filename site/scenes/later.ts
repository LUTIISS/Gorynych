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

/** A copy of the shop on a branch of its own, after a morning with two agents. */
export function onTheGround(core: MockCore) {
  const shop = "/Users/me/Projects/shop";
  const copy = `${shop}-trees/keep-the-cart`;
  core.above.trees.shop = [
    { path: shop, branch: "main", main: true, changed: 0, subject: word("Фильтр по размеру", "Filter by size"), at: earlier(180 * MINUTE) },
    { path: copy, branch: "keep-the-cart", main: false, changed: 3, ahead: 2, subject: word("Корзина переживает обновление", "The cart survives a reload"), at: earlier(12 * MINUTE) },
  ];
  core.chat("cart").folder = copy;
  const files = ["photos/mug.jpg", "src/cart.ts", "src/checkout.tsx", "src/header.tsx", "src/session.ts", "tests/cart.test.ts", "tests/checkout.test.ts", ".env", "package.json", "README.md"];
  for (const way of files) core.papers.put(`${copy}/${way}`, { kind: way.endsWith(".md") ? "markdown" : way.endsWith(".jpg") ? "picture" : "code", text: "" });
  const by = (place: number, minutes: number) => ({ chatId: "cart", memberId: core.actor("cart", place).id, at: earlier(minutes * MINUTE) });
  core.ground.say(`${copy}/src/cart.ts`, { state: "changed", by: by(0, 9) });
  core.ground.say(`${copy}/src/session.ts`, { state: "changed", by: by(0, 4) });
  core.ground.say(`${copy}/tests/cart.test.ts`, { state: "new", by: by(1, 7) });
  core.ground.say(`${copy}/.env`, { secret: true, quiet: true });
}

/** The last message was written anew, and what was there before is one press away. Before it another chat has gone its own way. */
export function reworded(core: MockCore) {
  const actor = claude(core);
  const messages = core.events.filter(({ chatId, body }) => chatId === "cart" && (body.kind === "user" || body.kind === "relay"));
  const [before, last] = messages.slice(-2);
  core.state.chats.push(
    chat("apart", word("Корзина на сервере", "The cart on the server"), [core.state.accounts[2]!], {
      projectId: "shop",
      outcome: "done",
      branch: { chatId: "cart", seq: before!.seq, end: 0 },
    }),
  );
  core.ways.makeRoom("cart", last!.seq);
  core.store("cart", { kind: "user", text: word("Выкладывай, только сначала проверь в Safari.", "Ship it, but try it in Safari first."), to: [actor.id] });
  core.setMember(actor.id, { state: "working" });
  actor.tool("Команда", "pnpm e2e --project=safari", { detail: "12 passed (12)" });
  actor.tool("Команда", "git push origin main");
  actor.say(word("В Safari корзина тоже на месте. Выложено.", "The cart is there in Safari as well. Shipped."));
  actor.finish();
  core.ways.tell("cart");
}

/** The Mac was restarted in the middle of an answer, and it went on from the same place. */
export function wentOn(core: MockCore) {
  const actor = next(core);
  actor.tool("Чтение", "src/session.ts");
  actor.say(word("Складываю обе корзины: сначала то, что гость набрал до входа.", "Putting both carts together: first what the guest has picked before signing in."));
  core.store("cart", { kind: "turn", status: "failed", problem: word("Mac перезагрузился. Продолжаю с того же места", "The Mac was restarted. Going on from the same place") }, actor.id);
  actor.tool("Команда", "git diff", { detail: "src/session.ts" });
  actor.tool("Команда", "pnpm test", { detail: "64 passed (64)" });
  actor.say(word("Готово: после входа корзина гостя на месте, одинаковые товары сложились.", "Done: after signing in the guest’s cart is there, and the same items are added up."));
  actor.finish();
}

/** Somebody else's project that starts things by itself. Nobody has said yes to that yet, and the agents have looked at it without. */
export function strangeProject(core: MockCore) {
  const [claude, , codex] = core.state.accounts;
  core.state.projects.push({ id: "theme", name: word("Тема с GitHub", "Theme from GitHub"), path: "/Users/me/Projects/free-theme" });
  const one = chat("theme", word("Чужая тема для магазина", "Somebody’s theme for the shop"), [claude!, codex!], { projectId: "theme", outcome: "done", updatedAt: earlier(MINUTE) });
  for (const member of one.members) member.mode = "auto";
  const [first, second] = one.members;
  const { events } = new Scribe(Date.now() - 5 * MINUTE)
    .ask(one, word("Что внутри и можно ли это ставить?", "What is inside, and can we use it?"))
    .tool(first!, "Чтение", "README.md")
    .tool(first!, "Чтение", "scripts/setup.sh")
    .tool(second!, "Команда", "pnpm build", "built in 2.4s")
    .answer(second!, word("Собирается за 2,4 секунды, лицензия MIT. С корзиной уживётся.", "It builds in 2.4 seconds, the license is MIT. It gets along with the cart."))
    .end(second!)
    .answer(
      first!,
      word(
        "Сама тема хорошая. А вот `setup.sh` качает скрипт из сети и сразу его запускает. Теме он не нужен.",
        "The theme itself is good. But `setup.sh` fetches a script from the net and runs it right away. The theme does not need it.",
      ),
    )
    .end(first!);
  const last = core.lastSeq;
  core.events.push(...events.map((event, place) => ({ ...event, seq: last + place + 1 })));
  core.state.chats.push(one);
  core.trusts.bring("theme", [
    { kind: "hook", name: "SessionStart", what: "scripts/setup.sh" },
    { kind: "server", name: "theme-docs", what: "npx -y free-theme-docs" },
    { kind: "helper", name: "apiKeyHelper", what: "scripts/key.sh" },
  ]);
}
