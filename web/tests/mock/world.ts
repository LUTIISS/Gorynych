import type { Account, Chat, ChatEvent, EventBody, FolderList, LimitWindow, Member, Project, Works } from "../../src/api/types.ts";
import { device, type MockCore } from "./core.ts";
import { action, word } from "./language.ts";
import { deeper } from "./folders.ts";
import { modelsOfAntigravity, modelsOfClaude, modelsOfCodex } from "./minds.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const later = (ms: number) => new Date(Date.now() + ms).toISOString();
export const earlier = (ms: number) => later(-ms);

const five = (used: number, resetsIn: number): LimitWindow => ({
  key: "five_hour",
  label: word("5 часов", "5 hours"),
  used,
  resetsAt: later(resetsIn),
});
const week = (used: number, resetsIn: number): LimitWindow => ({
  key: "seven_day",
  label: word("Неделя", "Week"),
  used,
  resetsAt: later(resetsIn),
});

export function account(id: string, more: Partial<Account> = {}): Account {
  const [provider, name] = id.split("/") as [Account["provider"], string];
  const own = name === "own";
  return { id, rev: 1, provider, name: own ? word("Основная", "Main") : name, own, status: "ready", limits: [], models: [], ...more };
}

export const claudeOwn = () =>
  account("claude/own", {
    email: "me@example.com",
    plan: "Max 20x",
    limits: [five(71, 2 * HOUR + 13 * MINUTE), week(42, 3 * DAY + 4 * HOUR)],
    limitsCheckedAt: earlier(4 * MINUTE),
    signInEnds: later(24 * DAY),
    models: modelsOfClaude(),
    usual: "claude-opus-5-6",
    byItself: "asks_about_all",
  });

export const claudeWork = () =>
  account(word("claude/Работа", "claude/Work"), {
    email: "work@example.com",
    plan: "Max 5x",
    limits: [five(93, 48 * MINUTE), week(81, 5 * DAY)],
    limitsCheckedAt: earlier(12 * MINUTE),
    signInEnds: later(5 * DAY + 3 * HOUR),
    models: modelsOfClaude().slice(0, 6),
    usual: "claude-opus-5-6",
    byItself: "asks_about_all",
  });

export const codexOwn = () =>
  account("codex/own", {
    email: "me@example.com",
    plan: "Plus",
    limits: [five(18, 4 * HOUR + 2 * MINUTE), week(34, 6 * DAY)],
    limitsCheckedAt: earlier(2 * MINUTE),
    models: modelsOfCodex(),
    usual: "gpt-6",
    byItself: "works_inside",
  });

export const antigravityOwn = () =>
  account("antigravity/own", {
    email: "me@example.com",
    limits: [five(5, 3 * HOUR), week(12, 2 * DAY + 6 * HOUR)],
    limitsCheckedAt: earlier(MINUTE),
    models: modelsOfAntigravity(),
    usual: "gemini",
  });

/** As many as somebody may well have, each with another way to run out. The first letters of their names tell them apart. */
export const manyAccounts = (): Account[] => [
  claudeOwn(),
  claudeWork(),
  codexOwn(),
  account(word("codex/Работа", "codex/Work"), { plan: "Pro", limits: [five(2, 4 * HOUR), week(51, 2 * DAY)] }),
  // The only window it has, so there is less to read about it than about the others.
  account("antigravity/own", { limits: [week(12, 2 * DAY + 6 * HOUR)] }),
  account(word("claude/Студия", "claude/Studio"), { plan: "Pro", limits: [five(80, HOUR), week(12, 5 * DAY)] }),
  account(word("codex/Вторая", "codex/Second"), { plan: "Plus", limits: [five(100, 9 * MINUTE)] }),
  account(word("codex/Третья", "codex/Third"), { plan: "Plus", limits: [five(3, 2 * HOUR), week(1, 6 * DAY)] }),
];

export const projects: Project[] = [
  { id: "gorynych", name: "gorynych", path: "/Users/me/Projects/gorynych" },
  { id: "video-editor", name: "video-editor", path: "/Users/me/Projects/video-editor" },
  { id: "studio-site", name: "studio-site", path: "/Users/me/Projects/studio-site" },
];

