/**
 * What every version has brought, the newest first, for the person who has just taken it. The page shows it once after an update and keeps all of it in
 * the settings, and `node scripts/changelog.ts` makes CHANGELOG.md out of the English half. Without an entry here there is no new version: that script
 * lays the first one beside the number in Cargo.toml.
 *
 * A piece says what one can do now, not what was built. Three to six of them, and what is small goes into `also`.
 */

/** In Russian and in English. */
export type Both = readonly [string, string];

export interface Piece {
  /** What is drawn on its gingerbread (`biscuits.tsx`). */
  icon: Icon;
  title: Both;
  text: Both;
  /** Where one sees it, an address of the page. */
  to?: string;
}

export type Icon =
  | "arrows"
  | "bell"
  | "board"
  | "book"
  | "branch"
  | "bug"
  | "clock"
  | "cookie"
  | "devices"
  | "door"
  | "file"
  | "folder"
  | "gauge"
  | "globe"
  | "hero"
  | "lock"
  | "mac"
  | "message"
  | "mic"
  | "pause"
  | "play"
  | "server"
  | "shield"
  | "shirt"
  | "sparkles"
  | "task"
  | "terminal"
  | "undo";

export interface Version {
  version: string;
  /** The day on which it came. Missing while it is being made. */
  day?: string;
  pieces: Piece[];
  also?: Both[];
}

