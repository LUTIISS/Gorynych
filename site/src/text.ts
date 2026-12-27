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
  download: "Скачать для Mac",
  needs: "macOS 14 или новее, Apple silicon",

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

  /** The rooms after the film. Whatever they show can be downloaded today, except for what is in the oven. */
  looks: {
    title: "Переоденется\nпо\u00a0погоде",
    words: "Шестнадцать тем, и у каждой днём и ночью другой свет. Нажми, и вместе с окном переоденется вся страница.",
    group: "Темы",
    themes: { graphite: "Графит", newyear: "Новый год", stove: "Печь", lake: "Озеро", village: "Деревня", birch: "Берёста" },
    /** The switch between the two. */
    day: "День",
    night: "Ночь",
    time: "Время суток",
    companion: "Спутник",
    companionWords: "Стоит на краю поля и показывает, как идут дела. Молчит. Всего в гардеробе семнадцать.",
    next: "Кто ещё?",
    /** By the names they have in the app. */
    heroes: {
      gorynych: product.name,
      ilya: "Илья",
      svyatoslav: "Святослав",
      hut: "Избушка",
      frog: "Лягушка",
      cat: "Кот учёный",
      wolf: "Серый волк",
      bear: "Маша и медведь",
      bun: "Колобок",
      fish: "Золотая рыбка",
      emelya: "Емеля со щукой",
      sack: "Двое из сумы",
      koschei: "Кощей",
      yaga: "Баба-яга",
      firebird: "Жар-птица",
      frost: "Дед Мороз",
      maiden: "Снегурочка",
    },
    moods: { works: "Работают", needed: "Нужен ты", done: "Готово", spent: "Кончился лимит", sleeps: "Ночь" },
    picture: "Окно с чатом в новогодней теме: у поля ёлка и снеговик, на краю поля Снегурочка.",
  },
  deeds: {
    title: "Пряники есть,\nкнута не завезли",
    words: "Каждый заработан настоящей работой и на обороте шутит о ней. К каждому прилагается вещь: значок или тема. Бери любой в руку. Кусать тоже можно.",
    names: {
      fish: "Золотая рыбка",
      head: "Отрубили голову, выросла другая",
      check: "Доверяй, но проверяй",
      turnip: "Репка",
      thirty: "Тридцать три богатыря",
      bun: "Колобок",
    },
  },
  news: {
    title: "Свежее из печи",
    words: "Последние пять противней. Всё уже можно скачать.",
    list: "Что нового",
    /** Whatever can be tried in the window stands at the end, because without scripts there is no window. */
    items: {
      mind: [
        "Max: думай, голова, шапку куплю",
        "Сам Claude Code держит Max только до конца сессии. Здесь хватит одного нажатия, в этом чате или сразу во всех. У каждой из трёх голов ступеньки отдельные, а у поля видно, какая модель ответит и сколько будет думать.",
        "Нажми Max.",
      ],
      history: [
        "История: кто сидел на моём стуле",
        "У каждого коммита видно, кто его сделал, в какой ветке и в каком чате. Незакоммиченное тоже видно, вместе с тем, кто над ним сидит. А если это была Маша, так и написано.",
        "Нажми на любой.",
      ],
      vpn: [
        "Kill switch: замри, отомри",
        "Пропал VPN: агенты замерли на полуслове. Вернулся: договорили. Хочешь строже? Тогда без VPN macOS не откроет ещё и сайты Anthropic и OpenAI, а то и весь интернет.",
        "Попробуй: щит вверху, в строке меню.",
      ],
      task: [
        "Задача из GitHub знает, куда идти",
        "Царь велел: пойди туда, не знаю куда, принеси то, не знаю что. Задача из GitHub знает и то, и другое: с ней в новый чат приходят проект, рабочая копия и первые слова. Одна галочка, и для каждой задачи будет новая копия с отдельной веткой.",
        "Нажми на любую.",
      ],
      desk: [
        "Спутник на рабочем столе",
        "Выпусти его, и он встанет на Док, поверх окон. Молчит, пока ничего не изменится. Дай ему задачу, не уходя из другой программы. Что можно отменить, разрешается прямо там, за остальным он ведёт в чат.",
      ],
    },
    /** Here the words about the kill switch stop as well, as long as the reader has switched the VPN off. */
    stop: "замерли на полусл",
    all: "Все выпуски на GitHub",
  },
  /** Around the companion on the desktop. What he says and what stands on his keys are the words of the app. */
  desk: {
    /** Those of Safari, and those of the app after its name (apps/mac/src/menus.rs). */
    menu: ["Safari", "Файл", "Правка", "Вид", "История", "Закладки", "Окно", "Справка"],
    ours: ["Чат", "Правка", "Вид", "Окно", "Справка"],
    /** The day and the time in the menu bar, and the day on the calendar in the Dock. */
    time: ["Чт 24 дек.", "14:39"],
    day: "Чт",
    /** The shop that the agents work on, as it stands in Safari. It is the same in scripts/desktop/shop. */
    shop: "Глина и дым",
    ways: ["Каталог", "Доставка"],
    mug: "Кружка, которая помнит печь",
    more: "Обжигаем на дровах, поэтому двух одинаковых нет.",
    choose: "Выбрать кружку",
    shelf: [["Дым", "2 900 ₽"], ["Пепел", "2 600 ₽"], ["Уголь", "3 200 ₽"]],
    chat: "Корзина теряет товары",
    asks: "Claude просит разрешения",
    command: "git push -u origin guest-cart",
    over: "Claude закончил",
    allow: "Разрешить",
    deny: "Отказать",
    open: "Открыть",
    goOn: "Дальше",
    close: "Закрыть",
    he: "Спутник: дать задачу",
    again: "Новый чат",
  },
  /** The companion on this page (out.ts). */
  out: {
    let: "Выпустить на страницу",
    label: "Спутник",
    hide: "Спрятать спутника",
    hello: ["Спутник", "вышел из окна", "На рабочем столе он стоит так же: поверх всего и молча, пока ничего не изменится."],
    end: ["Страница", "нужен ты", "Дочитано до конца. Дальше без тебя никак."],
    goOn: "Дальше",
    later: "Потом",
  },
  tea: {
    title: "И к чаю",
    sounds: ["Звуки", "Гусли: агент ждёт ответа. Колокол: всё готово. Горшок: не вышло."],
    listen: "Послушать",
    tunes: { strum: "Гусли", bell: "Колокол", pot: "Горшок" },
    items: [
      ["Диктовка прямо в поле", "Слова появляются, пока ты говоришь, с отставанием примерно на секунду. Звук с Mac никуда не уходит."],
      ["Если упадёт, откроется сам и скажет почему", "И продолжит: агент возьмётся за ответ с того же места. После перезагрузки Mac тоже."],
      ["Зелёные квадратики GitHub в профиле", "Сколько сделано сегодня, за неделю и за год. Поливать не нужно."],
      ["Серверы под присмотром", "Адрес, память и контейнеры Docker стоят рядом с чатом. А на телефоне localhost открывает сам сайт, прямо с твоего Mac."],
      ["Файлы рядом с чатами", "Проект деревом сбоку, и видно, кто что поправил. Меняешь сообщение, и файлы снова такие, какими были до него."],
      ["Чаты другого Mac в том же списке", "Вставь ссылку оттуда. Пишешь и разрешаешь отсюда, агенты и файлы остаются там."],
      ["Границы для агента", "Черту проводишь ты: команду за неё он не выполнит, а покажет тебе."],
      ["По расписанию", "Каждое утро, по будням или прямо сейчас, одним нажатием."],
      ["Чужой проект сначала спросит", "Его хуки, серверы и служебные команды ждут твоего «да»."],
      ["Итог задачи", "Что вышло, что проверить и что решить. Отметь строку или скажи, что не так."],
      ["Зайти с чужого компьютера", "Набери там буквы, которые покажет телефон. Через час компьютер всё забудет."],
    ],
  },
  oven: {
    title: "Ещё в печи",
    words: "Сроков не называем: сырым не подаём.",
    beta: "В бете, уже можно пробовать",
    betaItems: [
      [
        "Доступ с iPhone откуда угодно",
        "Кто войдёт с телефона, работает на всём Mac со всем, что можно агентам. Поэтому это бета. Путь снаружи уже пробовал тот, кто хотел войти без спроса, и ни одного порта Mac не открывает.",
      ],
    ],
    soon: "Скоро",
    soonItems: [["Windows и Linux", "Ядро и страница к Mac не привязаны. Окно, обновления и правила для команд печём заново."]],
  },

  source: "Исходный код на GitHub",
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
          `Скопируй папку \`${product.latin} Backups\` в домашнюю папку нового Mac. При первом запуске ${product.name} найдёт её и вернёт чаты, проекты, роли и историю скиллов. Копии можно держать и в iCloud Drive: тогда на новом Mac покажи эту папку в настройках, «Копии».`,
      },
      {
        id: "files",
        ask: "Можно забрать чаты с собой?",
        answer:
          "Да: настройки, «Копии», «Чаты как файлы». Получится архив, в нём каждый чат отдельным файлом Markdown, в папках по проектам. Его прочтёт любой редактор.",
      },
      {
        id: "where",
        ask: "Куда уходит то, что я пишу?",
        answer:
          "Создателям моделей, как и из терминала. С телефона слова идут к Mac через Tailscale, а уведомления на телефон приносит Apple. Нашего сервера нет, телеметрии нет, а речь превращается в текст прямо на Mac.",
      },
      {
        id: "keys",
        ask: `${product.name} видит мои пароли и ключи?`,
        answer:
          `Входа в подписки он не читает и не хранит, его делают сами программы. Если к файлу с ключами потянется Claude Code или Codex, ${product.name} в обычном режиме сначала спросит тебя. Antigravity читает файлы без вопроса, его об этом можно только попросить.`,
      },
      {
        id: "phone",
        ask: "Как открыть его на iPhone?",
        answer:
          "На Mac включи «Доступ снаружи», один раз понадобится бесплатный аккаунт Tailscale. Потом наведи камеру iPhone на код и подтверди вход лицом. Ни приложения, ни VPN на телефон ставить не нужно, и портов наружу Mac не открывает. Это бета: кто войдёт с телефона, работает на всём Mac со всем, что можно агентам.",
      },
      {
        id: "lost",
        ask: "А если телефон потеряется?",
        answer:
          `Отключи его в разделе «Телефон и доступ», и на нём всё закроется сразу. Mac далеко? Открой свой адрес на любом компьютере, введи пароль и один из восьми кодов восстановления: ${product.name} впустит на час и первым делом спросит, что потерялось. Пароль и коды задаются на Mac заранее, а коды держи на бумаге, не в телефоне.`,
      },
      {
        id: "macs",
        ask: "У меня два Mac. Можно видеть чаты обоих в одном окне?",
        answer:
          "Да. На втором открой в настройках «Телефон и доступ», нажми «Подключить устройство» и скопируй ссылку, а на первом вставь её в поиск. Читать, писать, разрешать и останавливать можно отсюда, а агенты, подписки и файлы останутся на том Mac. Другому компьютеру нужен ещё «Доступ снаружи», другой учётке этого же Mac не нужен.",
      },
      {
        id: "safe",
        ask: "Агент может что-нибудь сломать?",
        answer:
          `Правки, тесты и коммиты идут сами, а файлы можно вернуть такими, какими они были до сообщения. Перед тем, что нельзя отменить или что уходит с Mac, агент спросит: push, публикация, удаление за пределами проекта. Черту можно провести и раньше, в «Границах». Дальше ${product.name} его не пустит: команду за черту он остановит и покажет тебе. Не видно ему одного: что программа делает внутри себя. В Antigravity он не остановит то, что ты сам разрешил там навсегда. Это защита от ошибок, а не стена.`,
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
  download: "Download for Mac",
  needs: "macOS 14 or newer, Apple silicon",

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

  looks: {
    title: "Dresses for\nthe weather",
    words: "Sixteen themes, each with another light by day and by night. Press one, and the whole page changes clothes along with the window.",
    group: "Themes",
    themes: { graphite: "Graphite", newyear: "New Year", stove: "Stove", lake: "Lake", village: "Village", birch: "Birch" },
    day: "Day",
    night: "Night",
    time: "Time of day",
    companion: "Companion",
    companionWords: "Stands on the edge of the field and shows how things are going. Says nothing. There are seventeen in the wardrobe.",
    next: "Who else?",
    heroes: {
      gorynych: product.latin,
      ilya: "Ilya",
      svyatoslav: "Svyatoslav",
      hut: "The hut",
      frog: "The frog",
      cat: "The learned cat",
      wolf: "The grey wolf",
      bear: "Masha and the bear",
      bun: "The runaway bun",
      fish: "The golden fish",
      emelya: "Emelya and the pike",
      sack: "Two from the sack",
      koschei: "Koschei",
      yaga: "Baba Yaga",
      firebird: "The firebird",
      frost: "Father Frost",
      maiden: "The Snow Maiden",
    },
    moods: { works: "At work", needed: "Needs you", done: "Done", spent: "Out of its limit", sleeps: "Night" },
    picture: "The window with a chat in the New Year theme: a fir and a snowman beside the field, the Snow Maiden on its edge.",
  },
  deeds: {
    title: "All gingerbread,\nno stick",
    words: "Each one is earned by real work and jokes about it on its back. An icon or a theme comes with every one. Take any of them into your hand. Biting is fine too.",
    names: {
      fish: "The golden fish",
      head: "Cut one off, another grows",
      check: "Trust, but verify",
      turnip: "The turnip",
      thirty: "Thirty-three warriors",
      bun: "The runaway bun",
    },
  },
  news: {
    title: "Fresh from the oven",
    words: "The last five trays, all ready for download.",
    list: "What is new",
    items: {
      mind: [
        "Max: put your thinking cap on",
        "Claude Code itself keeps Max only until the session ends. Here one press is enough, in this chat or in all of them at once. Each of the three heads has stairs of its own, and beside the field you see which model will answer and how hard it will think.",
        "Press Max.",
      ],
      history: [
        "History: who’s been sitting in my chair",
        "Every commit says who has made it, on which branch and in which chat. What is not committed yet is there as well, together with whoever sits over it. And if it was Goldilocks, it says so.",
        "Press any of them.",
      ],
      vpn: [
        "Kill switch: red light, green light",
        "Your VPN drops: the agents stop in the middle of a word. It is back: they finish the sentence. Want it stricter? Until it is back, macOS also keeps the sites of Anthropic and OpenAI closed, or the whole internet.",
        "Try it: the shield at the top, in the menu bar.",
      ],
      task: [
        "A GitHub task knows where to go",
        "The king said: go I know not where, fetch I know not what. A task from GitHub knows both: into a new chat it brings its project, its working copy and the first words. One tick, and every task gets a new copy with a branch of its own.",
        "Press any of them.",
      ],
      desk: [
        "A companion on the desktop",
        "Let him out, and he stands on the Dock, over the windows, silent until something has changed. Give him a task without leaving the program you are in. What can be undone is allowed right there, for everything else he leads into the chat.",
      ],
    },
    stop: "in the middle of a wo",
    all: "All releases on GitHub",
  },
  desk: {
    menu: ["Safari", "File", "Edit", "View", "History", "Bookmarks", "Window", "Help"],
    ours: ["Chat", "Edit", "View", "Window", "Help"],
    time: ["Thu Dec 24", "2:39\u202fPM"],
    day: "Thu",
    shop: "Clay & Smoke",
    ways: ["Catalog", "Delivery"],
    mug: "A mug that remembers its kiln",
    more: "We fire with wood, so no two are alike.",
    choose: "Choose a mug",
    shelf: [["Smoke", "$38"], ["Ash", "$34"], ["Coal", "$42"]],
    chat: "The cart loses items",
    asks: "Claude asks for permission",
    command: "git push -u origin guest-cart",
    over: "Claude has finished",
    allow: "Allow",
    deny: "Deny",
    open: "Open",
    goOn: "Go on",
    close: "Close",
    he: "The companion: give him a task",
    again: "New chat",
  },
  out: {
    let: "Let him out onto this page",
    label: "The companion",
    hide: "Hide the companion",
    hello: ["The companion", "he is out", "On the desktop he stands like this: over everything, and silent until something has changed."],
    end: ["The page", "you are needed", "You have read it to its end. From here on it does not go without you."],
    goOn: "Go on",
    later: "Later",
  },
  tea: {
    title: "And with the tea",
    sounds: ["Sounds", "A gusli: an agent waits for you. A bell: all done. A clay pot: it went wrong."],
    listen: "Listen",
    tunes: { strum: "Gusli", bell: "Bell", pot: "Clay pot" },
    items: [
      ["Dictation right in the field", "The words appear while you are still speaking, about a second behind you. The sound never leaves your Mac."],
      ["If it crashes, it opens again and says why", "And goes on: the agent takes up the answer from the same place. After a restart of the Mac as well."],
      ["The green squares of GitHub in your profile", "How much was done today, in a week and in a year. No need to water them."],
      ["An eye on the servers", "Address, memory and Docker containers stand beside the chat. And on your phone localhost opens the site itself, straight from your Mac."],
      ["Files beside the chats", "The project as a tree at the side, and you see who has changed what. Change a message, and the files are as they were before it."],
      ["Chats of another Mac in the same list", "Paste a link from there. You write and allow from here, agents and files stay there."],
      ["Boundaries for an agent", "You draw the line: a command beyond it is not run but shown to you."],
      ["On a schedule", "Every morning, on weekdays, or right now with one press."],
      ["A foreign project asks first", "Its hooks, servers and helper commands wait for your yes."],
      ["What a task has brought", "What came of it, what to check and what to decide. Tick a line, or say what is wrong with it."],
      ["In from a computer that is not yours", "Type the letters there that your phone shows. In an hour the computer has forgotten everything."],
    ],
  },
  oven: {
    title: "Still in the oven",
    words: "No dates: nothing leaves the oven raw.",
    beta: "In beta, ready to be tried",
    betaItems: [
      [
        "Your iPhone, from anywhere",
        "Whoever gets in from a phone works on the whole Mac, with everything the agents may do. That is why it is a beta. The way from outside was tried by somebody who wanted to get in, and no port is open.",
      ],
    ],
    soon: "Soon",
    soonItems: [["Windows and Linux", "The core and the page are not tied to the Mac. The window, the updates and the rules for commands are baked anew."]],
  },

  source: "Source code on GitHub",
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
          `Copy the folder \`${product.latin} Backups\` into the home folder of the new Mac. At its first start ${product.latin} finds it and brings back chats, projects, roles and the history of your skills. The copies can also be kept in iCloud Drive: on the new Mac choose that folder in Settings, “Copies”.`,
      },
      {
        id: "files",
        ask: "Can I take my chats away?",
        answer:
          "Yes: Settings, “Copies”, “Chats as files”. You get an archive with every chat as a Markdown file, in folders by project. Any editor reads it.",
      },
      {
        id: "where",
        ask: "Where does what I write go?",
        answer:
          "To the makers of the models, as from a terminal. Words from your phone reach the Mac through Tailscale, and notices on the phone are brought by Apple. There is no server of ours and no telemetry, and speech becomes text right on your Mac.",
      },
      {
        id: "keys",
        ask: `Does ${product.latin} see my passwords and keys?`,
        answer:
          `It does not read or keep the sign-ins of your subscriptions, the programs do that themselves. When Claude Code or Codex reaches for a file with keys, ${product.latin} asks you first in its usual mode. Antigravity reads files without a question, so it can only be asked not to.`,
      },
      {
        id: "phone",
        ask: "How do I open it on my iPhone?",
        answer:
          "Turn on “Access from anywhere” on the Mac, which needs a free Tailscale account once. Then point the camera of the iPhone at the code and confirm with your face. There is no app and no VPN to install on the phone, and the Mac opens no ports. This is a beta: whoever gets in from the phone works on the whole Mac, with everything the agents may do.",
      },
      {
        id: "lost",
        ask: "What if I lose my phone?",
        answer:
          `Disconnect it under “Phone and access”, and everything on it closes at once. The Mac is far away? Open your address on any computer and type your password and one of the eight recovery codes: ${product.latin} lets you in for an hour, and the first thing it asks is what was lost. You set the password and the codes on the Mac beforehand. Keep the codes on paper and not in the phone.`,
      },
      {
        id: "macs",
        ask: "I have two Macs. Can I see the chats of both in one window?",
        answer:
          "Yes. On the second one open “Phone and access” in the settings, press “Connect a device” and copy the link. On the first one paste it into the search. You read, write, allow and stop from here, and the agents, subscriptions and files stay on that Mac. Another computer also needs “Access from anywhere”, another account of this Mac does not.",
      },
      {
        id: "safe",
        ask: "Can an agent break something?",
        answer:
          `Edits, tests and commits go on by themselves, and files can be put back to how they were before a message. An agent asks before what cannot be undone or leaves your Mac: a push, a publish, a deletion outside of the project. You can draw the line earlier, in “Boundaries”. ${product.latin} lets no agent past it: a command that goes too far is stopped and shown to you. One thing it cannot see: what a program does inside itself. In Antigravity it does not stop what you have allowed there for good. This helps against mistakes and is no wall.`,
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