export function member(chatId: string, of: Account, more: Partial<Member> = {}): Member {
  return {
    id: `${chatId}-${of.provider}-${of.name}`,
    chatId,
    accountId: of.id,
    provider: of.provider,
    accountName: of.name,
    mode: "program",
    state: "idle",
    queued: 0,
    ...more,
  };
}

export function chat(id: string, title: string, accounts: Account[], more: Partial<Chat> = {}): Chat {
  return {
    id,
    rev: 1,
    projectId: "gorynych",
    title,
    createdAt: earlier(DAY),
    updatedAt: earlier(5 * MINUTE),
    archived: false,
    unread: false,
    members: accounts.map((one) => member(id, one)),
    ...more,
  };
}

/** Writes the history of chats: every event gets the next number and a moment a little later than the one before. */
export class Scribe {
  readonly events: ChatEvent[] = [];
  private at: number;

  constructor(from = Date.now() - 40 * MINUTE) {
    this.at = from;
  }

  add(chatId: string, body: EventBody, memberId?: string): this {
    this.at += 20_000;
    this.events.push({ seq: this.events.length + 1, chatId, memberId, at: new Date(this.at).toISOString(), body });
    return this;
  }

  ask(of: Chat, text: string, to = of.members): this {
    return this.add(of.id, { kind: "user", text, to: to.map(({ id }) => id) });
  }

  answer(by: Member, text: string): this {
    return this.add(by.chatId, { kind: "answer", text }, by.id);
  }

  tool(by: Member, name: string, title: string, detail?: string, failed = false): this {
    return this.add(by.chatId, { kind: "tool", id: `t${this.events.length}`, name: action(name), title, detail, failed }, by.id);
  }

  end(by: Member, status: "done" | "stopped" | "failed" = "done", problem?: string): this {
    return this.add(by.chatId, { kind: "turn", status, problem, works: worked[by.provider] }, by.id);
  }
}

const worked: Record<Member["provider"], Works> = {
  claude: { model: "Opus 5.6", effort: "Medium" },
  codex: { model: "GPT-6 Codex", effort: "Medium" },
  antigravity: { model: "Gemini 4 Pro", effort: "High" },
};

const reasonOfClaude = () =>
  word(
    `Подложка тянется, потому что \`motion.div\` с \`layoutId\` измеряет себя **до** того, как Safari закончит прокрутку. Она получает высоту всей страницы и остаётся с ней.

Проще всего не измерять вообще. Подложку держит сама вкладка, а выбранную отличает атрибут:

\`\`\`tsx
<button role="tab" aria-selected={selected} className="tab">
  {label}
</button>
\`\`\`

Что меняется:

| Где | Было | Стало |
| --- | --- | --- |
| Подложка | отдельный слой на всю страницу | фон самой вкладки |
| Анимация | 220 мс, измеряет размер | 120 мс, только цвет |
| Safari 26 | растягивается | на месте |

Проверил в Safari на iPad: при прокрутке и повороте экрана подложка стоит на месте.`,
    `The highlight stretches because a \`motion.div\` with a \`layoutId\` measures itself **before** Safari has finished scrolling. It gets the height of the whole page and keeps it.

The simplest way is not to measure at all. The tab itself carries the highlight, and an attribute tells which one is selected:

\`\`\`tsx
<button role="tab" aria-selected={selected} className="tab">
  {label}
</button>
\`\`\`

What changes:

| Where | Before | After |
| --- | --- | --- |
| Highlight | a separate layer over the page | the tab’s own background |
| Animation | 220 ms, measures the size | 120 ms, only the color |
| Safari 26 | stretches | stays in place |

I checked it in Safari on an iPad: the highlight stays in place while the page scrolls and when the screen rotates.`,
  );

const reasonOfCodex = () =>
  word(
    `Нашёл то же место, но чинил бы иначе: анимация между вкладками полезна, её жалко терять.

1. Поставить \`position: relative\` на список вкладок, а не на страницу.
2. Считать размер в \`ResizeObserver\`, а не один раз при открытии.
3. На время прокрутки анимацию выключать.

Код в \`src/limits-tabs.tsx\`, строки 40–68. Правка на 12 строк, тест добавил.`,
    `I found the same spot, but I would fix it differently: the animation between the tabs is useful, and it would be a shame to lose it.

1. Put \`position: relative\` on the tab list, not on the page.
2. Measure with a \`ResizeObserver\`, not just once when the page opens.
3. Turn the animation off while the page scrolls.

The code is in \`src/limits-tabs.tsx\`, lines 40–68. It is a 12-line change, and I added a test.`,
  );

