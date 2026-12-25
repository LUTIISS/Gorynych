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
  asked: {
    title: "Спроси Змея",
    questions: [
      {
        id: "start",
        ask: "Что нужно, чтобы он заработал?",
        answer:
          `Mac с Apple silicon, macOS 14 или новее и хотя бы одна из программ: Claude Code, Codex или Antigravity. Хватит и одной головы. Агенты работают на твоих подписках, сам ${product.name} бесплатный, код открыт.`,
      },
      {
        id: "macos",
        ask: "macOS пишет, что не знает разработчика. Что делать?",
        answer:
          "macOS змеев побаивается: у сборки нет платной подписи Apple. Открой «Системные настройки», «Конфиденциальность и безопасность» и нажми «Всё равно открыть». Это нужно один раз.",
      },
      {
        id: "terminal",
        ask: "Что станет с моими разговорами в терминале?",
        answer:
          "Ничего, они останутся у Claude Code, Codex и Antigravity. Здесь откроется тот же разговор: один или сразу все, кнопкой «Добавить все», с теми же словами и датами. Если он прямо сейчас идёт в терминале, тут продолжится копия, чтобы двое не писали в один файл.",
      },
      {
        id: "back",
        ask: "Можно начать здесь, а продолжить в терминале?",
        answer:
          "Да. В меню чата есть «Продолжить в терминале»: команда откроет разговор со всем, что сказано здесь. Слова, сказанные потом в терминале, появятся и в чате, у всех трёх программ.",
      },
      {
        id: "delete",
        ask: "Если удалить приложение, чаты пропадут?",
        answer:
          `Нет. Они лежат в папке \`~/Library/Application Support/${product.latin}\`, и новая установка найдёт их на месте. Чистильщики стирают и эту папку, поэтому раз в день ${product.name} кладёт копию рядом, в \`~/${product.latin} Backups\`. Если чатов нет, а копия есть, он сам предложит всё вернуть. Входов и ключей в копиях нет, в подписки войдёшь заново.`,
      },
      {
        id: "newmac",
        ask: "Как перенести чаты на новый Mac?",
        answer:
          `Скопируй папку \`${product.latin} Backups\` в домашнюю папку нового Mac. При первом запуске ${product.name} найдёт её и вернёт чаты, проекты, роли и историю скиллов. Копии можно держать и в iCloud Drive: тогда на новом Mac покажи эту папку в настройках, «Где мои чаты».`,
      },
      {
        id: "files",
        ask: "Можно забрать чаты с собой?",
        answer:
          "Да: настройки, «Где мои чаты», «Чаты как файлы». Получится архив, в нём каждый чат отдельным файлом Markdown, в папках по проектам. Его прочтёт любой редактор.",
      },
      {
        id: "where",
        ask: "Куда уходит то, что я пишу?",
        answer:
          "Создателям моделей, как и из терминала, и больше никуда. Нашего сервера нет, телеметрии нет, а речь превращается в текст прямо на Mac.",
      },
      {
        id: "keys",
        ask: `${product.name} видит мои пароли и ключи?`,
        answer:
          `Входа в подписки он не читает и не хранит, его делают сами программы. Если агент потянется к файлу с ключами, ${product.name} в обычном режиме сначала спросит тебя.`,
      },
      {
        id: "phone",
        ask: "Как открыть его на iPhone?",
        answer:
          "На Mac включи «Доступ снаружи», один раз понадобится бесплатный аккаунт Tailscale. Потом наведи камеру iPhone на код и подтверди вход лицом. Ни приложения, ни VPN на телефон ставить не нужно, и портов наружу Mac не открывает. Пока это бета, сбои ещё бывают.",
      },
      {
        id: "safe",
        ask: "Агент может что-нибудь сломать?",
        answer:
          "Правки, тесты и коммиты идут сами. Перед тем, что нельзя отменить или что уходит с Mac, он спросит: push, публикация, удаление за пределами проекта. Режим выбираешь ты. Это защита от ошибок, а не стена: команды идут с твоими правами.",
      },
      {
        id: "skills",
        ask: "Скиллы придётся держать для каждой программы отдельно?",
        answer:
          "Нет, они лежат в одном списке. Научил одну голову, умеют все три. Хранится каждая версия, и любую можно вернуть.",
      },
    ],
  },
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
    who: "Claude просит разрешения",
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
  asked: {
    title: "Ask the dragon",
    questions: [
      {
        id: "start",
        ask: "What does it need to run?",
        answer:
          `A Mac with Apple silicon, macOS 14 or newer, and at least one of Claude Code, Codex and Antigravity. One head is enough. The agents work on your subscriptions. ${product.latin} itself is free and open source.`,
      },
      {
        id: "macos",
        ask: "macOS says it does not know the developer. What now?",
        answer:
          "macOS is wary of dragons: the build has no paid signature from Apple. Open System Settings, Privacy & Security, and press Open Anyway. You do this once.",
      },
      {
        id: "terminal",
        ask: "What happens to my conversations in the terminal?",
        answer:
          "Nothing, they stay with Claude Code, Codex and Antigravity. The same conversation opens here: one of them, or all at once with “Add all”, with the same words and dates. If it is running in a terminal at that moment, a copy goes on here, so that two never write into one file.",
      },
      {
        id: "back",
        ask: "Can I start here and go on in the terminal?",
        answer:
          "Yes. The menu of a chat has “Continue in the terminal”: the command opens the conversation with everything that was said here. What you then say in the terminal comes into the chat as well, with all three programs.",
      },
      {
        id: "delete",
        ask: "If I delete the app, are my chats gone?",
        answer:
          `No. They are in \`~/Library/Application Support/${product.latin}\`, and a new installation finds them there. Cleaners delete that folder too, so once a day ${product.latin} puts a copy into \`~/${product.latin} Backups\`. When there are no chats but a copy, it offers to bring everything back. Copies have no sign-ins and no keys, so you sign in to your subscriptions once more.`,
      },
      {
        id: "newmac",
        ask: "How do I move my chats to a new Mac?",
        answer:
          `Copy the folder \`${product.latin} Backups\` into the home folder of the new Mac. At its first start ${product.latin} finds it and brings back chats, projects, roles and the history of your skills. The copies can also be kept in iCloud Drive: on the new Mac choose that folder in Settings, “Where my chats are”.`,
      },
      {
        id: "files",
        ask: "Can I take my chats away?",
        answer:
          "Yes: Settings, “Where my chats are”, “Chats as files”. You get an archive with every chat as a Markdown file, in folders by project. Any editor reads it.",
      },
      {
        id: "where",
        ask: "Where does what I write go?",
        answer:
          "To the makers of the models, as from a terminal, and nowhere else. There is no server of ours and no telemetry, and speech becomes text right on your Mac.",
      },
      {
        id: "keys",
        ask: `Does ${product.latin} see my passwords and keys?`,
        answer:
          `It does not read or keep the sign-ins of your subscriptions, the programs do that themselves. When an agent reaches for a file with keys, ${product.latin} asks you first in its usual mode.`,
      },
      {
        id: "phone",
        ask: "How do I open it on my iPhone?",
        answer:
          "Turn on “Access from anywhere” on the Mac, which needs a free Tailscale account once. Then point the camera of the iPhone at the code and confirm with your face. There is no app and no VPN to install on the phone, and the Mac opens no ports. This is a beta, and things still go wrong at times.",
      },
      {
        id: "safe",
        ask: "Can an agent break something?",
        answer:
          "Edits, tests and commits go on by themselves. It asks before what cannot be undone or leaves your Mac: a push, a publish, a deletion outside of the project. You choose the mode. This helps against mistakes and is no wall: commands run with your rights.",
      },
      {
        id: "skills",
        ask: "Do I have to keep skills for every program?",
        answer:
          "No, they are in one list. Teach one head and all three know it. Every version is kept, and any of them can come back.",
      },
    ],
  },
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
