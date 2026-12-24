import type { Account, Chat, Digest, EventBody, Member, Project, Task } from "../../web/src/api/types.ts";
import { device, type MockCore } from "../../web/tests/mock/core.ts";
import { someSpent } from "../../web/tests/mock/from-above.ts";
import { word } from "../../web/tests/mock/language.ts";
import type { Talk } from "../../web/tests/mock/terminals.ts";
import { antigravityOwn, chat, claudeOwn, claudeWork, codexOwn, earlier, later, Scribe } from "../../web/tests/mock/world.ts";

/**
 * One small story for all scenes: a cart loses what was put into it. Three look for the reason, one repairs it, another
 * one checks, `git push` waits for a yes from the phone, what was begun in a terminal goes on there as well, and the plan is
 * a step further. It is told in the language that the pretend Mac speaks at that moment.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const projects = (): Project[] => [
  { id: "shop", name: word("Магазин", "Shop"), path: "/Users/me/Projects/shop" },
  { id: "video", name: word("Ролики", "Videos"), path: "/Users/me/Projects/video" },
  { id: "blog", name: word("Блог", "Blog"), path: "/Users/me/Projects/blog" },
];

/** What stands ready over the empty field. On the site it can be pressed as well. */
const ready = () => [
  word("Как лучше починить?", "What is the best fix?"),
  word("Напиши тест", "Write a test"),
  word("Что ещё сломается?", "What else will break?"),
];

const question = () => word("Почему корзина теряет товары?", "Why does the cart lose items?");

/** Three answers to each: from Claude, from Codex, from Antigravity. */
const answers = (): [question: string, claude: string, codex: string, antigravity: string][] => [
  [
    question(),
    word(
      "При загрузке `useCart` начинает с пустого списка и сразу сохраняет его поверх настоящего.\n\nМесто: `cart.ts`, строка 18.",
      "On load `useCart` starts with an empty list and saves it right over the real one.\n\nThe place: `cart.ts`, line 18.",
    ),
    word(
      "Нашёл то же место и воспроизвёл тестом: два товара, обновление страницы, ноль.\n\nЧинится одной проверкой: не писать, пока не прочитано.",
      "Found the same place and reproduced it with a test: two items, a reload, zero.\n\nOne check fixes it: do not write before reading.",
    ),
    word(
      "Посмотрел в трёх браузерах. В Safari корзина пустеет всегда, в Chrome через раз. Это гонка, а не потеря данных.\n\nУ гостя то же самое: `session.ts`, строка 12.",
      "Tried three browsers. Safari empties the cart every time, Chrome every other time. It is a race, not lost data.\n\nGuests too: `session.ts`, line 12.",
    ),
  ],
  [
    ready()[0]!,
    word(
      "Ждать чтения: флаг `loaded`, и запись только после него. Пять строк, остальное не трогаем.",
      "Wait for the read: a `loaded` flag, and no saving before it is set. Five lines, the rest stays as it is.",
    ),
    word(
      "Надёжнее совсем убрать запись при загрузке и сохранять только то, что сделал человек. Тогда гонки нет.",
      "It is safer not to save on load at all, only what a person has changed. Then there is no race.",
    ),
    word(
      "Верны оба способа. Второй переживёт и две открытые вкладки, поэтому я за него.",
      "Both would do. The second one also survives two open tabs, so it has my vote.",
    ),
  ],
  [
    ready()[1]!,
    word(
      '```ts\nawait add("кружка");\nawait page.reload();\nexpect(cart).has("кружка");\n```\n\nСейчас падает, после правки пройдёт.',
      '```ts\nawait add("mug");\nawait page.reload();\nexpect(cart).has("mug");\n```\n\nIt fails now and will pass after the fix.',
    ),
    word(
      "Добавил второй: две вкладки, товар кладут в одной, он появляется в другой. Именно он ловит гонку.",
      "Added a second one: two tabs, an item goes into one and shows up in the other. That is the one that catches the race.",
    ),
    word(
      "Прогнал оба по десять раз в Safari и Chrome. Без правки падают, с правкой проходят.",
      "Ran both ten times in Safari and Chrome. They fail without the fix and pass with it.",
    ),
  ],
  [
    ready()[2]!,
    word(
      "Счётчик в шапке берёт число из того же места. После правки он на мгновение покажет ноль, глазом это видно.",
      "The counter in the header reads from the same place. After the fix it will show zero for a moment, long enough to notice.",
    ),
    word(
      "Промокод хранится отдельно и гонки не боится. Проверил тестом.",
      "The promo code is stored separately, so the race does not touch it. I tested that.",
    ),
    word(
      "Письмо о брошенной корзине. Оно уходит и тем, у кого корзина опустела сама: шесть писем за неделю.",
      "The abandoned cart email. It also goes to people whose cart emptied itself: six of them this week.",
    ),
  ],
];