export const bigDiff = `--- a/src/limits-tabs.tsx
+++ b/src/limits-tabs.tsx
@@ -40,9 +40,7 @@
 export function LimitsTabs({ accounts }: Props) {
-  const [box, setBox] = useState<DOMRect>();
-  useEffect(() => setBox(ref.current?.getBoundingClientRect()), []);
+  const [selected, setSelected] = useState(accounts[0]?.id);
   return (
     <div role="tablist" className="tabs">`;

/** More projects than fit at a glance, all without chats. */
export const manyProjects = (): Project[] =>
  word(
    ["Аптека", "Блог", "Ёлка", "Календарь", "Музей", "Рецепты"],
    ["Blog", "Calendar", "Holidays", "Museum", "Pharmacy", "Recipes"],
  ).map((name) => ({
    id: name,
    name,
    path: `/Users/me/Projects/${name}`,
  }));

/** A person who has worked in it for weeks: more chats and projects, some pinned and some folded away. */
export function busy(core: MockCore) {
  const [claude, , codex, , antigravity] = core.state.accounts as [Account, Account, Account, Account, Account];
  core.state.projects.push(...manyProjects());
  const titles = [
    word("Кнопка «Назад» теряет фильтры", "The Back button loses the filters"),
    word("Перевести письма о входе", "Translate the sign-in emails"),
    word("Почему сборка идёт 4 минуты", "Why the build takes 4 minutes"),
    word("Тёмная тема в письмах", "Dark theme for emails"),
    word("Черновик релиза 0.2", "Draft of release 0.2"),
    word("Разобрать отзывы за неделю", "Go through this week’s feedback"),
    word("Ширина колонок в таблице", "Column widths in the table"),
    word("Права на папку загрузок", "Upload folder permissions"),
    word("Обновить зависимости", "Update the dependencies"),
    word("Мелкие правки по макету", "Small fixes from the mockup"),
    word("Проверить доступность формы", "Check the form for accessibility"),
    word("Сравнить два варианта шапки", "Compare two versions of the header"),
    word("Ночной прогон тестов", "Nightly test run"),
    word("Список идей для блога", "Blog post ideas"),
  ];
  const crews = [[claude, codex], [codex], [claude, codex, antigravity]];
  titles.forEach((title, place) => {
    const one = chat(`more-${place}`, title, crews[place % crews.length]!, {
      projectId: place < 9 ? "gorynych" : place < 12 ? word("Блог", "Blog") : word("Музей", "Museum"),
      updatedAt: earlier((place + 1) * 47 * MINUTE),
      unread: place === 8 || place === 10,
      outcome: place === 10 ? "failed" : "done",
    });
    if (place === 1 || place === 2) for (const member of one.members) member.state = "working";
    core.state.chats.push(one);
  });
  core.state.settings = { ...core.state.settings, pinned: ["studio-site"], folded: [word("Блог", "Blog"), "video-editor"] };
}

/**
 * One more chat: Claude has done a task, Codex has checked it twice, and the work was good the second time. They play
 * parts, and another task is on its way to Claude if `goesOn`.
 */
