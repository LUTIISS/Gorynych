import { product } from "./product.ts";

/** Every word of the page in each language. The words inside the window belong to the app itself (scenes/world.ts). */
const ru = {
  /** For the link from the page of another language. */
  language: "По-русски",
  title: `${product.name}: одна голова хорошо, а три лучше`,
  description:
    "Claude Code, Codex и Antigravity в одном окне на Mac. Отвечают рядом, проверяют друг друга и ждут твоего ответа, когда дело важное. Ответить можно с телефона. Код открыт.",
  picture: "Одна голова хорошо, а три лучше. Окно, в котором Claude, Codex и Antigravity отвечают на один вопрос.",
  skip: "Сразу к скачиванию",
  source: "Исходный код",
  download: "Скачать для Mac",

  scenes: {
    answers: {
      // Only one place where it may break is good at every width. A new line stands for another one, where there is no room.
      title: "Одна\u00a0голова хорошо,\nа\u00a0три\u00a0лучше",
      words: "Claude Code, Codex и Antigravity отвечают рядом. Работают на твоих подписках.",
      picture: "Вопрос «Почему корзина теряет товары?», под ним рядом три ответа: от Claude, Codex и Antigravity.",
    },
    check: {
      title: "Один делает, другой проверяет",
      words: "Замечания возвращаются сами, без копирования из окна в окно.",
      picture: "Claude починил, Codex вернул на доработку, Claude исправил, Codex ответил «Принято».",
    },
    asks: {
      title: "Решает сам, о важном спросит",
      words: "Правки, тесты и коммиты идут сами. Что уходит с твоего Mac, ждёт «да».",
      picture: "Четыре команды выполнены, а git push origin main стоит: Claude просит разрешения.",
    },
    phone: {
      title: "Ответить можно с телефона",
      words: "Уведомление, лицо, одно касание. Без приложения и без VPN на телефоне.",
      picture: "Тот же чат на iPhone, под вопросом кнопки «Разрешить» и «Отказать».",
    },
    terminal: {
      title: "Начал в терминале, продолжил здесь",
      words: "Весь разговор на месте, на телефоне тоже. Продолжит любая подписка.",
      picture: "Разговор «Выгрузка заказов» открыт в терминале, начал его Claude. На вопрос «Кто продолжит» отмечен Codex.",
    },
    above: {
      title: "Что сделано и что дальше",
      words: "Сводку и план агент ведёт сам. На доске видно, какой чат ждёт тебя.",
      picture: "Доска с чатами в колонках «Очередь», «В работе», «Нужен я», «На проверке» и «Готово».",
    },
    limits: {
      title: "Лимиты всех подписок на виду",
      words: "По каждой подписке: сколько занято, когда обнулится, как шла неделя.",
      picture: "Подписки «Основная» и «Работа»: сколько занято за пять часов и за неделю.",
    },
    yours: {
      title: "Твой Mac, твои подписки, открытый код",
      words: "Между тобой и агентами нет нашего сервера. Телеметрии тоже нет.",
      picture: "Знак приложения: одно тело и три головы.",
    },
  },

  full: "Исходный код на GitHub",
  notes: [
    "Для Mac с Apple silicon и macOS 14 или новее. Claude Code, Codex и Antigravity ставятся отдельно, хватит и одной программы.",
    "При первом запуске macOS скажет, что не знает разработчика. Открой «Системные настройки», «Конфиденциальность и безопасность» и нажми «Всё равно открыть».",
    "Для телефона на Mac один раз включается бесплатный Tailscale.",
    "Скиллы трёх программ и проектов собраны в одном списке. Хранится каждая версия, прошлая возвращается одним нажатием.",
  ],
  apart: "Проект не связан с Anthropic, OpenAI и Google.",

  /** For those who listen: the window is a picture for them, only the prepared questions can be used. */
  ready: "Готовые вопросы, на которые ответят все трое",
  thinking: "Агенты отвечают",

  /** The locked screen of the phone. */
  lock: {
    day: "четверг, 24 декабря",
    time: "14:39",
    chat: "Корзина теряет товары",
    now: "сейчас",
    who: "Claude просит разрешение",
    what: "git push origin main",
  },

  /** Where there is no page. */
  missing: { title: "Такой страницы нет", words: "Смотрели все три.", back: "На главную" },
};

