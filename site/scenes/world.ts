import type { Account, Chat, Digest, EventBody, Member, Project, Task } from "../../web/src/api/types.ts";
import { device, type MockCore } from "../../web/tests/mock/core.ts";
import { someSpent } from "../../web/tests/mock/from-above.ts";
import type { Talk } from "../../web/tests/mock/terminals.ts";
import { antigravityOwn, chat, claudeOwn, claudeWork, codexOwn, earlier, later, Scribe } from "../../web/tests/mock/world.ts";

/**
 * One small story for all scenes: a cart loses what was put into it. Three look for the reason, one repairs it, another
 * one checks, `git push` waits for a yes from the phone, what was begun in a terminal goes on there as well, and the plan is
 * a step further.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const projects: Project[] = [
  { id: "shop", name: "Магазин", path: "/Users/me/Projects/shop" },
  { id: "video", name: "Ролики", path: "/Users/me/Projects/video" },
  { id: "blog", name: "Блог", path: "/Users/me/Projects/blog" },
];

/** What stands ready over the empty field. On the site it can be pressed as well. */
const ready = ["Как лучше починить?", "Напиши тест", "Что ещё сломается?"];

const question = "Почему корзина теряет товары?";

/** Three answers to each: from Claude, from Codex, from Antigravity. */
const answers: [question: string, claude: string, codex: string, antigravity: string][] = [
  [
    question,
    "При загрузке `useCart` начинает с пустого списка и сразу сохраняет его поверх настоящего.\n\nМесто: `cart.ts`, строка 18.",
    "Нашёл то же место и воспроизвёл тестом: два товара, обновление страницы, ноль.\n\nЧинится одной проверкой: не писать, пока не прочитано.",
    "Посмотрел в трёх браузерах. В Safari корзина пустеет всегда, в Chrome через раз. Это гонка, а не потеря данных.\n\nУ гостя то же самое: `session.ts`, строка 12.",
  ],
  [
    ready[0]!,
    "Ждать чтения: флаг `loaded`, и запись только после него. Пять строк, остальное не трогаем.",
    "Надёжнее совсем убрать запись при загрузке и сохранять только то, что сделал человек. Тогда гонки нет.",
    "Верны оба способа. Второй переживёт и две открытые вкладки, поэтому я за него.",
  ],
  [
    ready[1]!,
    '```ts\nawait add("кружка");\nawait page.reload();\nexpect(cart).has("кружка");\n```\n\nСейчас падает, после правки пройдёт.',
    "Добавил второй: две вкладки, товар кладут в одной, он появляется в другой. Именно он ловит гонку.",
    "Прогнал оба по десять раз в Safari и Chrome. Без правки падают, с правкой проходят.",
  ],
  [
    ready[2]!,
    "Счётчик в шапке берёт число из того же места. После правки он на мгновение покажет ноль, глазом это видно.",
    "Промокод хранится отдельно и гонки не боится. Проверил тестом.",
    "Письмо о брошенной корзине. Оно уходит и тем, у кого корзина опустела сама: шесть писем за неделю.",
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
  // The first number of the first, the third and the fourth stands also in the length of the bars (src/bars.ts).
  return [claude, { ...claudeWork(), signInEnds: later(40 * DAY) }, used(codexOwn(), 34, 22), used(antigravityOwn(), 12, 8)];
}

function cart(core: MockCore, moment: Moment) {
  const [claude, , codex, antigravity] = core.state.accounts as [Account, Account, Account, Account];
  const one = chat("cart", "Корзина теряет товары", [claude, codex, antigravity], {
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
    scribe.ask(one, question);
    for (const member of one.members) member.state = "working";
    return done();
  }

  const [first, ...more] = answers;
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
    .ask(one, "Claude, чини. Codex проверит.", [a])
    .tool(a, "Правка", "src/cart.ts", diff)
    .tool(a, "Команда", "pnpm test cart", "4 passed (4)")
    .answer(a, "Готово: запись ждёт, пока корзина прочитана. Тест на обновление страницы проходит.")
    .end(a)
    .add(one.id, relay("check", 1), a.id)
    .tool(b, "Команда", "git diff", diff)
    .tool(b, "Команда", "pnpm test", "61 passed (61)")
    .answer(b, "Доработать\n\nОбновление починено. Но у гостя корзина всё ещё живёт до закрытия вкладки: `session.ts`, строка 12.")
    .end(b)
    .add(one.id, relay("fix", 1), b.id)
    .tool(a, "Правка", "src/session.ts", diff)
    .tool(a, "Команда", "pnpm test", "62 passed (62)")
    .answer(a, "Исправил: корзина гостя хранится 30 дней.")
    .end(a)
    .add(one.id, relay("check", 2), a.id)
    .tool(b, "Команда", "git diff", diff)
    .tool(b, "Команда", "pnpm test", "62 passed (62)")
    .answer(b, "Принято\n\nПоложил два товара, закрыл вкладку, открыл снова: оба на месте.")
    .end(b);

  const push = `${a.id}:push`;
  scribe
    .ask(one, "Выкладывай.", [a])
    .tool(a, "Команда", "pnpm test", "62 passed (62)")
    .tool(a, "Команда", "pnpm build", "built in 1.9s")
    .tool(a, "Команда", "git add src tests", "2 files")
    .tool(a, "Команда", 'git commit -m "Keep the cart"', "[main 4f1c2ab] Keep the cart")
    .add(one.id, { kind: "ask", id: push, tool: "Команда", title: "git push origin main", detail: "git push origin main" }, a.id);
  if (moment === "waits") {
    a.state = "waiting";
    return done();
  }
  scribe
    .add(one.id, { kind: "ask_done", id: push, allowed: true }, a.id)
    .tool(a, "Команда", "git push origin main", "4f1c2ab  main -> main")
    .answer(a, "Выложено. Через минуту корзина починится у всех.")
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
    said: [title, "Готово."],
    ...more,
  });
  const codex = { provider: "codex", accountId: "codex/own" } as const;
  return [
    talk("export", "Выгрузка заказов", "shop", 6 * MINUTE, { live: "idle" }),
    talk("search", "Почему тормозит поиск", "shop", 3 * HOUR, codex),
    talk("links", "Цвет ссылок в подвале", "blog", 5 * HOUR, { provider: "antigravity", accountId: "antigravity/own" }),
    talk("photos", "Сжать фото товаров", "shop/photos", 21 * HOUR, { accountId: "claude/Работа" }),
    talk("names", "Названия для трёх выпусков", "video", 23 * HOUR, codex),
    talk("letters", "Письмо о переносе сроков", "blog", 26 * HOUR),
  ];
};