export function crew(core: MockCore, goesOn = false): Chat {
  const [claude, , codex] = core.state.accounts as [Account, Account, Account];
  const one = chat("crew", word("Экспорт отчёта в PDF", "Export the report to PDF"), [claude, codex], { updatedAt: earlier(MINUTE) });
  const [author, checker] = one.members as [Member, Member];
  Object.assign(author, { role: "maker", mode: "auto" });
  Object.assign(checker, { role: "checker", mode: "auto" });
  one.check = { by: checker.id, rounds: 3 };
  const relay = (what: "check" | "fix", round: number): EventBody => ({
    kind: "relay",
    what,
    text: what === "check" ? "<check>\nThe others are done with their task.\n</check>" : "<fix>\nSomething was found.\n</fix>",
    to: [what === "check" ? checker.id : author.id],
    of: [what === "check" ? author.id : checker.id],
    round,
    rounds: 3,
  });
  const scribe = new Scribe(Date.now() - 12 * MINUTE);
  scribe
    .ask(one, word("Сделай экспорт отчёта в PDF: одна страница, шрифт как на сайте.", "Export the report to PDF: one page, with the site’s font."), [author])
    .tool(author, "Правка", "src/report/export.ts", bigDiff)
    .tool(author, "Команда", "pnpm test report", "6 passed (6)")
    .answer(author, word("Готово: кнопка «Скачать PDF» собирает страницу и сохраняет файл.", "Done: the button “Download PDF” puts the page together and saves the file."))
    .end(author)
    .add(one.id, relay("check", 1), author.id)
    .tool(checker, "Команда", "git diff")
    .tool(checker, "Команда", "pnpm test report", "6 passed (6)")
    .answer(checker, word("Смотрю изменения и запускаю сам экспорт.", "Looking at the changes and running the export itself."))
    .answer(
      checker,
      word("Доработать\n\n1. Длинная таблица обрезается: `src/report/export.ts:88`, вторая страница не создаётся.\n2. Шрифт не встроен, на другом Mac кириллица станет квадратами.", "Changes requested\n\n1. A long table is cut off: `src/report/export.ts:88`, there is no second page.\n2. The font is not embedded, and on another Mac the letters turn into boxes."),
    )
    .end(checker)
    .add(one.id, relay("fix", 1), checker.id)
    .tool(author, "Правка", "src/report/export.ts", bigDiff)
    .answer(author, word("Исправил оба: таблица переходит на следующую страницу, шрифт встроен в файл.", "Fixed both: the table continues on the next page, and the font is embedded in the file."))
    .end(author)
    .add(one.id, relay("check", 2), author.id)
    .tool(checker, "Команда", "pnpm test report", "8 passed (8)")
    .answer(checker, word("Принято\n\nТаблица на 200 строк занимает пять страниц, шрифт внутри файла.", "Approved\n\nA 200-row table takes five pages, and the font is in the file."))
    .end(checker);
  const last = core.lastSeq;
  core.events.push(...scribe.events.map((event) => ({ ...event, seq: event.seq + last })));
  one.outcome = "done";
  core.state.chats.push(one);
  if (goesOn) core.sayTo(one.id, word("Добавь номера страниц.", "Add page numbers."), [author.id]);
  return one;
}

/** Something is said by the clock in a few chats: every working day, now and then but switched off, and in the archive. */
export function onSchedule(core: MockCore) {
  const first = (chatId: string) => [core.chat(chatId).members[0]!.id];
  core.state.repeats.push(
    {
      id: "tests",
      chatId: "safari",
      text: word("Прогони тесты и скажи, что упало", "Run the tests and tell me what failed"),
      to: first("safari"),
      rule: { kind: "at", time: "09:30", days: [1, 2, 3, 4, 5] },
      on: true,
      next: later(20 * HOUR),
    },
    {
      id: "upload",
      chatId: "video",
      text: word("Проверь, закончилась ли обработка", "Check whether the processing has finished"),
      to: first("video"),
      rule: { kind: "every", minutes: 180 },
      on: false,
    },
    {
      id: "board",
      chatId: "old",
      text: word("Собери список задач", "Put together a list of tasks"),
      to: first("old"),
      rule: { kind: "at", time: "18:00", days: [5] },
      on: true,
      next: later(2 * DAY),
    },
  );
}

