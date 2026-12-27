import type { Board, Digest, Item, Note, Spent, Stand, Task, TaskText, TeamBoard, TeamCard, Tree } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { numberOf, somePast } from "./history.ts";
import { word } from "./language.ts";
import { chat, claudeOwn, codexOwn, earlier } from "./world.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const item = (id: string, text: string, more: Partial<Item> = {}): Item => ({ id, text, done: false, ...more });

/** An overview as a model writes it: some lines have come from a chat, one the person has written. */
export const someDigest = (more: Partial<Digest> = {}): Digest => ({
  at: earlier(12 * MINUTE),
  lately: [
    { text: word("Подложка вкладки в Safari стоит на месте, снимки обеих тем готовы", "The tab highlight stays in place in Safari, screenshots of both themes are ready"), chat: "safari" },
    { text: word("Первым стоит самый заполненный аккаунт, на живых данных это ещё не проверено", "The fullest account comes first, not checked with live data yet"), chat: "order" },
    { text: word("Со старой доски перенесены 14 задач", "14 tasks were moved over from the old board"), chat: "old" },
    { text: word("В ветке main три новых коммита, последний про порядок лимитов", "Three new commits on main, the last one about the order of limits") },
  ],
  plan: {
    title: word("Выпуск 0.3: телефон", "Release 0.3: the phone"),
    percent: 62,
    steps: [
      { text: word("Страница открывается через Tailscale", "The page opens through Tailscale"), done: true },
      { text: word("Вход по лицу", "Sign-in with Face ID"), done: true },
      { text: word("Новости приходят на телефон", "Notifications reach the phone"), done: true },
      { text: word("Значок на экране «Домой»", "An icon on the Home Screen"), done: true },
      { text: word("Проверка на iPad", "Check on an iPad"), done: true },
      { text: word("Подпись и упаковка приложения", "Sign and package the app"), done: false },
      { text: word("Тексты для страницы загрузки", "Texts for the download page"), done: false },
      { text: word("Выложить и обновить свою копию", "Release it and update our own copy"), done: false },
    ],
  },
  next: [
    item("next-1", word("Разрешить Codex запустить сервер, без этого порядок не проверить", "Let Codex start the server, the order cannot be checked without it"), { chat: "order" }),
    item("next-2", word("Решить, оставляем ли анимацию вкладок: вариант Codex лежит рядом", "Decide whether the tabs keep their animation: Codex’s version is ready"), { chat: "safari" }),
    item("next-3", word("Сверить палитры с новым значком", "Compare the palettes with the new icon")),
    item("next-4", word("Позвать двух дизайнеров на пробу", "Ask two designers to try it"), { byHand: true }),
  ],
  remember: [
    item("remember-1", word("Номер версии меняется в двух местах", "The version number changes in two places")),
    item("remember-2", word("Вход подписки «Работа» заканчивается через пять дней", "The “Work” sign-in expires in five days")),
    item("remember-3", word("Спросить про домен", "Ask about the domain"), { byHand: true }),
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
    head: numberOf("order"),
    subject: word("Самый заполненный аккаунт стоит первым", "The fullest account comes first"),
    at: earlier(50 * MINUTE),
  },
  {
    path: `${home}-trees/limits-tabs`,
    branch: "limits-tabs",
    main: false,
    changed: 0,
    ahead: 4,
    behind: 1,
    head: numberOf("carries"),
    subject: word("Подложку держит сама вкладка", "The tab itself carries the highlight"),
    at: earlier(3 * HOUR),
  },
  {
    path: `${home}-trees/ipad-turn`,
    branch: "ipad-turn",
    main: false,
    changed: 12,
    head: numberOf("turn"),
    subject: word("Поворот iPad не дёргает страницу", "The page does not jump when the iPad rotates"),
    at: earlier(2 * DAY),
  },
  { path: "/Users/me/old/gorynych-try", branch: "try-svelte", main: false, changed: 0, subject: "", gone: true },
];

const task = (kind: Task["kind"], number: number, title: string, more: Partial<Task> = {}): Task => ({
  kind,
  number,
  title,
  url: `https://github.com/example/gorynych/${kind === "issue" ? "issues" : "pull"}/${number}`,
  repository: "example/gorynych",
  projectId: "gorynych",
  labels: [],
  assignees: [],
  updatedAt: earlier(DAY),
  with: [],
  stands: [],
  trees: [],
  chats: [],
  notes: [],
  ...more,
});

const call = () => ({
  path: word("/Users/me/Notes/Созвоны/2026-12-22 Созвон со студией.md", "/Users/me/Notes/Calls/2026-12-22 Call with the studio.md"),
  name: word("2026-12-22 Созвон со студией", "2026-12-22 Call with the studio"),
});

export const someTasks = (): Task[] => [
  task("pull", 31, word("Подложку держит сама вкладка", "The tab itself carries the highlight"), {
    branch: "limits-tabs",
    review: "APPROVED",
    checks: "good",
    with: [18],
    trees: [`${home}-trees/limits-tabs`],
    chats: ["safari"],
    updatedAt: earlier(3 * HOUR),
  }),
  task("pull", 29, word("Самый заполненный аккаунт стоит первым", "The fullest account comes first"), {
    branch: "limits-order",
    review: "REVIEW_REQUIRED",
    checks: "bad",
    chats: ["order"],
    updatedAt: earlier(5 * HOUR),
  }),
  task("pull", 27, word("Доска вместо старого оркестратора", "A board in place of the old orchestrator"), {
    branch: "board",
    draft: true,
    checks: "going",
    updatedAt: earlier(2 * DAY),
  }),
  task("issue", 18, word("Подложка вкладки растягивается в Safari", "Tab highlight stretches in Safari"), {
    labels: [word("ошибка", "bug"), "safari"],
    with: [31],
    chats: ["safari"],
    updatedAt: earlier(4 * HOUR),
  }),
  task("issue", 24, word("Страница дёргается при повороте iPad", "The page jumps when the iPad rotates"), {
    labels: [word("ошибка", "bug"), "ipad"],
    trees: [`${home}-trees/ipad-turn`],
    updatedAt: earlier(2 * DAY),
  }),
  task("issue", 22, word("Подсказки клавиш плохо видно в светлой теме", "Shortcut hints are hard to see in the light theme"), { labels: [word("вид", "look")], updatedAt: earlier(3 * DAY) }),
  task("issue", 12, word("Собрать тексты для первой страницы", "Collect the texts for the home page"), { notes: [call()], updatedAt: earlier(6 * DAY) }),
  task("issue", 9, word("Экспорт переписки в Markdown", "Export a conversation to Markdown"), { labels: [word("идея", "idea")], updatedAt: earlier(11 * DAY) }),
];

const RELEASE = "PVT_release";
const STUDIO = "PVT_studio";
const boards = (): Board[] => [
  { id: RELEASE, title: word("Выпуск 0.3", "Release 0.3"), url: "https://github.com/orgs/example/projects/3" },
  { id: STUDIO, title: word("Сайт студии", "Studio site"), url: "https://github.com/orgs/studio/projects/1" },
];
let cards = 0;
const at = (column: string, color: string, board = RELEASE): Stand[] => [{ board, card: `card-${(cards += 1)}`, column, color }];

/** The same work in a team: whose each task is, and where it stands on the board of the team. The person is `me` there. */
export function teamTasks(): Task[] {
  const given: Record<number, Partial<Task>> = {
    31: { mine: true, stands: at("In review", "purple") },
    29: { assignees: ["masha"] },
    27: { assignees: ["masha"], stands: at("In progress", "yellow") },
    18: { mine: true, assignees: ["me"], stands: at("In review", "purple") },
    24: { mine: true, assignees: ["me", "masha"], stands: at("In progress", "yellow") },
    22: { mine: true, assignees: ["me"], stands: at("Ready", "blue") },
    12: { assignees: ["masha"], stands: at("Backlog", "gray") },
  };
  const review = task("pull", 33, word("Сводка умеет сворачиваться", "The overview can be folded"), {
    asked: true,
    assignees: ["masha"],
    branch: "overview-fold",
    review: "REVIEW_REQUIRED",
    checks: "good",
    stands: at("In review", "purple"),
    updatedAt: earlier(HOUR),
  });
  return [review, ...someTasks().map((one) => ({ ...one, ...given[one.number] }))];
}

/** A repository that no project here is a copy of. */
const elsewhere = (): Task => ({
  ...task("issue", 5, word("Заголовок на первом экране", "The headline on the first screen"), {
    mine: true,
    assignees: ["me"],
    stands: at(word("В работе", "Doing"), "orange", STUDIO),
    updatedAt: earlier(5 * DAY),
  }),
  url: "https://github.com/studio/landing/issues/5",
  repository: "studio/landing",
  projectId: undefined,
});

/** What is over already, and stands on the board of the team all the same. */
const finished = (): Task => ({
  ...task("pull", 26, word("Вход по лицу на телефоне", "Sign in with Face ID on the phone"), {
    mine: true,
    over: "merged",
    updatedAt: earlier(3 * DAY),
  }),
});

const columns: [id: string, name: string, color: string][] = [
  ["a1", "Backlog", "gray"],
  ["b2", "Ready", "blue"],
  ["c3", "In progress", "yellow"],
  ["d4", "In review", "purple"],
  ["e5", "Done", "green"],
];

/** The board of the team as it is on GitHub, in the order of the team and not in the one of the tasks. */
function releaseBoard(tasks: Task[]): TeamBoard {
  const [{ id, title, url }] = boards() as [Board];
  const columnOf = ({ stands }: Task) => columns.find(([, name]) => name === stands[0]?.column)?.[0];
  const cards = [24, 27, 18, 31, 33, 22, 12].map((number): TeamCard => {
    const one = tasks.find((task) => task.number === number)!;
    return { id: one.stands[0]!.card, column: columnOf(one), task: one };
  });
  const note: TeamCard = { id: "note-1", column: "a1", note: word("Спросить студию про шрифт", "Ask the studio about the typeface") };
  const over: TeamCard = { id: "card-over", column: "e5", task: finished() };
  const views = [{ id: "PVTV_all", name: word("Всё", "Everything") }];
  return { at: earlier(MINUTE), id, title, url, views, view: "PVTV_all", columns: columns.map(([id, name, color]) => ({ id, name, color })), cards: [note, ...cards, over], more: 0 };
}

/** What is written in two of them, as people write there: a hint of the template, a pasted picture, a number, a report of a program. */
const someTexts = (): Record<string, Partial<TaskText>> => ({
  "https://github.com/example/gorynych/issues/18": {
    createdAt: earlier(5 * DAY),
    body: word(
      `<!-- Расскажи, что случилось и как это повторить -->
Когда переключаешь вкладки лимитов, подложка на секунду растягивается на всю строку. В Chrome такого нет.

### Как повторить

1. Открыть Горыныча в Safari 26
2. Нажать на «Codex Основная» и сразу на «Claude Работа»

<img width="1200" height="400" alt="Подложка на всю строку" src="https://github.com/user-attachments/assets/stretched" />

Похоже на #22, там тоже переход по \`left\` и \`width\`.`,
      `<!-- Tell us what happened and how to repeat it -->
When you switch between the tabs of the limits, the highlight stretches over the whole row for a second. Chrome does not do that.

### How to repeat it

1. Open Gorynych in Safari 26
2. Press “Codex Main” and right after it “Claude Work”

<img width="1200" height="400" alt="The highlight over the whole row" src="https://github.com/user-attachments/assets/stretched" />

It looks like #22, which moves by \`left\` and \`width\` as well.`,
    ),
    comments: [
      {
        id: "c1",
        author: "masha",
        at: earlier(4 * DAY),
        body: word("На iPhone то же самое. По кадрам видно, что виновата ширина, а не место.", "The same on an iPhone. Frame by frame it is the width, not the place."),
      },
      { id: "c2", author: "vercel", bot: true, at: earlier(3 * DAY), body: "| Project | Status |\n| --- | --- |\n| gorynych | Ready |" },
      {
        id: "c3",
        author: "me",
        at: earlier(5 * HOUR),
        body: word("Берусь. Подложку будет держать сама вкладка, тогда считать нечего.", "I take it. The tab itself will carry the highlight, so there is nothing to count."),
      },
    ],
  },
  "https://github.com/example/gorynych/pull/31": {
    author: "me",
    createdAt: earlier(4 * HOUR),
    body: word(
      "Закрывает #18.\n\nПодложку рисует сама вкладка, поэтому при нажатии ничего не считается.\n\n- [x] Safari\n- [x] Chrome\n- [ ] iPad",
      "Closes #18.\n\nThe tab itself draws the highlight, so a press counts nothing.\n\n- [x] Safari\n- [x] Chrome\n- [ ] iPad",
    ),
    comments: [
      { id: "r1", author: "petya", at: earlier(4 * HOUR), body: word("На iPad вкладка прыгает, если быстро нажать дважды.", "On an iPad the tab jumps after two quick presses."), verdict: "changes" },
      { id: "r2", author: "masha", at: earlier(3 * HOUR), body: "", verdict: "approved" },
    ],
    changes: { files: 3, added: 82, removed: 64, remarks: 2 },
  },
});

/** A team that keeps its tasks on two boards of GitHub, seen by one of them. */
export function inTeam(core: MockCore) {
  fromAbove(core);
  const { above } = core;
  const [release, studio] = boards() as [Board, Board];
  const tasks = teamTasks();
  above.tasks.gorynych = { at: earlier(MINUTE), me: "me", boards: [release], tasks };
  const headline = elsewhere();
  above.mine = { at: earlier(MINUTE), me: "me", boards: boards(), tasks: [...tasks.filter((one) => one.mine || one.asked), headline] };
  above.boards[RELEASE] = releaseBoard(tasks);
  Object.assign(above.texts, someTexts());
  const doing = word("В работе", "Doing");
  above.boards[STUDIO] = {
    ...above.boards[RELEASE]!,
    id: STUDIO,
    title: studio.title,
    url: studio.url,
    // Of its own: a test may give the other board more of them.
    views: [{ id: "PVTV_studio", name: word("Всё", "Everything") }],
    view: "PVTV_studio",
    columns: [
      { id: "s1", name: word("Не начато", "To do"), color: "gray" },
      { id: "s2", name: doing, color: "orange" },
      { id: "s3", name: word("Готово", "Ready"), color: "green" },
    ],
    cards: [{ id: headline.stands[0]!.card, column: "s2", task: headline }],
  };
}

export const someNotes = (): Note[] => [
  {
    ...call(),
    changed: earlier(2 * DAY),
    text: word("Договорились: первая страница показывает настоящий экран, а не метафору. Тексты к пятнице, снимки в обеих темах.", "Agreed: the home page shows a real screen, not a metaphor. Texts by Friday, screenshots in both themes."),
    marks: [],
  },
  {
    path: word("/Users/me/Notes/Идеи/Доска.md", "/Users/me/Notes/Ideas/Board.md"),
    name: word("Доска", "Board"),
    changed: earlier(3 * DAY),
    text: word("Карточка сама находит колонку. Руками только «Очередь» и «Готово».", "A card finds its own column. Only “Queue” and “Done” are set by hand."),
    marks: [],
  },
  {
    path: word("/Users/me/Notes/Созвоны/2026-12-15 Созвон со студией.md", "/Users/me/Notes/Calls/2026-12-15 Call with the studio.md"),
    name: word("2026-12-15 Созвон со студией", "2026-12-15 Call with the studio"),
    changed: earlier(9 * DAY),
    text: word("Показать, как несколько агентов отвечают на один вопрос. Без слова «оркестратор».", "Show how several agents answer one question. Without the word “orchestrator”."),
    marks: [],
  },
  {
    path: word("/Users/me/Notes/Идеи/Чего не хватает на телефоне.md", "/Users/me/Notes/Ideas/What the phone still needs.md"),
    name: word("Чего не хватает на телефоне", "What the phone still needs"),
    changed: earlier(12 * DAY),
    text: word("Разрешить команду одним нажатием, надиктовать ответ, увидеть, что всё закончилось.", "Allow a command with one tap, dictate an answer, see that everything is finished."),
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

/** A project in which several agents have worked for a month, and nobody has tidied up. */
export function manyCopies({ above, state }: MockCore) {
  const at = (name: string) => `${home}-trees/${name}`;
  const tree = (branch: string, subject: string, days: number, more: Partial<Tree> = {}): Tree => ({
    path: at(branch.replaceAll("/", "-")),
    branch,
    main: false,
    changed: 0,
    subject,
    at: earlier(days * DAY),
    ...more,
  });
  const main = someTrees()[0]!;
  above.trees.gorynych = [
    main,
    tree("limits-tabs", word("Подложку держит сама вкладка", "The tab itself carries the highlight"), 0.1, { changed: 2 }),
    tree("ipad-turn", word("Поворот iPad не дёргает страницу", "The page does not jump when the iPad rotates"), 6, { changed: 5 }),
    tree("feature/voice", word("Запись останавливается сама", "The recording stops by itself"), 19),
    tree("export-pdf", word("Таблица переходит на следующую страницу", "The table continues on the next page"), 4),
    tree("fix-login", word("Вход помнит устройство", "The login remembers the device"), 9),
    tree("try-svelte", "", 30, { gone: true, at: undefined }),
  ];
  Object.assign(above.copies, {
    [main.path]: { size: 1_840_000_000, touched: earlier(MINUTE * 4), alone: 2 },
    [at("limits-tabs")]: { size: 912_000_000, touched: earlier(20 * MINUTE), fromMain: [4, 1], files: ["web/src/shell/limits-panel.tsx", "web/src/index.css"], alone: 1 },
    [at("ipad-turn")]: {
      size: 874_000_000,
      touched: earlier(6 * DAY),
      fromMain: [2, 14],
      files: ["web/src/index.css", "web/src/lib/hooks.ts", "web/src/shell/shell.tsx", "web/src/shell/sidebar.tsx", word("заметки.md", "notes.md")],
      alone: 2,
      commits: [word("Поворот iPad не дёргает страницу", "The page does not jump when the iPad rotates"), word("Высота считается один раз", "The height is counted once")],
      unknown: [".env"],
    },
    [at("feature-voice")]: { size: 866_000_000, touched: earlier(19 * DAY), fromMain: [7, 41], alone: 3, commits: [word("Запись останавливается сама", "The recording stops by itself"), word("Волна вместо точки", "A wave in place of the dot"), word("Первый набросок", "First draft")] },
    [at("export-pdf")]: { size: 1_120_000_000, touched: earlier(4 * DAY), fromMain: [5, 12], merged: true },
    [at("fix-login")]: { size: 843_000_000, touched: earlier(9 * DAY), fromMain: [3, 20], merged: true },
  } satisfies typeof above.copies);
  above.branches.gorynych = [
    { name: "sidebar-width", at: earlier(12 * DAY), subject: word("Ширина списка запоминается", "The width of the list is remembered"), alone: true },
    { name: "dark-bars", at: earlier(25 * DAY), subject: word("Полосы видны в темноте", "The bars are visible in the dark"), merged: true },
    { name: "spike/qr", at: earlier(33 * DAY), subject: word("Код для телефона", "A code for the phone") },
  ];
  const chat = (id: string) => state.chats.find((one) => one.id === id);
  Object.assign(chat("safari") ?? {}, { folder: at("limits-tabs") });
}

/**
 * The home folder of the person as a project, with chats about a dozen different things in it, as it is with somebody who has never cared
 * about projects. Most of them say by their work where they belong.
 */
export function manyThings(core: MockCore) {
  const me = "/Users/me";
  const accounts = [claudeOwn(), codexOwn()];
  core.state.projects.push({ id: "me", name: "me", path: me });
  let days = 0;
  /** Every next one is a little older. */
  const one = (id: string, title: string, work: { written?: number; read?: number; folder?: string } = {}) => {
    days += 0.6;
    core.state.chats.push(chat(id, title, accounts.slice(0, 1 + (core.state.chats.length % 2)), { projectId: "me", updatedAt: earlier(days * DAY) }));
    return { chatId: id, written: 0, read: 0, ...work };
  };
  const bot = `${me}/github/telegram-bot`;
  const thesis = word("Диплом", "Thesis");
  core.sorter.said = [
    {
      projectId: "me",
      places: [
        {
          path: `${me}/github/recipes`,
          name: "recipes",
          chats: [
            one("search", word("Поиск по ингредиентам", "Search by ingredients"), { written: 14 }),
            one("card", word("Карточка рецепта на телефоне", "The card of a recipe on a phone"), { written: 6, read: 3 }),
            one("photos", word("Почему не грузятся фото", "Why the photos do not load"), { read: 5 }),
            one("shopping", word("Список покупок", "Shopping list"), { written: 1 }),
          ],
        },
        {
          path: bot,
          name: "telegram-bot",
          chats: [
            one("twice", word("Бот отвечает дважды", "The bot answers twice"), { written: 3 }),
            one("tuesdays", word("Напоминания по вторникам", "Reminders on Tuesdays"), { written: 2, folder: `${bot}-trees/reminders` }),
          ],
        },
        {
          path: `${me}/Projects/studio-site`,
          name: "studio-site",
          chats: [one("header", word("Шапка на главной", "The header of the first page"), { written: 5 }), one("english", word("Перевод на английский", "Translation into English"), { written: 9 })],
        },
        { path: `${me}/Documents/${thesis}`, name: thesis, chats: [one("contents", word("Оглавление диплома", "Contents of the thesis"))] },
      ],
      stays: [
        { chatId: one("logs", word("Где бот и рецепты хранят логи", "Where the bot and the recipes keep their logs")).chatId, among: ["recipes", "telegram-bot"] },
        { chatId: one("disk", word("Как освободить место на диске", "How to free some space on the disk")).chatId, among: [] },
        { chatId: one("keys", word("Удобные клавиши для окон", "Handy keys for windows")).chatId, among: ["telegram-bot"] },
      ],
    },
  ];
}

/** The first project as it looks after a week of work: an overview, working copies, tasks and notes. */
export function fromAbove(core: MockCore) {
  const { above } = core;
  above.put("gorynych", someDigest());
  above.trees.gorynych = someTrees();
  above.pasts.gorynych = somePast(core);
  above.tasks.gorynych = { at: earlier(MINUTE), me: "me", boards: [], tasks: someTasks() };
  above.notes.gorynych = someNotes();
  above.spent = [...someSpent("claude/own", 71, 42), ...someSpent(word("claude/Работа", "claude/Work"), 93, 81), ...someSpent("codex/own", 34, 12)];
  core.state.projects.find(({ id }) => id === "gorynych")!.sources = ["/Users/me/Notes"];
}