/** The first one, after Codex has taken it over from Claude. */
function handed(core: MockCore) {
  const codex = core.state.accounts[2]!;
  const [claude] = chat("export", "", [core.state.accounts[0]!]).members as [Member];
  const one = chat("export", "Выгрузка заказов", [codex], {
    projectId: "shop",
    outcome: "done",
    former: [{ id: claude.id, provider: claude.provider, accountName: claude.accountName }],
  });
  const [next] = one.members as [Member];
  next.mode = "auto";
  const before = new Scribe(Date.now() - 9 * MINUTE)
    .ask(one, "Сделай выгрузку заказов в таблицу", [claude])
    .answer(claude, "Готово: кнопка и файл за любой месяц. Возвратов в нём пока нет, их надо добавить.")
    .end(claude);
  const now = new Scribe(Date.now() - 2 * MINUTE)
    .ask(one, "Codex, добавь возвраты. Я уже в дороге.")
    .tool(next, "Правка", "src/export.ts", diff)
    .tool(next, "Команда", "pnpm test export", "9 passed (9)")
    .answer(next, "Прочёл весь разговор и правки. Возвраты теперь в файле, тест проходит.")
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
  busy(add("pay", "Оплата с телефона", "shop", [claude, codex], { updatedAt: earlier(4 * MINUTE) }), "working", 0);
  busy(add("covers", "Обложки к трём выпускам", "video", [antigravity], { updatedAt: earlier(9 * MINUTE) }), "working", 0);
  busy(add("mail", "Письмо о заказе", "shop", [codex], { updatedAt: earlier(26 * MINUTE) }), "waiting", 0);
  add("subs", "Субтитры к выпуску 12", "video", [claude, antigravity], { updatedAt: earlier(HOUR), unread: true });
  add("fast", "Главная грузится 4 секунды", "shop", [claude, codex, antigravity], { updatedAt: earlier(2 * HOUR), unread: true });
  add("size", "Фильтр по размеру", "shop", [claude, codex], { updatedAt: earlier(3 * HOUR) });
  add("post", "Статья про доставку", "blog", [work], { updatedAt: earlier(7 * HOUR) });
  add("sound", "Выровнять громкость", "video", [codex], { updatedAt: earlier(26 * HOUR) });
}