/** A full house: chats in every state, for screenshots and for a walk around the page. */
export function world() {
  const claude = claudeOwn();
  const work = claudeWork();
  const codex = codexOwn();
  const antigravity = antigravityOwn();
  const second = account(word("codex/Вторая", "codex/Second"), { status: "signed_out" });

  const safari = chat("safari", word("Подложка вкладки растягивается в Safari", "Tab highlight stretches in Safari"), [claude, codex], {
    updatedAt: earlier(6 * MINUTE),
    outcome: "done",
  });
  const order = chat("order", word("Порядок лимитов в боковой панели", "Order of limits in the sidebar"), [claude, codex], { updatedAt: earlier(2 * MINUTE) });
  const video = chat("video", word("Загрузка видео обрывается на 90%", "Video uploads stop at 90%"), [work], {
    projectId: "video-editor",
    updatedAt: earlier(9 * MINUTE),
  });
  const toast = chat("toast", word("Уведомление после копирования ссылки", "Notice after copying a link"), [codex, antigravity], {
    projectId: "video-editor",
    updatedAt: earlier(3 * HOUR),
    unread: true,
    outcome: "failed",
  });
  const cases = chat("cases", word("Тексты для трёх кейсов на сайт", "Texts for three case studies"), [claude, work, antigravity], {
    projectId: "studio-site",
    updatedAt: earlier(26 * HOUR),
    unread: true,
    outcome: "done",
  });
  const old = chat("old", word("Перенос со старого оркестратора", "Moving over from the old orchestrator"), [claude], { archived: true, updatedAt: earlier(9 * DAY) });
  const thrown = chat("thrown", word("Черновик письма для студии", "Draft email to the studio"), [codex], {
    projectId: "studio-site",
    updatedAt: earlier(6 * DAY),
    deletedAt: earlier(3 * DAY - HOUR),
  });

  const scribe = new Scribe();
  const [a, b] = safari.members as [Member, Member];
  scribe
    .ask(safari, word("Посмотри на снимок в docs/old-orchestrator.webp: подложка выбранной вкладки растянута на всю страницу. Почему так и как чинить?", "Look at the screenshot in docs/old-orchestrator.webp: the highlight of the selected tab stretches over the whole page. Why does that happen, and how do we fix it?"))
    .tool(a, "Чтение", "docs/old-orchestrator.webp")
    .tool(b, "Поиск", "layoutId", "src/limits-tabs.tsx:44\nsrc/limits-tabs.tsx:61")
    .tool(a, "Поиск", "layoutId", "src/limits-tabs.tsx:44\nsrc/limits-tabs.tsx:61")
    .tool(a, "Чтение", "src/limits-tabs.tsx")
    .tool(b, "Чтение", "src/limits-tabs.tsx")
    .tool(a, "Правка", "src/limits-tabs.tsx", bigDiff)
    .tool(a, "Команда", "pnpm test limits", "3 passed (3)")
    .tool(b, "Правка", "src/limits-tabs.tsx", bigDiff)
    .answer(b, reasonOfCodex())
    .end(b)
    .answer(a, reasonOfClaude())
    .end(a)
    .ask(safari, word("Берём вариант Claude. Codex, проверь, что в тёмной теме подложка не теряется на фоне.", "Let’s go with Claude’s version. Codex, check that the highlight does not get lost in the dark theme."), [b])
    .tool(b, "Команда", "pnpm exec playwright test tabs --project=webkit", "Error: browser is not installed", true)
    .tool(b, "Команда", "pnpm exec playwright install webkit", "WebKit 26.0 downloaded")
    .tool(b, "Команда", "pnpm exec playwright test tabs --project=webkit", "4 passed (11s)")
    .answer(
      b,
      word("Не теряется. В тёмной теме подложка `#2a2725` на фоне `#1c1a19`, разница видна, текст вкладки читается с контрастом 13,3 к 1.\n\nСнимки обеих тем лежат в `shots/tabs`.", "It does not. In the dark theme the highlight is `#2a2725` on `#1c1a19`, the difference is visible, and the tab text has a contrast of 13.3 to 1.\n\nScreenshots of both themes are in `shots/tabs`."),
    )
    .end(b);

  const [c, d] = order.members as [Member, Member];
  scribe
    .ask(order, word("Пусть первым всегда стоит самый заполненный аккаунт.", "Always put the fullest account first."))
    .answer(c, word("Готово: порядок считает `byFullness`, при равных числах аккаунты не прыгают.", "Done: `byFullness` sets the order, and accounts with equal numbers do not jump around."))
    .end(c)
    .answer(d, word("Чтобы проверить порядок на живых данных, нужен запуск сервера.", "To check the order with live data, I need to start the server."))
    .add(
      order.id,
      { kind: "ask", id: `${d.id}:1`, tool: action("Команда"), title: "pnpm dev --port 5290", detail: "pnpm dev --port 5290" },
      d.id,
    );
  d.state = "waiting";

  const [e] = video.members as [Member];
  scribe
    .ask(video, word("Загрузка видео больше 200 МБ обрывается на 90%. Найди причину.", "Uploads of videos over 200 MB stop at 90%. Find out why."))
    .tool(e, "Поиск", "uploadVideo")
    .tool(e, "Чтение", "apps/next/lib/upload.ts")
    .answer(e, word("Обрыв не случайный: ровно через 60 секунд прокси закрывает соединение. Смотрю, где задан этот срок.", "It is no coincidence: the proxy closes the connection after exactly 60 seconds. Looking for where that limit is set."));
  e.state = "working";

  const [f, g] = toast.members as [Member, Member];
  scribe
    .ask(toast, word("После копирования ссылки покажи короткое уведомление.", "Show a short notice after a link is copied."))
    .answer(f, word("Сделал: появляется на две секунды, озвучивается программой экранного доступа.", "Done: it shows for two seconds, and screen readers read it aloud."))
    .end(f)
    .end(g, "failed", word("Лимит на 5 часов закончился, сброс через 3 ч", "The 5-hour limit is used up, it resets in 3 h"));

  const [h] = cases.members as [Member];
  scribe.ask(cases, word("Напиши по абзацу на каждый кейс.", "Write a paragraph about each case.")).answer(h, word("Черновики в `content/cases`.", "The drafts are in `content/cases`.")).end(h);
  for (const one of cases.members.slice(1)) scribe.answer(one, word("Мой вариант рядом, в том же файле.", "My version is next to it, in the same file.")).end(one);

  scribe
    .ask(old, word("Перенеси список задач со старой доски.", "Move the list of tasks over from the old board."))
    .answer(old.members[0]!, word("Перенёс 14 задач. Доска больше не нужна.", "Moved 14 tasks. The board is no longer needed."))
    .end(old.members[0]!);
  scribe.ask(thrown, word("Набросай письмо: сроки сдвинулись на неделю.", "Draft an email: the schedule has slipped by a week.")).end(thrown.members[0]!);

  return {
    accounts: [claude, work, codex, second, antigravity],
    projects: structuredClone(projects),
    chats: [safari, order, video, toast, cases, old, thrown],
    events: scribe.events,
    devices: [
      device("mac", "Mac", { createdAt: earlier(20 * DAY) }),
      device("iphone", "iPhone", { createdAt: earlier(19 * DAY), seenAt: earlier(7 * MINUTE) }),
      // A whole day, so that it is yesterday at any hour, also right after midnight.
      device("ipad", word("iPad на кухне", "Kitchen iPad"), { createdAt: earlier(4 * DAY), seenAt: earlier(DAY) }),
    ],
    folders: folders(),
  };
}