export type Words = typeof ru;

const en: Words = {
  language: "In English",
  title: `${product.latin}: three heads are better than one`,
  description:
    "Claude Code, Codex and Antigravity in one window on the Mac. They answer side by side, check each other and wait for you when it matters. You can answer from your phone. Open source.",
  picture: "Three heads are better than one. A window in which Claude, Codex and Antigravity answer one question.",
  skip: "Straight to the download",
  source: "Source code",
  download: "Download for Mac",

  scenes: {
    answers: {
      title: "Three heads are better than one",
      words: "Claude Code, Codex and Antigravity answer side by side, on your own subscriptions.",
      picture: "The question why the cart loses items, and below it three answers beside each other: from Claude, Codex and Antigravity.",
    },
    check: {
      title: "One does it, another checks it",
      words: "Remarks go back by themselves, with no copying from window to window.",
      picture: "Claude has repaired it, Codex has sent it back, Claude has corrected it, Codex has accepted it.",
    },
    asks: {
      title: "Decides alone, asks when it matters",
      words: "Edits, tests and commits need no answer. What leaves your Mac waits for a yes.",
      picture: "Four commands are done, and git push origin main stands still: Claude asks for permission.",
    },
    phone: {
      title: "Answer from your phone",
      words: "A notification, your face, one tap. No app and no VPN on the phone.",
      picture: "The same chat on an iPhone, with the buttons to allow and to refuse below the question.",
    },
    terminal: {
      title: "Begun in a terminal, continued here",
      words: "The whole conversation is there, on the phone too. Any subscription can go on.",
      picture: "A conversation about an export of orders is open in a terminal, begun by Claude. Codex is chosen to go on with it.",
    },
    above: {
      title: "What is done and what comes next",
      words: "An agent keeps the summary and the plan. The board shows which chat needs you.",
      picture: "A board with the chats in columns: queued, at work, needs me, in review and done.",
    },
    limits: {
      title: "The limits of all subscriptions in sight",
      words: "For each one: how much is used, when it resets, how the week went.",
      picture: "Two subscriptions, and how much of each is used in five hours and in a week.",
    },
    yours: {
      title: "Your Mac, your subscriptions, open source",
      words: "There is no server of ours between you and the agents. No telemetry either.",
      picture: "The sign of the app: one body and three heads.",
    },
  },

  full: "Source code on GitHub",
  notes: [
    "For a Mac with Apple silicon and macOS 14 or newer. Claude Code, Codex and Antigravity are installed separately, and one of them is enough.",
    "At the first start macOS will say that it does not know the developer. Open System Settings, Privacy & Security, and press Open Anyway.",
    "For the phone a free Tailscale account is set up once on the Mac.",
    "The skills of all three programs and of your projects stand in one list. Every version is kept, and an earlier one comes back with one press.",
  ],
  apart: "Not affiliated with Anthropic, OpenAI or Google.",

  ready: "Prepared questions that all three will answer",
  thinking: "The agents are answering",

  lock: {
    day: "Thursday, December 24",
    time: "14:39",
    chat: "The cart loses items",
    now: "now",
    who: "Claude asks for permission",
    what: "git push origin main",
  },

  missing: { title: "There is no such page", words: "All three have looked.", back: "To the main page" },
};

export type Language = "ru" | "en";
export const texts: Record<Language, Words> = { ru, en };
/** Those that are built. The first one is at the root. */
export const languages: Language[] = product.english ? ["ru", "en"] : ["ru"];

export type SceneName = keyof Words["scenes"];
export const sceneNames = Object.keys(ru.scenes) as SceneName[];