const diff = `--- a/src/cart.ts
+++ b/src/cart.ts
@@ -18,9 +18,10 @@
 export function useCart() {
   const [items, setItems] = useState<Item[]>([]);
-  useEffect(() => save(items), [items]);
+  const [loaded, setLoaded] = useState(false);
+  useEffect(() => { if (loaded) save(items); }, [items, loaded]);`;

/** How far the story has got. */
export type Moment = "begun" | "asked" | "waits" | "allowed" | "handed";

function accounts(): Account[] {
  const claude = claudeOwn();
  const used = (one: Account, five: number, week: number): Account => ({
    ...one,
    limits: one.limits.map((limit, place) => ({ ...limit, used: place === 0 ? five : week })),
  });
  // The first number of the first, the third and the fourth stands also in the length of the necks (src/stands.ts).
  return [claude, { ...claudeWork(), signInEnds: later(40 * DAY) }, used(codexOwn(), 34, 22), used(antigravityOwn(), 12, 8)];
}

function cart(core: MockCore, moment: Moment) {
  const [claude, , codex, antigravity] = core.state.accounts as [Account, Account, Account, Account];
  const one = chat("cart", word("Корзина теряет товары", "The cart loses items"), [claude, codex, antigravity], {
    projectId: "shop",
    updatedAt: earlier(MINUTE),
    outcome: "done",
  });
  const [a, b, c] = one.members as [Member, Member, Member];
  for (const member of one.members) member.mode = "auto";
  const relay = (what: "check" | "fix", round: number): EventBody => ({
    kind: "relay",
    what,
    text: what,
    to: [what === "check" ? b.id : a.id],
    of: [what === "check" ? a.id : b.id],
    round,
    rounds: 3,
  });
  const scribe = new Scribe(Date.now() - 13 * MINUTE);
  const done = () => {
    core.events.push(...scribe.events);
    core.state.chats.push(one);
  };

  if (moment === "begun") {
    scribe.ask(one, question());
    for (const member of one.members) member.state = "working";
    return done();
  }

  const [first, ...more] = answers();
  scribe
    .ask(one, first![0])
    .tool(a, "Чтение", "src/cart.ts")
    .tool(a, "Поиск", "useCart", "src/cart.ts:18")
    .tool(b, "Чтение", "src/cart.ts")
    .tool(b, "Команда", "pnpm test cart", "1 failed", true)
    .tool(c, "Чтение", "src/session.ts")
    .tool(c, "Команда", "pnpm e2e cart", "3 browsers")
    .answer(c, first![3])
    .end(c)
    .answer(b, first![2])
    .end(b)
    .answer(a, first![1])
    .end(a);

  if (moment === "asked") {
    for (const [words, ...said] of more) {
      scribe.ask(one, words);
      one.members.forEach((member, place) => scribe.answer(member, said[place]!).end(member));
    }
    return done();
  }

  one.check = { by: b.id, rounds: 3 };
  scribe
    .ask(one, word("Claude, чини. Codex проверит.", "Claude, fix it. Codex will review."), [a])
    .tool(a, "Правка", "src/cart.ts", diff)
    .tool(a, "Команда", "pnpm test cart", "4 passed (4)")
    .answer(
      a,
      word(
        "Готово: запись ждёт, пока корзина прочитана. Тест на обновление страницы проходит.",
        "Done: saving waits until the cart has been read. The reload test passes.",
      ),
    )
    .end(a)
    .add(one.id, relay("check", 1), a.id)
    .tool(b, "Команда", "git diff", diff)
    .tool(b, "Команда", "pnpm test", "61 passed (61)")
    .answer(
      b,
      word(
        "Доработать\n\nОбновление починено. Но у гостя корзина всё ещё живёт до закрытия вкладки: `session.ts`, строка 12.",
        "Changes requested\n\nReloading is fixed. But a guest still loses the cart when the tab closes: `session.ts`, line 12.",
      ),
    )
    .end(b)
    .add(one.id, relay("fix", 1), b.id)
    .tool(a, "Правка", "src/session.ts", diff)
    .tool(a, "Команда", "pnpm test", "62 passed (62)")
    .answer(a, word("Исправил: корзина гостя хранится 30 дней.", "Fixed: a guest’s cart is kept for 30 days."))
    .end(a)
    .add(one.id, relay("check", 2), a.id)
    .tool(b, "Команда", "git diff", diff)
    .tool(b, "Команда", "pnpm test", "62 passed (62)")
    .answer(
      b,
      word(
        "Принято\n\nПоложил два товара, закрыл вкладку, открыл снова: оба на месте.",
        "Approved\n\nPut in two items, closed the tab, opened it again: both are still there.",
      ),
    )
    .end(b);

  const push = `${a.id}:push`;
  scribe
    .ask(one, word("Выкладывай.", "Ship it."), [a])
    .tool(a, "Команда", "pnpm test", "62 passed (62)")
    .tool(a, "Команда", "pnpm build", "built in 1.9s")
    .tool(a, "Команда", "git add src tests", "2 files")
    .tool(a, "Команда", 'git commit -m "Keep the cart"', "[main 4f1c2ab] Keep the cart")
    .add(
      one.id,
      { kind: "ask", id: push, tool: word("Команда", "Command"), title: "git push origin main", detail: "git push origin main" },
      a.id,
    );
  if (moment === "waits") {
    a.state = "waiting";
    return done();
  }
  scribe
    .add(one.id, { kind: "ask_done", id: push, allowed: true }, a.id)
    .tool(a, "Команда", "git push origin main", "4f1c2ab  main -> main")
    .answer(a, word("Выложено. Через минуту корзина починится у всех.", "Shipped. In a minute the cart is fixed for everyone."))
    .end(a);
  done();
}

