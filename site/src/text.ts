import { product } from "./product.ts";

/** Every word of the page in each language. The words inside the window belong to the app itself (scenes/world.ts). */
const ru = {
  /** For the link that leads here from the page of the other language. */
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
      // A new line stands where one would pause. Where there is room for all of it, there is none (page.css).
      title: "Одна\u00a0голова хорошо,\nа\u00a0три\u00a0лучше",
      words:
        "Богатыри с ним бились, а надо было просто спросить. Claude Code, Codex и Antigravity отвечают рядом, на твоих подписках.",
      picture: "Вопрос «Почему корзина теряет товары?», под ним рядом три ответа: от Claude, Codex и Antigravity.",
    },
    check: {
      title: "Одна голова куёт,\nдругая проверяет",
      words: "Криво выковано, значит, обратно в огонь. И так до трёх раз, как велят былины.",
      picture: "Claude починил, Codex вернул на доработку, Claude исправил, Codex ответил «Принято».",
    },
    asks: {
      title: "Решает сам,\nно без князя не жжёт",
      words: "Правки, тесты и коммиты идут сами. Перед push Змей ждёт слова князя. Князь тут ты.",
      picture: "Четыре команды выполнены, а git push origin main стоит: Claude просит разрешения.",
    },
    phone: {
      title: "Гонец найдёт тебя\nи в лесу",
      words: "Вопрос приходит на iPhone, телефон узнаёт тебя в лицо, ответ летит обратно. Без приложения и без VPN.",
      picture: "Тот же чат на iPhone, под вопросом кнопки «Разрешить» и «Отказать».",
    },
    terminal: {
      title: "Начал в терминале,\nпродолжил у костра",
      words: "Весь разговор на месте, на телефоне тоже. Продолжить может любая голова.",
      picture: "Разговор «Выгрузка заказов» открыт в терминале, начал его Claude. На вопрос «Кто продолжит» отмечен Codex.",
    },
    above: {
      title: "Летопись пишется сама",
      words: "Что сделано, что дальше и о чём не забыть. На доске видно, какой чат ждёт князя.",
      picture: "Доска с чатами в колонках «Очередь», «В работе», «Нужен я», «На проверке» и «Готово».",
    },
    limits: {
      title: "Видно, у кого\nкончается огонь",
      words:
        "Сколько осталось у каждой подписки, когда пламя вернётся и как прошла неделя. Выдохся один, дышит другой.",
      picture: "Подписки «Основная» и «Работа»: сколько занято за пять часов и за неделю.",
    },
    yours: {
      title: "Живёт у тебя,\nдань никому не носит",
      words:
        "Между тобой и головами нет нашего сервера. Телеметрии тоже нет. Код открыт, летописи ничего не скрывают.",
      picture: "Знак приложения: одно тело и три головы. Ниже все три спят у костра.",
    },
  },

  full: "Исходный код на GitHub",
  notes: [
    "Для Mac с Apple silicon и macOS 14 или новее. Claude Code, Codex и Antigravity ставятся отдельно, хватит и одной головы.",
    "macOS змеев побаивается и при первом запуске скажет, что не знает разработчика. Открой «Системные настройки», «Конфиденциальность и безопасность» и нажми «Всё равно открыть».",
    "Для телефона на Mac один раз включается бесплатный Tailscale.",
    "Научил одну голову, умеют все три: скиллы лежат в одном списке, и хранится каждая версия.",
  ],
  apart: "Проект не связан с Anthropic, OpenAI и Google. Ни один змей не пострадал.",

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
  missing: {
    title: "Тут была страница",
    words: "Змей клянётся, что это не он.",
    picture: "У одной головы дым изо рта, и она смотрит в сторону. Две другие смотрят на неё.",
    back: "На главную",
  },
};

export type Words = typeof ru;

/** The same meanings and the same joke, told as a saga. What stands in quotation marks is in the window as well. */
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
      title: "Three heads are\nbetter than one",
      words:
        "In the old days people kept a window for every agent. Then somebody tamed a dragon. Claude Code, Codex and Antigravity answer side by side, on your subscriptions.",
      picture: "The question “Why does the cart lose items?”, and below it three answers side by side: from Claude, Codex and Antigravity.",
    },
    check: {
      title: "One head forges,\nanother tests it",
      words: "What comes out crooked goes back into the fire. Up to three times, as the sagas demand.",
      picture: "Claude has fixed it, Codex has sent it back, Claude has corrected it, Codex has answered “Approved”.",
    },
    asks: {
      title: "Decides alone,\nno fire without you",
      words: "Edits, tests and commits go on by themselves. Before a push the dragon holds its fire until you speak, my liege.",
      picture: "Four commands are done, and git push origin main stands still: Claude asks for permission.",
    },
    phone: {
      title: "The messenger finds\nyou in the woods",
      words: "The question comes to your iPhone, the phone knows your face, the answer flies back. No app and no VPN.",
      picture: "The same chat on an iPhone, with the buttons “Allow” and “Deny” below the question.",
    },
    terminal: {
      title: "Begun in a terminal,\ncontinued by the fire",
      words: "The whole conversation is there, on the phone too. Any of the heads can go on with it.",
      picture: "The conversation “Order export” is open in a terminal, begun by Claude. At “Who continues” Codex is checked.",
    },
    above: {
      title: "The chronicle\nwrites itself",
      words: "What is done, what comes next and what must not be forgotten. The board shows which chat awaits your word.",
      picture: "A board with the chats in the columns “Queue”, “In progress”, “Needs you”, “To review” and “Done”.",
    },
    limits: {
      title: "You see whose fire\nis burning low",
      words:
        "How much each subscription has left, when the flame returns and how the week went. One runs out of breath, another breathes on.",
      picture: "The subscriptions “Main” and “Work”, and how much of each is used in five hours and in a week.",
    },
    yours: {
      title: "Lives with you,\npays tribute to none",
      words:
        "There is no server of ours between you and the heads. No telemetry either. The code is open, and the chronicles hide nothing.",
      picture: "The sign of the app: one body and three heads. Below it all three are asleep by a fire.",
    },
  },

  full: "Source code on GitHub",
  notes: [
    "For a Mac with Apple silicon and macOS 14 or newer. Claude Code, Codex and Antigravity are installed separately, and one head is enough.",
    "macOS is wary of dragons. At the first start it will say that it does not know the developer. Open System Settings, Privacy & Security, and press Open Anyway.",
    "For the phone a free Tailscale account is set up once on the Mac.",
    "Teach one head and all three know it: the skills lie in one list, and every version is kept.",
  ],
  apart: "Not affiliated with Anthropic, OpenAI or Google. No dragon was harmed.",

  ready: "Prepared questions that all three will answer",
  thinking: "The agents are answering",

  lock: {
    day: "Thursday, December 24",
    time: "2:39",
    chat: "The cart loses items",
    now: "now",
    who: "Claude asks for permission",
    what: "git push origin main",
  },

  missing: {
    title: "There was a page here",
    words: "The dragon swears it was somebody else.",
    picture: "One head has smoke at its mouth and looks away. The other two look at it.",
    back: "To the main page",
  },
};

export const texts = { ru, en };
export type Language = keyof typeof texts;
/** The first one is at the root. */
export const languages: Language[] = ["ru", "en"];

export type SceneName = keyof Words["scenes"];
export const sceneNames = Object.keys(ru.scenes) as SceneName[];