export const versions: Version[] = [
  {
    version: "0.18.0",
    pieces: [
      {
        icon: "sparkles",
        title: ["Роль по одной фразе", "A role out of one sentence"],
        text: [
          "Напиши, кто тебе нужен, и модель придумает роль: имя, за что отвечает, чего не трогает. Тринадцать уже готовы: Сыщик, Скептик, Редактор и другие. А по названиям чатов она подскажет, кого не хватает.",
          "Say whom you need, and a model writes the role: a name, what it answers for, what it leaves alone. Thirteen are ready, like Detective, Skeptic and Editor. And from the titles of your chats it tells who is missing.",
        ],
        to: "/settings/roles",
      },
      {
        icon: "door",
        title: ["Дома без Tailscale", "At home without Tailscale"],
        text: [
          "Телефон в той же сети Wi-Fi открывает Горыныча прямо с Mac: ни аккаунта, ни серверов между ними. Один раз познакомь их, по AirDrop или по коду для камеры. В чужой сети дверь закрыта.",
          "A phone in the same Wi-Fi opens Gorynych straight from the Mac: no account, and no server in between. Let them meet once, by AirDrop or with a code for the camera. In any other network the door is closed.",
        ],
        to: "/settings/devices",
      },
    ],
  },
  {
    version: "0.17.0",
    day: "2026-12-27",
    pieces: [
      {
        icon: "gauge",
        title: ["Max можно сделать обычным", "Max can be your usual"],
        text: [
          "У поля видно, какая модель ответит и насколько глубоко будет думать. Выбери Max один раз, и так будет во всех чатах. Сам Claude Code держит его только до конца одной сессии.",
          "Beside the field you see which model will answer and how hard it will think. Choose Max once, and all chats think like that. Claude Code itself keeps it only until the session ends.",
        ],
        to: "/new",
      },
      {
        icon: "pause",
        title: ["Kill switch: замри, отомри", "Kill switch: red light, green light"],
        text: [
          "Пропал VPN, и агенты замирают на полуслове. Вернулся, и они договаривают. Хочешь строже: без VPN macOS не откроет сайты Anthropic и OpenAI, а то и весь интернет.",
          "Your VPN drops, and the agents stop in the middle of a word. It is back, and they finish the sentence. Stricter: without it macOS keeps the sites of Anthropic and OpenAI closed, or the whole internet.",
        ],
        to: "/settings/bounds#net",
      },
      {
        icon: "task",
        title: ["Задача из GitHub сразу в новый чат", "A GitHub task straight into a new chat"],
        text: [
          "Выбери её из списка, и проект, рабочая копия и первые слова встанут сами. Одна галочка, и у каждой задачи будет новая копия с отдельной веткой.",
          "Choose one from the list, and its project, its working copy and the first words are there. One tick, and every task gets a new copy with a branch of its own.",
        ],
        to: "/new",
      },
      {
        icon: "branch",
        title: ["История проекта с ветками", "The history of a project, with its branches"],
        text: [
          "Все коммиты одной картинкой: где какая ветка, какая рабочая копия стоит где и что ещё не закоммичено. И в каком чате какой агент это сделал.",
          "All commits in one picture: which branch is where, which working copy stands at what, and what is not committed yet. And in which chat which agent has made it.",
        ],
      },
      {
        icon: "bug",
        title: ["Если Горыныч упал, он скажет почему", "When Gorynych crashes, it says why"],
        text: [
          "Откроется снова сам, объяснит простыми словами, что случилось, и даст отчёт, который копируется одним нажатием. На одной и той же команде дважды не упадёт.",
          "It opens again by itself, tells in plain words what happened, and has a report that is copied with one press. The same command does not bring it down twice.",
        ],
        to: "/settings/state",
      },
      {
        icon: "arrows",
        title: ["Стрелками по чатам", "Through the chats with the arrows"],
        text: [
          "Нажми любой чат в списке и листай вверх и вниз. С Option стрелки работают откуда угодно.",
          "Press any chat in the list and go up and down. With Option the arrows do it from anywhere.",
        ],
        to: "/settings/keys",
      },
    ],
    also: [
      ["Когда диктуешь, слова появляются прямо в поле, примерно через секунду.", "When you dictate, the words appear right in the field, about a second later."],
      ["Режим «Как в программе» теперь говорит, что каждая из них делает сама: о чём спрашивает и где это настроено.", "The mode “As set up in the program” now says what each of them does on its own: what it asks about, and where that is set up."],
      ["Музыка в наушниках больше не обрывается: включается только тот микрофон, который ты выбрал.", "The music in your headphones no longer breaks off: only the microphone you have chosen is switched on."],
      ["В профиле видно, сколько сделано на GitHub сегодня и за год: те самые зелёные квадратики.", "The profile shows what you have done on GitHub today and in the year: the green squares."],
      ["Спутник больше не прячется за Dock: когда Dock выезжает, он поднимается вместе с ним.", "The companion no longer disappears behind the Dock: when the Dock comes out, he rides up on it."],
      ["Окно, закрытое в полном экране, возвращает на рабочий стол, а не в чёрный экран.", "A window that is closed in the full screen leads back to the desktop, and not into a black screen."],
      ["Что нового в каждой версии, теперь написано здесь.", "What every version has brought is written here now."],
    ],
  },
  {
    version: "0.16.1",
    day: "2026-12-27",
    pieces: [
      {
        icon: "bug",
        title: ["Больше не падает на командах с Docker", "No more crashes at commands with Docker"],
        text: [
          "Команду вида ${DOCKER:-docker compose} up он читал по кругу, пока не закрывался, и «Продолжить» возвращало её снова.",
          "A command like ${DOCKER:-docker compose} up was read for ever until the app was gone, and “Continue” brought it back.",
        ],
      },
    ],
  },
  {
    version: "0.16.0",
    day: "2026-12-27",
    pieces: [
      {
        icon: "server",
        title: ["Серверы рядом с чатом", "Servers beside the chat"],
        text: [
          "Третья вкладка показывает всё, что запущено для проекта: адрес, память, из какого чата. Останови, запусти снова, почитай, что он пишет.",
          "A third tab shows everything that runs for the project: its address, its memory, out of which chat. Stop it, start it again, read what it writes.",
        ],
      },
      {
        icon: "globe",
        title: ["Сайт с Mac открывается на телефоне", "A site of your Mac opens on your phone"],
        text: [
          "Нажми localhost:5173 в ответе агента, и сайт откроется прямо на телефоне. Обновляется сам, пока агенты над ним работают.",
          "Press localhost:5173 in an answer, and the site opens right on the phone. It reloads by itself while the agents work on it.",
        ],
      },
      {
        icon: "shirt",
        title: ["За дела дают обновки", "Something to wear for every deed"],
        text: [
          "Восемь значков и четыре темы приходят вместе с пряниками Летописи. За то, что уже сделано, они уже лежат в гардеробе.",
          "Eight icons and four themes come with the gingerbreads of the Chronicle. For what you have done already they are in the wardrobe.",
        ],
        to: "/settings/wardrobe",
      },
      {
        icon: "file",
        title: ["Файлы чата в трёх списках", "The files of a chat in three lists"],
        text: ["Что приложил ты, что агенты прочитали и что сделали.", "What you have attached, what the agents have read and what they have made."],
      },
    ],
    also: [
      ["Быстрый ответ уходит с одного нажатия.", "A quick reply goes with one press."],
      ["Удалённые чаты видны под архивом и находятся поиском.", "Deleted chats stand below the archive, and the search finds them."],
      ["Выбранный значок остаётся в Dock и у закрытого Горыныча.", "The icon you have chosen stays in the Dock when Gorynych is closed."],
    ],
  },
  {
    version: "0.15.2",
    day: "2026-12-26",
    pieces: [
      {
        icon: "message",
        title: ["Codex снова отвечает внутри границ", "Codex answers within boundaries again"],
        text: ["С входом через ChatGPT и границей вроде «до черновика PR» он отвечал только ошибкой.", "With a sign-in of ChatGPT and a boundary like “up to a draft pull request” it had said nothing but an error."],
      },
      {
        icon: "file",
        title: ["От файла к файлу", "From one file to the next"],
        text: ["Открой фото из папки и листай дальше кнопками, стрелками или пальцем.", "Open a photo out of a folder and leaf on with the buttons, the arrow keys or a finger."],
      },
      {
        icon: "shield",
        title: ["Хитрые команды тоже спрашивают", "Commands that hide ask as well"],
        text: [
          "Больше сотни способов отправить, опубликовать или удалить что-то мимо вопроса закрыты. И дать себе права агент тоже не может.",
          "More than a hundred ways to push, publish or delete past the question are closed. And an agent cannot give itself rights.",
        ],
        to: "/settings/bounds",
      },
    ],
    also: [
      ["Сообщения приходят в том порядке, в котором написаны, даже если связь рвалась.", "Messages arrive in the order in which you wrote them, also when the line broke."],
      ["Коды для входа, профиль и файлы сохраняются и из окна приложения.", "Recovery codes, a profile and files are saved from the window of the app as well."],
      ["Длинные чаты остаются быстрыми, а страница по слабой связи открывается вдвое быстрее.", "Long chats stay quick, and over a slow line the page opens in half the time."],
    ],
  },
  {
    version: "0.15.1",
    day: "2026-12-26",
    pieces: [
      {
        icon: "gauge",
        title: ["День проверки всего приложения", "A day of looking through the whole app"],
        text: [
          "Трое проверяющих прошли сервис, страницу и код. Полный диск больше ничего не теряет, а приложение, открытое неделями, не растёт в памяти.",
          "Three reviewers went through the service, the page and the code. A full disk loses nothing any more, and an app that stands open for weeks stays small.",
        ],
      },
      {
        icon: "folder",
        title: ["Рабочая копия с файлами остаётся", "A working copy with something in it stays"],
        text: ["Когда git долго не отвечал, копия могла исчезнуть вместе с .env, которого больше нигде нет.", "When git took too long to answer, a copy could be removed together with a .env that was nowhere else."],
      },
    ],
    also: [
      ["Кнопка «Стоп» останавливает именно этот ответ.", "“Stop” means this very answer."],
      ["Поиск новых версий можно выключить.", "Looking for new versions can be switched off."],
    ],
  },
  {
    version: "0.15.0",
    day: "2026-12-26",
    pieces: [
      {
        icon: "door",
        title: ["Войти с чужого компьютера", "At a computer that is not yours"],
        text: ["Десять букв с телефона, и через час тот компьютер всё забыл: ни пароля, ни ключа, ни страниц.", "Ten letters from your phone, and in an hour that computer has forgotten you: no password, no key, no pages."],
        to: "/settings/devices",
      },
      {
        icon: "lock",
        title: ["Если телефон потерялся", "When the phone is gone"],
        text: ["Пароль и восемь кодов на бумаге пустят тебя обратно. Одного пароля мало, он никого не впустит.", "A password and eight codes on paper let you back in. The password alone lets nobody in."],
        to: "/settings/devices",
      },
      {
        icon: "bell",
        title: ["Слышно, кто входит", "You hear of whoever comes in"],
        text: ["Новое устройство, гость, код: об этом узнаёт Mac и каждый телефон.", "A new device, a guest, a code: the Mac and every phone hear of it."],
      },
    ],
  },
  {
    version: "0.14.0",
    day: "2026-12-26",
    pieces: [
      {
        icon: "hero",
        title: ["Спутник вышел на рабочий стол", "The companion steps out onto the desktop"],
        text: ["Стоит на Dock поверх всех окон, показывает, как дела в чатах, и берёт задачу из любой программы.", "He stands on the Dock over all windows, shows how the chats are doing and takes a task from any program."],
        to: "/settings/wardrobe",
      },
      {
        icon: "undo",
        title: ["Файлы возвращаются вместе с сообщением", "Files go back together with a message"],
        text: ["Поменяй прошлое сообщение, и папка станет такой, какой была до него.", "Change an earlier message, and the folder is as it was before it."],
      },
      {
        icon: "mac",
        title: ["Чаты других Mac в том же списке", "Your other Macs in the same list"],
        text: ["Рабочий Mac, Mac mini в шкафу или другая учётка: читай, пиши и разрешай отсюда.", "The Mac at work, a Mac mini in the cupboard or another account: read, write and allow from here."],
        to: "/settings/devices",
      },
    ],
    also: [["Ссылку можно вставить прямо в поиск: чат, задачу или PR.", "A link can be pasted right into the search: a chat, an issue or a pull request."]],
  },
  {
    version: "0.13.1",
    day: "2026-12-26",
    pieces: [
      {
        icon: "clock",
        title: ["Расписание: запустить сейчас", "On a schedule, or right now"],
        text: ["У каждого сообщения по расписанию есть кнопка, а у таких чатов отдельная группа в списке.", "Every scheduled message has a button for it, and such chats have a group of their own."],
        to: "/settings/clock",
      },
    ],
    also: [["Чат можно закрепить над проектами.", "A chat can be pinned over the projects."]],
  },
  {
    version: "0.13.0",
    day: "2026-12-25",
    pieces: [
      {
        icon: "folder",
        title: ["Файлы проекта рядом с чатами", "The files of the project beside the chats"],
        text: ["Дерево с рабочими копиями, поиском и пометками, что и какой агент изменил.", "The tree with its working copies, a search, and marks for what has changed and by which agent."],
        to: "/files",
      },
      {
        icon: "shield",
        title: ["Границы, которые держат", "Boundaries that hold"],
        text: ["Что заходит дальше сказанного, останавливается до того, как случится. Можно разрешить один раз.", "Whatever goes further than you have said is stopped before it happens. You can allow it once."],
        to: "/settings/bounds",
      },
      {
        icon: "cookie",
        title: ["Летопись", "The Chronicle"],
        text: ["Всё, что вы сделали вместе, лежит на полке пряниками. Возьми в руку, покрути, брось.", "What you have done together lies on a shelf as gingerbreads. Take one into your hand, turn it, throw it."],
        to: "/chronicle",
      },
      {
        icon: "shirt",
        title: ["Гардероб с зеркалом", "A wardrobe with a mirror"],
        text: ["Примерь тему, спутника и значок, прежде чем надеть.", "Try a theme, a companion and an icon on before you wear them."],
        to: "/settings/wardrobe",
      },
    ],
    also: [
      ["Сообщение можно изменить, отправить снова или продолжить чат с любого места.", "A message can be changed or sent again, and a chat goes on from any place in it."],
      ["Command F ищет в чате, вопросы отвечаются с клавиатуры.", "Command F finds words in a chat, and questions are answered from the keyboard."],
    ],
  },
  {
    version: "0.12.1",
    day: "2026-12-25",
    pieces: [
      {
        icon: "bell",
        title: ["Уведомления доходят до телефона", "Notices reach the phone"],
        text: ["До этого ни одно не уходило с Mac, и об этом никто не говорил.", "Until then none had ever left the Mac, and nobody was told."],
        to: "/settings/notices",
      },
    ],
  },
  {
    version: "0.12.0",
    day: "2026-12-25",
    pieces: [
      {
        icon: "sparkles",
        title: ["Сводка каждой задачи", "An overview of every task"],
        text: ["Что получилось, что проверить, что решить и что дальше, рядом с чатом.", "What has come of it, what to check, what to decide and what comes next, beside the chat."],
      },
      {
        icon: "undo",
        title: ["Начатое не теряется", "Nothing you have begun is lost"],
        text: ["Набранное переживает перезагрузку, а начатое на телефоне ждёт в окне на Mac.", "What you have typed outlives a reload, and what you began on the phone waits in the window on the Mac."],
      },
      {
        icon: "board",
        title: ["Доска команды из GitHub", "The board of your team from GitHub"],
        text: ["С теми же колонками и людьми, и у каждого чата видно состояние его PR.", "With its own columns and people, and on every chat the state of its pull request."],
        to: "/board",
      },
    ],
    also: [
      ["Копия всех чатов каждый день.", "A copy of all chats every day."],
      ["Новый год: ёлка, снеговик, шапки и четыре новых спутника.", "New Year: a tree, a snowman, hats and four new companions."],
    ],
  },
  {
    version: "0.11.0",
    day: "2026-12-25",
    pieces: [
      {
        icon: "message",
        title: ["Очередь сообщений", "Several messages in a line"],
        text: ["Пиши, пока агент занят: сообщения ждут над полем, их можно поменять, убрать или сказать сразу.", "Write while an agent is busy: messages wait over the field, to be changed, taken away or said at once."],
      },
      {
        icon: "terminal",
        title: ["Все разговоры из терминала", "All conversations of the terminal"],
        text: ["Одна кнопка делает чаты из всего, что помнят Claude Code, Codex и Antigravity.", "One button makes chats of everything that Claude Code, Codex and Antigravity remember."],
        to: "/sessions",
      },
      {
        icon: "file",
        title: ["Наведи на файл и листай", "Point at a file and leaf through it"],
        text: ["PowerPoint, Word, Excel, PDF и картинки, без программ, в которых их сделали.", "PowerPoint, Word, Excel, PDF and pictures, without the programs that have made them."],
      },
      {
        icon: "hero",
        title: ["Спутник на краю поля", "A companion on the edge of the field"],
        text: ["Куёт, пока агенты работают, и держит письмо, когда нужен ты.", "At the anvil while the agents work, with a letter when you are needed."],
        to: "/settings/wardrobe",
      },
    ],
    also: [["Семь тем и десять значков.", "Seven themes and ten icons."]],
  },
  {
    version: "0.10.0",
    day: "2026-12-24",
    pieces: [
      {
        icon: "play",
        title: ["Кнопка «Продолжить»", "Continue"],
        text: ["Оборвался ответ: одно нажатие, и он идёт дальше.", "An answer broke off: one press, and it goes on."],
      },
      {
        icon: "book",
        title: ["Папки с контекстом", "Folders with context"],
        text: ["Созвоны, планы и заметки, в которые агенты заглядывают, когда нужно.", "Calls, plans and notes that the agents look into when a task needs it."],
        to: "/settings/context",
      },
      {
        icon: "sparkles",
        title: ["Быстрые ответы, которые учатся", "Quick replies that learn"],
        text: ["То, что ты говоришь часто, появляется над полем в подходящий момент.", "What you say again and again stands over the field in its own moment."],
        to: "/settings/replies",
      },
    ],
  },
  {
    version: "0.9.0",
    day: "2026-12-24",
    pieces: [
      {
        icon: "file",
        title: ["Файлы открываются рядом с чатом", "Files open beside the chat"],
        text: ["PDF, картинки, текст и код, сразу на той строке, о которой речь.", "PDF, pictures, text, and code at the line that was meant."],
      },
      {
        icon: "mic",
        title: ["Диктовка за секунду", "Dictation within a second"],
        text: ["Текст готов сразу после последнего слова.", "The text is there right after the last word."],
        to: "/settings/voice",
      },
    ],
    also: [["Лимиты всех подписок в одной строке.", "The limits of all subscriptions in one line."]],
  },
  {
    version: "0.8.0",
    day: "2026-12-24",
    pieces: [
      {
        icon: "globe",
        title: ["Два языка", "English and Russian"],
        text: ["Интерфейс говорит на языке Mac, а в настройках его можно сменить.", "The app follows the language of your Mac, and the settings have a switch for it."],
        to: "/settings/look",
      },
      {
        icon: "mic",
        title: ["Диктовка слышит первые слова", "Dictation hears your first words"],
        text: ["С внешним микрофоном раньше терялось до восьми секунд.", "With an external microphone up to eight seconds used to be lost."],
      },
    ],
  },
  {
    version: "0.7.1",
    day: "2026-12-24",
    pieces: [
      {
        icon: "sparkles",
        title: ["Первая версия для всех", "The first version for everybody"],
        text: [
          "Claude Code, Codex и Antigravity отвечают рядом в одном чате, на подписках, которые уже есть. Спроси один раз и получи ответ от каждого.",
          "Claude Code, Codex and Antigravity answer side by side in one chat, on the subscriptions you already have. Ask once and get an answer from each.",
        ],
      },
      {
        icon: "devices",
        title: ["И с iPhone", "And from an iPhone"],
        text: ["По ссылке и с Face ID, откуда угодно.", "By a link and with your face, from anywhere."],
        to: "/settings/devices",
      },
    ],
  },
];