/** What was begun in terminals. The first one goes on here. */
const talks = (): Talk[] => {
  const talk = (id: string, title: string, folder: string, ago: number, more: Partial<Talk> = {}): Talk => ({
    provider: "claude",
    accountId: "claude/own",
    id,
    title,
    folder: `/Users/me/Projects/${folder}`,
    at: earlier(ago),
    said: [title, word("Готово.", "Done.")],
    ...more,
  });
  const codex = { provider: "codex", accountId: "codex/own" } as const;
  return [
    talk("export", word("Выгрузка заказов", "Order export"), "shop", 6 * MINUTE, { live: "idle" }),
    talk("search", word("Почему тормозит поиск", "Why the search is slow"), "shop", 3 * HOUR, codex),
    talk("links", word("Цвет ссылок в подвале", "Color of the footer links"), "blog", 5 * HOUR, {
      provider: "antigravity",
      accountId: "antigravity/own",
    }),
    talk("photos", word("Сжать фото товаров", "Compress product photos"), "shop/photos", 21 * HOUR, { accountId: claudeWork().id }),
    talk("names", word("Названия для трёх выпусков", "Titles for three episodes"), "video", 23 * HOUR, codex),
    talk("letters", word("Письмо о переносе сроков", "Email about the new date"), "blog", 26 * HOUR),
  ];
};

