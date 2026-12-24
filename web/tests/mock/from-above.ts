import type { Digest, Item, Note, Spent, Task, Tree } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { earlier } from "./world.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const item = (id: string, text: string, more: Partial<Item> = {}): Item => ({ id, text, done: false, ...more });

/** An overview as a model writes it: some lines have come from a chat, one the person has written. */
export const someDigest = (more: Partial<Digest> = {}): Digest => ({
  at: earlier(12 * MINUTE),
  lately: [
    { text: "Подложка вкладки в Safari стоит на месте, снимки обеих тем готовы", chat: "safari" },
    { text: "Первым стоит самый заполненный аккаунт, на живых данных это ещё не проверено", chat: "order" },
    { text: "Со старой доски перенесены 14 задач", chat: "old" },
    { text: "В ветке main три новых коммита, последний про порядок лимитов" },
  ],
  plan: {
    title: "Выпуск 0.3: телефон",
    percent: 62,
    steps: [
      { text: "Страница открывается через Tailscale", done: true },
      { text: "Вход по лицу", done: true },
      { text: "Новости приходят на телефон", done: true },
      { text: "Значок на экране «Домой»", done: true },
      { text: "Проверка на iPad", done: true },
      { text: "Подпись и упаковка приложения", done: false },
      { text: "Тексты для страницы загрузки", done: false },
      { text: "Выложить и обновить свою копию", done: false },
    ],
  },
  next: [
    item("next-1", "Разрешить Codex запустить сервер, без этого порядок не проверить", { chat: "order" }),
    item("next-2", "Решить, оставляем ли анимацию вкладок: вариант Codex лежит рядом", { chat: "safari" }),
    item("next-3", "Сверить палитры с новым значком"),
    item("next-4", "Позвать двух дизайнеров на пробу", { byHand: true }),
  ],
  remember: [
    item("remember-1", "Номер версии меняется в двух местах"),
    item("remember-2", "Вход подписки «Работа» заканчивается через пять дней"),
    item("remember-3", "Спросить про домен", { byHand: true }),
  ],
  ...more,
});

const home = "/Users/me/Projects/gorynych";

export const someTrees = (): Tree[] => [
  {
    path: home,
    branch: "main",
    main: true,
    changed: 3,
    ahead: 2,
    behind: 0,
    subject: "Самый заполненный аккаунт стоит первым",
    at: earlier(50 * MINUTE),
  },
  {
    path: `${home}-trees/limits-tabs`,
    branch: "limits-tabs",
    main: false,
    changed: 0,
    ahead: 4,
    behind: 1,
    subject: "Подложку держит сама вкладка",
    at: earlier(3 * HOUR),
  },
  {
    path: `${home}-trees/ipad-turn`,
    branch: "ipad-turn",
    main: false,
    changed: 12,
    subject: "Поворот iPad не дёргает страницу",
    at: earlier(2 * DAY),
  },
  { path: "/Users/me/old/gorynych-try", branch: "try-svelte", main: false, changed: 0, subject: "", gone: true },
];

const task = (kind: Task["kind"], number: number, title: string, more: Partial<Task> = {}): Task => ({
  kind,
  number,
  title,
  url: `https://github.com/example/gorynych/${kind === "issue" ? "issues" : "pull"}/${number}`,
  labels: [],
  assignees: [],
  updatedAt: earlier(DAY),
  with: [],
  trees: [],
  chats: [],
  notes: [],
  ...more,
});

const call = { path: "/Users/me/Notes/Созвоны/2026-12-22 Созвон со студией.md", name: "2026-12-22 Созвон со студией" };

