import type { HistoryFile, Member, Task, Tree } from "../../web/src/api/types.ts";
import type { Actor, MockCore } from "../../web/tests/mock/core.ts";
import { numberOf, Past } from "../../web/tests/mock/history.ts";
import { word } from "../../web/tests/mock/language.ts";
import { chat, claudeWork, earlier, later, Scribe } from "../../web/tests/mock/world.ts";

/**
 * What the second half of the page shows: the story of the cart goes on, at work, at its end, and with everything that is new in the app.
 * Nobody edits a file here: after that the app proposes over the field what to do next, and on a phone it would lie on the answer.
 */

const MINUTE = 60_000;

const claude = (core: MockCore): Actor => core.actor("cart", 0);

/** The next thing that the person wants. */
const askForMore = (core: MockCore) =>
  core.store("cart", { kind: "user", text: word("Теперь перенеси корзину гостя после входа.", "Now carry the guest’s cart over after signing in."), to: [claude(core).id] });

/** Claude is in the middle of an answer. The page has to be open: what is being written comes to it alive. */
export function work(core: MockCore) {
  const actor = claude(core);
  askForMore(core);
  core.setMember(actor.id, { state: "working" });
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
  askForMore(core);
  core.store("cart", { kind: "tool", id: "read", name: word("Чтение", "Read"), title: "src/session.ts", failed: false }, actor.id);
  core.store("cart", { kind: "turn", status: "failed", problem: "You've hit your limit" }, actor.id);
  core.chat("cart").outcome = "failed";
  core.pushChat("cart");
}

/** To the six people whose cart has emptied itself, in three hands. Each of them is long enough to be stopped in the middle. */
const letters = (): [claude: string, codex: string, antigravity: string] => [
  word(
    "Здравствуйте! На прошлой неделе ваша корзина опустела сама. Вы всё делали правильно: это страница сохраняла пустой список раньше, чем успевала прочитать настоящий. Мы её починили и вернули всё, что вы выбрали. Лишнее уберите, остальное привезём бесплатно: за нами должок.",
    "Hello! Last week your cart emptied itself. You did everything right: it was the page that saved an empty list before it had read the real one. We have repaired it and put back everything you had chosen. Take out what you no longer want, and the rest is delivered for free: we owe you one.",
  ),
  word(
    "**Тема:** ваша корзина снова полная\n\nОна пустела при обновлении страницы. Ошибка наша, исправлена сегодня. Товары на месте, цены те же, промокод действует. Делать ничего не нужно.\n\nПроверил список: адресов шесть, повторов нет. Отправил бы сегодня, под праздники почту не читают.",
    "**Subject:** your cart is full again\n\nIt used to empty on a reload. The mistake was ours and is corrected today. Your items are back, the prices are the same, the promo code works. There is nothing you need to do.\n\nChecked the list: six addresses, nobody twice. Better today, nobody reads mail on a holiday.",
  ),
  word(
    "Начал бы с кружки, её выбрали пятеро из шести:\n\n«Помните кружку, которая помнит печь? Она пропала из корзины. Печь ни при чём, это мы. Кружка вернулась и подождёт до воскресенья, а к ней мы положим блюдце. Двух одинаковых у нас не бывает, так что второй такой не будет.»",
    "I would begin with the mug, five of the six had picked it:\n\n“Remember the mug that remembers its kiln? It vanished from your cart. The kiln is not to blame, we are. The mug is back and waits until Sunday, and there will be a saucer with it. We never make two alike, so there will not be another one like it.”",
  ),
];

/** All three are writing at the same moment. */
export function writeLetters(core: MockCore) {
  const one = core.chat("cart");
  one.check = undefined;
  core.pushChat("cart");
  const to = one.members.map(({ id }) => id);
  core.store("cart", { kind: "user", text: word("Напишите тем шестерым, у кого корзина опустела сама. Коротко и по-человечески.", "Write to the six whose cart has emptied itself. Short, and as a person would."), to });
  for (const id of to) core.setMember(id, { state: "working" });
  letters().forEach((words, place) => core.actor("cart", place).write(words));
}