/** The first one, after Codex has taken it over from Claude. */
function handed(core: MockCore) {
  const codex = core.state.accounts[2]!;
  const [claude] = chat("export", "", [core.state.accounts[0]!]).members as [Member];
  const one = chat("export", word("Выгрузка заказов", "Order export"), [codex], {
    projectId: "shop",
    outcome: "done",
    former: [{ id: claude.id, provider: claude.provider, accountName: claude.accountName }],
  });
  const [next] = one.members as [Member];
  next.mode = "auto";
  const before = new Scribe(Date.now() - 9 * MINUTE)
    .ask(one, word("Сделай выгрузку заказов в таблицу", "Export the orders to a spreadsheet"), [claude])
    .answer(
      claude,
      word(
        "Готово: кнопка и файл за любой месяц. Возвратов в нём пока нет, их надо добавить.",
        "Done: a button, and a file for any month. Refunds are not in it yet, they have to be added.",
      ),
    )
    .end(claude);
  const now = new Scribe(Date.now() - 2 * MINUTE)
    .ask(one, word("Codex, добавь возвраты. Я уже в дороге.", "Codex, add the refunds. I am on the road already."))
    .tool(next, "Правка", "src/export.ts", diff)
    .tool(next, "Команда", "pnpm test export", "9 passed (9)")
    .answer(
      next,
      word(
        "Прочёл весь разговор и правки. Возвраты теперь в файле, тест проходит.",
        "Read the whole conversation and the edits. The refunds are in the file now, the test passes.",
      ),
    )
    .end(next);
  const events = [...before.events, ...now.events];
  core.events.push(...events.map((event, place) => ({ ...event, seq: core.events.length + place + 1 })));
  core.state.chats.push(one);
}

/** The chats around it, for the list and for the board. */
function others(core: MockCore) {
  const [claude, work, codex, antigravity] = core.state.accounts as [Account, Account, Account, Account];
  const add = (id: string, title: string, projectId: string, members: Account[], more: Partial<Chat> = {}) => {
    const one = chat(id, title, members, { projectId, outcome: "done", ...more });
    core.state.chats.push(one);
    return one;
  };
  const busy = (one: Chat, state: Member["state"], ...places: number[]) =>
    places.forEach((place) => (one.members[place]!.state = state));
  const pay = word("Оплата с телефона", "Paying from a phone");
  busy(add("pay", pay, "shop", [claude, codex], { updatedAt: earlier(4 * MINUTE) }), "working", 0);
  const covers = word("Обложки к трём выпускам", "Covers for three episodes");
  busy(add("covers", covers, "video", [antigravity], { updatedAt: earlier(9 * MINUTE) }), "working", 0);
  busy(add("mail", word("Письмо о заказе", "Order email"), "shop", [codex], { updatedAt: earlier(26 * MINUTE) }), "waiting", 0);
  const subtitles = word("Субтитры к выпуску 12", "Subtitles for episode 12");
  add("subs", subtitles, "video", [claude, antigravity], { updatedAt: earlier(HOUR), unread: true });
  const slow = word("Главная грузится 4 секунды", "Home page takes 4 seconds");
  add("fast", slow, "shop", [claude, codex, antigravity], { updatedAt: earlier(2 * HOUR), unread: true });
  add("size", word("Фильтр по размеру", "Filter by size"), "shop", [claude, codex], { updatedAt: earlier(3 * HOUR) });
  add("post", word("Статья про доставку", "Article about delivery"), "blog", [work], { updatedAt: earlier(7 * HOUR) });
  add("sound", word("Выровнять громкость", "Even out the volume"), "video", [codex], { updatedAt: earlier(26 * HOUR) });
}