const home = "/Users/me";

const homeFolder = (): FolderList => ({
  path: home,
  home,
  folders: [
    ...["Desktop", "Documents", "Downloads", "Movies", "Projects"].map((name) => ({
      name,
      path: `${home}/${name}`,
      git: false,
    })),
    // Drives of the Mac stand after the folders, under a name that is not the end of the path.
    { name: word("Диск HDD", "Drive HDD"), path: "/Volumes/HDD", git: false },
  ],
});

export const folders = (): Record<string, FolderList> => ({
  home: homeFolder(),
  [home]: homeFolder(),
  "/Volumes/HDD": {
    path: "/Volumes/HDD",
    home,
    parent: home,
    folders: [{ name: "archive", path: "/Volumes/HDD/archive", git: false }],
  },
  "/Volumes/HDD/archive": { path: "/Volumes/HDD/archive", home, parent: "/Volumes/HDD", folders: [] },
  [`${home}/Projects`]: {
    path: `${home}/Projects`,
    home,
    parent: home,
    folders: [
      { name: "archive", path: `${home}/Projects/archive`, git: false },
      { name: "recipes", path: `${home}/Projects/recipes`, git: true },
      { name: "studio-site", path: `${home}/Projects/studio-site`, git: true },
      { name: "video-editor", path: `${home}/Projects/video-editor`, git: true },
      { name: "gorynych", path: `${home}/Projects/gorynych`, git: true },
    ],
  },
  [`${home}/Projects/archive`]: { path: `${home}/Projects/archive`, home, parent: `${home}/Projects`, folders: [] },
  ...deeper,
});