/** The VPN is off, and nobody goes on without it. */
export function loseTheVpn(core: MockCore) {
  core.setNet({ cut: { since: earlier(0), by: "vpn" }, vpn: { kind: "whole", isThere: false } });
}

/** The tasks of the shop on the board of its team. The first ones are on the person, and one of the others is a pull request. */
export function onTheBoard(core: MockCore) {
  const board = { id: "PVT_shop", title: word("Магазин к Новому году", "The shop by New Year"), url: "https://github.com/orgs/example/projects/1" };
  const columns = {
    work: { column: word("В работе", "In progress"), color: "yellow" },
    ready: { column: word("Готово к работе", "Ready"), color: "blue" },
    review: { column: word("На проверке", "In review"), color: "purple" },
    queue: { column: word("Очередь", "Backlog"), color: "gray" },
  };
  let days = 0;
  /** Every next one is a little older, which is the order they have in the list. */
  const task = (kind: Task["kind"], number: number, title: string, stands: keyof typeof columns, more: Partial<Task> = {}): Task => ({
    kind,
    number,
    title,
    url: `https://github.com/example/shop/${kind === "issue" ? "issues" : "pull"}/${number}`,
    repository: "example/shop",
    projectId: "shop",
    labels: [],
    assignees: [],
    updatedAt: earlier((days += 1) * 24 * 60 * MINUTE),
    with: [],
    stands: [{ board: board.id, card: `card-${number}`, ...columns[stands] }],
    trees: [],
    chats: [],
    notes: [],
    ...more,
  });
  const mine = { mine: true, assignees: ["me"] };
  const tasks = [
    task("issue", 41, word("Возврат денег без звонка", "Refunds without a phone call"), "work", mine),
    task("issue", 38, word("Тёмная тема", "Dark theme"), "ready", mine),
    task("issue", 36, word("Страница товара на английском", "Product page in German"), "queue", mine),
    task("pull", 47, word("Фильтр по размеру", "Filter by size"), "review", { assignees: ["masha"], branch: "size-filter", review: "APPROVED", checks: "good" }),
    task("issue", 52, word("Кружка недели меняется по понедельникам", "The weekly mug changes on Mondays"), "ready", { assignees: ["masha"] }),
    task("issue", 29, word("Сколько стоит обжиг на дровах", "What it costs to fire with wood"), "queue"),
  ];
  const { above, state } = core;
  above.tasks.shop = { at: earlier(MINUTE), me: "me", boards: [board], tasks };
  above.mine = { at: earlier(MINUTE), me: "me", boards: [board], tasks: tasks.filter((one) => one.mine) };
  above.trees.shop = [{ path: "/Users/me/Projects/shop", branch: "main", main: true, changed: 0, ahead: 0, behind: 0, subject: word("Корзина помнит товары", "The cart remembers its items"), at: earlier(MINUTE) }];
  // The tick has been set once, so every task comes with a copy of its own.
  state.settings = { ...state.settings, copyForTasks: true };
  return tasks;
}

const shop = "/Users/me/Projects/shop";
/** A working copy of the shop, by the branch that lies in it. */
const copyOf = (branch: string) => `${shop}-trees/${branch}`;