/** The overview of the shop. `ahead` is the step that the story has brought. */
const overview = (ahead: boolean): Digest => {
  const step = (text: string, done = true) => ({ text, done });
  const item = (id: string, text: string, more = {}) => ({ id, text, done: false, ...more });
  return {
    at: earlier((ahead ? 0 : 12) * MINUTE),
    lately: [
      ...(ahead
        ? [{ text: word("Корзина больше не пустеет, правка выложена", "The cart keeps its items, the fix is live"), chat: "cart" }]
        : []),
      { text: word("Фильтр по размеру готов и проверен", "The size filter is ready and reviewed"), chat: "size" },
      {
        text: word("Главная открывается за 1,3 секунды вместо четырёх", "The home page opens in 1.3 seconds instead of four"),
        chat: "fast",
      },
      ...(ahead
        ? []
        : [
            {
              text: word("Корзина пустеет после обновления страницы, причина найдена", "The cart empties after a reload, the reason is found"),
              chat: "cart",
            },
          ]),
    ],
    plan: {
      title: word("Магазин к Новому году", "The shop by New Year"),
      percent: ahead ? 75 : 62,
      steps: [
        step(word("Фильтр по размеру", "Filter by size")),
        step(word("Фото товаров в трёх размерах", "Product photos in three sizes")),
        step(word("Главная быстрее двух секунд", "Home page in under two seconds")),
        step(word("Проверка на старых телефонах", "Check on old phones")),
        step(word("Подарочная упаковка", "Gift wrapping")),
        step(word("Корзина переживает обновление", "The cart survives a reload"), ahead),
        step(word("Оплата с телефона", "Paying from a phone"), false),
        step(word("Письмо о заказе", "Order email"), false),
      ],
    },
    next: [
      item("next-1", word("Ответить Codex, какой текст оставить в письме", "Tell Codex which text the email keeps"), { chat: "mail" }),
      item("next-2", word("Заплатить с телефона, пока магазин пустой", "Pay from a phone while the shop is empty"), { byHand: true }),
    ],
    remember: [
      item("remember-1", word("Ключ оплаты меняется 1 января", "The payment key changes on January 1")),
      item("remember-2", word("Домен оплачен до марта", "The domain is paid until March")),
    ],
  };
};

const task = (number: number, title: string, label: string): Task => ({
  kind: "issue",
  number,
  title,
  url: `https://github.com/example/shop/issues/${number}`,
  repository: "example/shop",
  projectId: "shop",
  labels: [label],
  assignees: [],
  mine: true,
  updatedAt: earlier(DAY),
  with: [],
  stands: [],
  trees: [],
  chats: [],
  notes: [],
});

/** `ahead`: the overview knows already what has just happened. */
export function tell(core: MockCore, moment: Moment, ahead = false) {
  core.state.accounts = accounts();
  core.state.projects = projects();
  core.state.chats = [];
  core.events = [];
  core.devices = [device("mac", "Mac", { createdAt: earlier(20 * DAY) }), device("iphone", "iPhone")];
  core.state.settings = { theme: "dark", bubbles: ready() };
  others(core);
  cart(core, moment === "handed" ? "allowed" : moment);
  if (moment === "handed") {
    core.terminals.put(...talks());
    handed(core);
    core.state.settings.bubbles = [];
  }
  const { above } = core;
  above.put("shop", overview(ahead));
  above.tasks.shop = {
    at: earlier(MINUTE),
    boards: [],
    tasks: [
      task(41, word("Возврат денег без звонка", "Refunds without a phone call"), word("оплата", "payment")),
      task(38, word("Тёмная тема", "Dark theme"), word("вид", "look")),
      task(36, word("Страница товара на английском", "Product page in German"), word("тексты", "texts")),
    ],
  };
  above.spent = [
    ...someSpent("claude/own", 71, 42),
    ...someSpent(claudeWork().id, 93, 81),
    ...someSpent("codex/own", 34, 22),
    ...someSpent("antigravity/own", 12, 8),
  ];
}