/** The overview of the shop. `ahead` is the step that the story has brought. */
const overview = (ahead: boolean): Digest => {
  const step = (text: string, done = true) => ({ text, done });
  const item = (id: string, text: string, more = {}) => ({ id, text, done: false, ...more });
  return {
    at: earlier((ahead ? 0 : 12) * MINUTE),
    lately: [
      ...(ahead ? [{ text: "Корзина больше не пустеет, правка выложена", chat: "cart" }] : []),
      { text: "Фильтр по размеру готов и проверен", chat: "size" },
      { text: "Главная открывается за 1,3 секунды вместо четырёх", chat: "fast" },
      ...(ahead ? [] : [{ text: "Корзина пустеет после обновления страницы, причина найдена", chat: "cart" }]),
    ],
    plan: {
      title: "Магазин к Новому году",
      percent: ahead ? 75 : 62,
      steps: [
        step("Фильтр по размеру"),
        step("Фото товаров в трёх размерах"),
        step("Главная быстрее двух секунд"),
        step("Проверка на старых телефонах"),
        step("Подарочная упаковка"),
        step("Корзина переживает обновление", ahead),
        step("Оплата с телефона", false),
        step("Письмо о заказе", false),
      ],
    },
    next: [
      item("next-1", "Ответить Codex, какой текст оставить в письме", { chat: "mail" }),
      item("next-2", "Заплатить с телефона, пока магазин пустой", { byHand: true }),
    ],
    remember: [item("remember-1", "Ключ оплаты меняется 1 января"), item("remember-2", "Домен оплачен до марта")],
  };
};

const task = (number: number, title: string, label: string): Task => ({
  kind: "issue",
  number,
  title,
  url: `https://github.com/example/shop/issues/${number}`,
  labels: [label],
  assignees: [],
  updatedAt: earlier(DAY),
  with: [],
  trees: [],
  chats: [],
  notes: [],
});

/** `ahead`: the overview knows already what has just happened. */
export function tell(core: MockCore, moment: Moment, ahead = false) {
  core.state.accounts = accounts();
  core.state.projects = structuredClone(projects);
  core.state.chats = [];
  core.events = [];
  core.devices = [device("mac", "Mac", { createdAt: earlier(20 * DAY) }), device("iphone", "iPhone")];
  core.state.settings = { theme: "dark", bubbles: ready };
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
    tasks: [
      task(41, "Возврат денег без звонка", "оплата"),
      task(38, "Тёмная тема", "вид"),
      task(36, "Страница товара на английском", "тексты"),
    ],
  };
  above.spent = [
    ...someSpent("claude/own", 71, 42),
    ...someSpent("claude/Работа", 93, 81),
    ...someSpent("codex/own", 34, 22),
    ...someSpent("antigravity/own", 12, 8),
  ];
}