/** What git writes about one place of a file. The number of the first line, and the lines with their signs. */
const change = (path: string, from: number, lines: string[]): Written => {
  const added = lines.filter((line) => line.startsWith("+")).length;
  const removed = lines.filter((line) => line.startsWith("-")).length;
  const head = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -${from},${lines.length - added} +${from},${lines.length - removed} @@\n`;
  return { file: { path, added, removed }, words: `${head}${lines.join("\n")}\n` };
};
interface Written {
  file: HistoryFile;
  words: string;
}

/** Too much for one look, so there one sees only how much it was. */
const filter = (): HistoryFile[] => [{ path: "src/filter.tsx", added: 64, removed: 3 }, { path: "src/catalog.tsx", added: 11, removed: 8 }];

/**
 * Three days of the shop. The main branch and the filter that has just come back into it, a cart and a payment in working copies of their own, an email
 * that nobody has pushed yet, and somebody who is no agent. The chats are those of the world around it. Every commit is so small that one sees what it
 * was about.
 */
export function pastOfTheShop(core: MockCore) {
  const past = new Past();
  /** Whose work it was: the chat, and the place of the member in it. */
  const by = (chatId: string, place: number) => ({ chatId, memberId: core.chat(chatId).members[place]!.id });
  const put = (name: string, hours: number, subject: string, parents: string[], one: Written, more: Parameters<Past["put"]>[4] = {}) => {
    past.put(name, hours, subject, parents, { ...more, files: [one.file] });
    past.written[`${numberOf(name)} ${one.file.path}`] = one.words;
  };
  const mug = word("кружка", "mug");

  put(
    "pay",
    0.3,
    word("Кнопка оплаты под большим пальцем", "The pay button sits under the thumb"),
    ["sum"],
    change("src/pay.css", 12, [" .pay {", "-  place-items: start center;", "+  position: sticky;", "+  bottom: 0;", " }"]),
    { ...by("pay", 0), names: ["b:pay-by-phone"], alone: true, body: word("До неё тянулись через весь экран.", "People had to reach for it across the whole screen.") },
  );
  put(
    "guest",
    0.6,
    word("Корзина гостя хранится 30 дней", "A guest’s cart is kept for 30 days"),
    ["guest test"],
    change("src/session.ts", 11, [" export function guest() {", "-  return untilTheTabIsClosed();", "+  return keep({ days: 30 });", " }"]),
    {
      ...by("cart", 0),
      names: ["b:guest-cart", "r:origin/guest-cart"],
      body: word("Теперь она переживёт и закрытую вкладку, и выходные.", "Now it outlives a closed tab, and a weekend too."),
    },
  );
  put(
    "guest test",
    0.9,
    word("Проверка: закрыть вкладку и вернуться", "A test: close the tab and come back"),
    ["keep"],
    change("tests/cart.spec.ts", 40, ['+test("a guest comes back tomorrow", async () => {', `+  await add("${mug}");`, "+  await closeTheTab();", "+  await comeBack();", `+  expect(cart).has("${mug}");`, "+});"]),
    by("cart", 1),
  );
  put(
    "sum",
    1.1,
    word("Сумма видна до последнего шага", "The sum is seen until the last step"),
    ["merge"],
    change("src/pay.tsx", 31, [" <footer>", "-  {isLast ? null : <Sum />}", "+  <Sum />", "   <PayButton />", " </footer>"]),
    by("pay", 1),
  );
  put(
    "keep",
    1.4,
    word("Корзина больше не теряет товары", "The cart no longer loses items"),
    ["merge"],
    change("src/cart.ts", 18, [
      " export function useCart() {",
      "   const [items, setItems] = useState<Item[]>([]);",
      "-  useEffect(() => save(items), [items]);",
      "+  const [loaded, setLoaded] = useState(false);",
      "+  useEffect(() => { if (loaded) save(items); }, [items, loaded]);",
    ]),
    { ...by("cart", 0), names: ["b:main", "r:origin/main"] },
  );
  past.put("merge", 2, "Merge branch 'size-filter'", ["home", "size"], { files: filter() });
  past.put("size", 3, word("Фильтр по размеру", "Filter by size"), ["handle"], {
    ...by("size", 1),
    body: word("Чашка для эспрессо и ведро больше не стоят рядом.", "An espresso cup and a bucket no longer stand side by side."),
    files: filter(),
  });
  put(
    "home",
    4,
    word("Главная открывается за 1,3 секунды", "The home page opens in 1.3 seconds"),
    ["handle"],
    change("src/home.tsx", 3, ['-import { photos } from "./photos";', '+const photos = () => import("./photos");']),
    { ...by("fast", 2), body: word("Было четыре. Фото грузились все сразу, даже те, до которых никто не листает.", "It was four. All photos came at once, even those that nobody scrolls to.") },
  );
  put(
    "email",
    5,
    word("Письмо о заказе без слова «уважаемый»", "An order email without “Dear customer”"),
    ["handle"],
    change("emails/order.md", 1, [
      word("-Уважаемый клиент! Ваш заказ принят в обработку.", "-Dear customer! Your order is being processed."),
      word("+Спасибо! Кружка уже в печи, завтра поедет к вам.", "+Thank you! Your mug is in the kiln and sets off tomorrow."),
    ]),
    { ...by("mail", 0), names: ["b:order-email"], alone: true },
  );
  put(
    "handle",
    22,
    word("Ручка у кружки снова справа", "The handle of the mug is on the right again"),
    ["photos"],
    change("src/mug.svg", 2, ['-<g transform="scale(-1 1)">', "+<g>"]),
    { who: word("Маша", "Goldilocks"), mine: undefined, body: word("Была кружка для левши. Теперь для всех остальных.", "It was a mug for left-handers. Now it is for everybody else.") },
  );
  put(
    "photos",
    25,
    word("Фото кружек в трёх размерах", "Photos of the mugs in three sizes"),
    ["version"],
    change("scripts/resize.ts", 1, ["+for (const width of [400, 800, 1600]) {", '+  await resize("photos/mugs", width);', "+}"]),
    by("fast", 1),
  );
  put("version", 27, word("Версия 1.4", "Version 1.4"), ["gift"], change("package.json", 3, ['-  "version": "1.3.2",', '+  "version": "1.4.0",']), { names: ["t:v1.4"] });
  put(
    "gift",
    46,
    word("Подарочная упаковка со снегом", "Gift wrapping with snow"),
    ["wood"],
    change("src/snow.css", 1, ["+.snow {", "+  animation: fall 9s linear infinite;", "+}"]),
    by("size", 0),
  );
  put("wood", 50, word("Цена обжига на дровах", "The price of a wood firing"), ["first"], change("src/price.ts", 8, ["-const price = clay + work;", "+const price = clay + work + wood;"]));
  put("first", 340, word("Начало", "The beginning"), [], change("README.md", 1, [word("+Глина и дым. Магазин кружек, которые помнят печь.", "+Clay & Smoke. A shop for mugs that remember their kiln.")]));

  const tree = (branch: string, head: string, changed: number): Tree => ({ path: copyOf(branch), branch, main: false, changed, head: numberOf(head), subject: "" });
  core.above.trees.shop = [{ ...tree("main", "keep", 0), path: shop, main: true }, tree("pay-by-phone", "pay", 2), tree("guest-cart", "guest", 0)];
  // One of them is at work in its copy, so what lies there in no commit yet has a chat as well.
  core.chat("pay").folder = copyOf("pay-by-phone");
  core.above.pasts.shop = past;
}

/** A mistake that is hard to find: whoever looks for it for a moment only finds that it is not there. */
export function onlyOnFridays(core: MockCore) {
  const one = chat("fridays", word("Корзина пустеет по пятницам", "The cart empties on Fridays"), [core.state.accounts[0]!], { projectId: "shop", outcome: "done", updatedAt: earlier(0) });
  const [member] = one.members as [Member];
  member.mode = "auto";
  const scribe = new Scribe(Date.now() - 3 * MINUTE)
    .ask(one, word("Корзина пустеет сама, но только по пятницам. Почему?", "The cart empties itself, but only on Fridays. Why?"))
    .tool(member, "Команда", "pnpm test cart", "62 passed (62)")
    .answer(member, word("Не повторяется. Сегодня четверг.", "I cannot reproduce it. Today is Thursday."))
    .end(member);
  core.events.push(...scribe.events.map((event) => ({ ...event, seq: core.lastSeq + event.seq })));
  core.state.chats.push(one);
}