export const someTasks = (): Task[] => [
  task("pull", 31, "Подложку держит сама вкладка", {
    branch: "limits-tabs",
    review: "APPROVED",
    checks: "good",
    with: [18],
    trees: [`${home}-trees/limits-tabs`],
    chats: ["safari"],
    updatedAt: earlier(3 * HOUR),
  }),
  task("pull", 29, "Самый заполненный аккаунт стоит первым", {
    branch: "limits-order",
    review: "REVIEW_REQUIRED",
    checks: "bad",
    chats: ["order"],
    updatedAt: earlier(5 * HOUR),
  }),
  task("pull", 27, "Доска вместо старого оркестратора", {
    branch: "board",
    draft: true,
    checks: "going",
    updatedAt: earlier(2 * DAY),
  }),
  task("issue", 18, "Подложка вкладки растягивается в Safari", {
    labels: ["ошибка", "safari"],
    with: [31],
    chats: ["safari"],
    updatedAt: earlier(4 * HOUR),
  }),
  task("issue", 24, "Страница дёргается при повороте iPad", {
    labels: ["ошибка", "ipad"],
    trees: [`${home}-trees/ipad-turn`],
    updatedAt: earlier(2 * DAY),
  }),
  task("issue", 22, "Подсказки клавиш плохо видно в светлой теме", { labels: ["вид"], updatedAt: earlier(3 * DAY) }),
  task("issue", 12, "Собрать тексты для первой страницы", { notes: [call], updatedAt: earlier(6 * DAY) }),
  task("issue", 9, "Экспорт переписки в Markdown", { labels: ["идея"], updatedAt: earlier(11 * DAY) }),
];

export const someNotes = (): Note[] => [
  {
    ...call,
    changed: earlier(2 * DAY),
    text: "Договорились: первая страница показывает настоящий экран, а не метафору. Тексты к пятнице, снимки в обеих темах.",
    marks: [],
  },
  {
    path: "/Users/me/Notes/Идеи/Доска.md",
    name: "Доска",
    changed: earlier(3 * DAY),
    text: "Карточка сама находит колонку. Руками только «Очередь» и «Готово».",
    marks: [],
  },
  {
    path: "/Users/me/Notes/Созвоны/2026-12-15 Созвон со студией.md",
    name: "2026-12-15 Созвон со студией",
    changed: earlier(9 * DAY),
    text: "Показать, как несколько агентов отвечают на один вопрос. Без слова «оркестратор».",
    marks: [],
  },
  {
    path: "/Users/me/Notes/Идеи/Чего не хватает на телефоне.md",
    name: "Чего не хватает на телефоне",
    changed: earlier(12 * DAY),
    text: "Разрешить команду одним нажатием, надиктовать ответ, увидеть, что всё закончилось.",
    marks: [],
  },
];

/**
 * A month of work with one subscription: three windows of five hours a day that are filled more or less, a week that fills
 * slowly, and nights in which the Mac sleeps. The last points are what the subscription tells now.
 */
export function someSpent(accountId: string, five: number, week: number): Spent[] {
  const hour = 3600;
  const now = Math.floor(Date.now() / 1000);
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime() / 1000;
  const short: Spent["points"] = [];
  const long: Spent["points"] = [];
  // Always the same month, so that two pictures of it can be compared.
  const heights = [38, 72, 55, 93, 61, 24, 80, 47, 96, 66, 31, 58, 88, 42, 74];
  let spent = 0;
  for (let day = 31; day >= 0; day -= 1) {
    if (day % 7 === 3) spent = 0;
    for (let part = 0; part < 3; part += 1) {
      const begins = today - day * 24 * hour + (9 + part * 5) * hour;
      const height = heights[(day * 3 + part) % heights.length]!;
      for (let step = 0; step <= 10; step += 1) {
        const at = begins + step * 0.48 * hour;
        // At any time of the day the last hour belongs to what the subscription tells now.
        if (at >= now - hour) break;
        short.push([at, Math.round((height * step) / 10)]);
        long.push([at, Math.round(spent + (height * step) / 230)]);
      }
      spent += height / 23;
    }
  }
  return [
    { accountId, key: "five_hour", points: [...short, [now, five]] },
    { accountId, key: "seven_day", points: [...long, [now, week]] },
  ];
}

/** The first project as it looks after a week of work: an overview, working copies, tasks and notes. */
export function fromAbove(core: MockCore) {
  const { above } = core;
  above.put("gorynych", someDigest());
  above.trees.gorynych = someTrees();
  above.tasks.gorynych = { at: earlier(MINUTE), tasks: someTasks() };
  above.notes.gorynych = someNotes();
  above.spent = [...someSpent("claude/own", 71, 42), ...someSpent("claude/Работа", 93, 81), ...someSpent("codex/own", 34, 12)];
  core.state.projects.find(({ id }) => id === "gorynych")!.sources = ["/Users/me/Notes"];
}
