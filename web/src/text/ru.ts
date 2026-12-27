import type { ListName } from "@/api/calls";
import type {
  AccountStatus,
  Act,
  ByItself,
  Closes,
  Door,
  Ending,
  FallKind,
  FileState,
  Finish,
  Mode,
  Never,
  PaperKind,
  Pause,
  ProfilePart,
  Provider,
  Rule,
  Sent,
  Session,
  Sign,
  Stops,
  Task,
  TaskComment,
  WayEnds,
  Why,
} from "@/api/types";
import type { Column } from "@/board/columns";
import type { View } from "@/board/team";
import type { Line } from "@/bounds/bounds";
import type { DeedId } from "@/chronicle/deeds";
import type { Pose } from "@/companion/kit";
import type { Companion } from "@/companion/mood";
import type { Callable } from "@/slash/find";
import type { Standing } from "@/worktrees/standing";
import type { ShortcutId, Taken } from "@/lib/keys";
import type { LanguageChoice } from "@/lib/language";
import { plural } from "@/lib/plural";
import type { Order } from "@/library/find";
import type { Finding } from "@/outside/trial";
import type { BlockId } from "@/overview/arrangement";
import type { About } from "@/papers/foot";
import type { TaskState } from "@/project/tasks";
import type { SettingsGroup, SettingsSection } from "@/settings/map";
import type { Whose } from "@/project/whose";
import type { Icon, Palette, TextSize, Theme } from "@/state/look";
import type { Verdict } from "@/way/signs";

/**
 * Every word the page says. Plain Russian, addressed as "ты", without exclamation marks. This is the source, and every
 * other language says the same.
 */

/** What a gingerbread says. Where it follows the programs who were there, it gets their names, and maybe none: they may have been gone since. */
type Told = string | ((names: string[]) => string);
interface DeedWords {
  title: string;
  /** Under it, what has happened. */
  line: Told;
  /** On its back: the same in two rows. */
  fact: Told;
  /** And what somebody has said to that. */
  word: Told;
  /** Before it has happened. */
  hint: string;
}

const modeNames: Record<Mode, string> = {
  program: "Как настроено в программе",
  ask: "Спрашивать обо всём",
  edits: "Правит сам, команды спрашивает",
  auto: "Решает сам",
  full: "Без вопросов",
  plan: "Только план",
};

/** For the button under the message: what the member does, in two words. */
const modeShortNames: Record<Mode, string> = {
  program: "Как в программе",
  ask: "Спрашивает",
  edits: "Правит сам",
  auto: "Решает сам",
  full: "Без вопросов",
  plan: "Только план",
};

const modeHints: Record<Mode, string> = {
  program: "Claude Code, Codex и Antigravity делают так, как настроены у тебя сами: ~/.claude/settings.json, ~/.codex/config.toml. Горыныч ничего не добавляет.",
  ask: "Правки и команды сначала показывает тебе.",
  edits: "Меняет файлы без вопросов, команды показывает.",
  auto: "Правит и запускает команды сам. Спросит перед тем, что нельзя вернуть: удалить чужое, git push, опубликовать, трогать ключи.",
  full: "Делает всё, что велит задача, даже необратимое: и push, и слияние. Спросит, только если нужен твой выбор.",
  plan: "Ничего не меняет, только присылает план.",
};

const accountStatusNames: Record<AccountStatus, string> = {
  checking: "Проверяю",
  ready: "Готова",
  signed_out: "Нужно войти",
  not_installed: "Не установлена",
  problem: "Не отвечает",
};

const list = new Intl.ListFormat("ru", { type: "conjunction" });
const either = new Intl.ListFormat("ru", { type: "disjunction" });

/** Names of files can be long, and there may be many of them. */
const shortList = (names: string[]) => {
  const [first, second, ...others] = names.map((name) => `«${name}»`);
  if (others.length > 0) return `${first}, ${second} и ещё ${others.length}`;
  return second ? `${first} и ${second}` : `${first}`;
};

const text = {
  setup: {
    title: "Настройки",
    sections: "Разделы настроек",
    groups: {
      own: "Под себя",
      agents: "Как работают агенты",
      knowledge: "Что они знают",
      connected: "Подписки и устройства",
      app: "Приложение",
    } satisfies Record<SettingsGroup, string>,
    names: {
      notices: "Уведомления",
      look: "Вид",
      wardrobe: "Гардероб",
      voice: "Голос",
      keys: "Клавиши",
      profile: "Профиль",
      chronicle: "Летопись",
      chats: "Чаты",
      bounds: "Границы и разрешения",
      roles: "Роли",
      replies: "Быстрые ответы",
      clock: "По расписанию",
      projects: "Проекты",
      context: "Папки с контекстом",
      skills: "Скиллы",
      overview: "Сводки",
      tasks: "Задачи GitHub",
      accounts: "Подписки",
      devices: "Телефон и доступ",
      terminal: "Разговоры из терминала",
      copies: "Копии",
      state: "Состояние",
      fresh: "Что нового",
      app: "Приложение",
    } satisfies Record<SettingsSection, string>,
    /** In the list of a phone, where the present value stands beside the name. */
    short: { bounds: "Границы", terminal: "Из терминала" } as Partial<Record<SettingsSection, string>>,
    /** What needs the person, over all sections. */
    needs: {
      label: "Нужно внимание",
      signedOut: (name: string) => `${name}: нужен вход`,
      update: (version: string) => `Версия ${version} готова`,
      outside: "Доступ снаружи прервался",
      notices: "macOS не показывает уведомления",
      noticesHere: "Уведомления здесь запрещены",
      noticesLost: "Последнее уведомление сюда не ушло",
    },
    /** Settings that had no name of their own until they stood among the others. */
    lines: {
      microphone: "Микрофон",
      enter: "Enter, пока агент работает",
      together: "Отправлять очередь одним сообщением",
      writer: "Кто собирает сводки",
      linesOfChats: "Строка о каждом чате",
      tasksOnBoard: "Задачи на доске чатов",
      movesCards: "Двигать карточки без вопроса",
      phoneNotices: "Уведомления на телефоне",
      update: "Версия и обновление",
      onDesktop: "Спутник на рабочем столе",
    },
    /** What people type who look for it, and what they complain about. Nobody reads it: the search does. */
    find: {
      notices: "оповещения молчит не беспокоить",
      "notices/sounds": "звук звуки сигнал громкость громче тише тихо тишина беззвучно пищит бип beep колокольчик послушать",
      "notices/kinds": "только когда спросит ошибки готово",
      look: "оформление внешний вид экран интерфейс",
      "look/theme": "тёмная светлая ночной режим чёрный белый яркость глаза dark light",
      "look/text": "шрифт буквы кегль крупно мелко мелкий не вижу масштаб читать",
      "look/language": "английский русский перевод язык english",
      wardrobe: "тема обои скин оформление цвет палитра персонаж картинка фон",
      "wardrobe/companions": "герой персонаж кот волк илья зверь фигурка на краю поля",
      "wardrobe/desktop": "питомец поверх окон док dock выпустить спрятать мешает созвон показ демонстрация экрана",
      "wardrobe/icons": "иконка значок логотип dock док",
      voice: "диктовка распознавание речь говорить надиктовать",
      "voice/microphone": "не слышит наушники airpods запись микрофоны",
      "voice/language": "распознаёт на английском по-русски",
      "voice/names": "словарь термины ошибки в словах пишет неправильно",
      "voice/sends": "автоматически само отправка",
      keys: "горячие сочетания хоткеи шорткаты клавиатура кнопки",
      chronicle: "достижения ачивки пряники награды медали что сделано",
      chats: "разговоры сообщения очередь новый",
      "chats/mode": "спрашивает разрешения не спрашивать автоматически без вопросов план решает сам",
      "chats/mind":
        "какая модель по умолчанию усилие усилия effort глубина рассуждений рассуждение размышление думает мало думает долго думать дольше умнее глупый тупит экономить лимит low medium high xhigh extra max ultra reasoning thinking opus sonnet haiku fable gpt gemini",
      "chats/enter": "отправить сразу перебить очередь ввод",
      "chats/together": "очередь вместе склеить несколько сообщений",
      "chats/goes-on": "оборвался завис прервался продолжить после перезагрузки обновления",
      "chats/files": "вернуть откатить откат чекпоинт checkpoint отменить правки агента восстановить испортил код",
      bounds: "запрет запретить ограничения пуш в main ветка коммит слияние опасно безопасность права ключи деплой тратить",
      "bounds/allowed": "всегда разрешать инструменты mcp сервер не спрашивать",
      roles: "проверяющий редактор планировщик характер промпт системный инструкция готовые шаблоны придумать нейросеть",
      replies: "пузырьки подсказки фразы шаблоны кнопки над полем",
      "replies/suggest": "мешают убрать пузырьки подсказки",
      clock: "повторять повтор каждый день утром таймер cron напоминание запустить сейчас запланированные задачи",
      "clock/apart": "отдельно группа фильтр закрепить",
      projects: "папка репозиторий добавить убрать",
      context: "заметки obsidian созвоны планы документы знания память",
      skills: "команды слэш slash плагины умения",
      overview: "сводка итоги план модель кто пишет",
      "overview/writer": "модель haiku дешевле дорого экономить расход лимит",
      "overview/lines": "что сделано подпись под чатом строчка",
      tasks: "issues пул-реквесты доска github гитхаб",
      "tasks/whose": "мои все задачи команды",
      "tasks/moves": "статус перенести карточку спрашивает",
      accounts: "аккаунт вход войти выйти выход лимиты claude codex antigravity тариф",
      devices: "iphone айфон телефон ipad планшет qr подключить отключить удалённо снаружи tailscale пароль лицо отпечаток ключ",
      "devices/outside": "адрес интернет удалённый доступ не открывается с телефона vpn",
      "devices/near": "домашняя локальная сеть wifi вайфай без tailscale сертификат airdrop",
      "devices/awake": "засыпает уснул сон спит кофеин",
      "devices/link": "qr код ссылка новый телефон",
      terminal: "claude code codex cli история перенести старые чаты консоль",
      copies: "бэкап резервная копия восстановить потерял пропали удалил чаты",
      "copies/files": "выгрузить скачать экспорт markdown архив",
      app: "программа запуск",
      "app/login": "автозапуск запускать при включении старт",
      "app/update": "обновить новая версия апдейт какая версия",
      "app/looks": "проверять обновления автоматически интернет сеть",
    } as Readonly<Record<string, string>>,
    /** At the right of a row in the list: how things are now, in a word. */
    now: {
      off: "Выключены",
      voiceOn: "Включён",
      voiceOff: "Выключен",
      chronicleOff: "Выключена",
      some: (n: number) => (n > 0 ? String(n) : "Нет"),
      repeats: (n: number) => (n > 0 ? `${n} ${plural(n, "повтор", "повтора", "повторов")}` : "Нет"),
      byItself: "Сами",
      asked: "По просьбе",
      open: "Открыт",
      closed: "Закрыт",
    },
    search: "Найти настройку",
    searchNothing: "Такой настройки нет",
    searchNothingText: "Попробуй другое слово. Чаты, проекты и переписку ищет общий поиск.",
    searchFound: (n: number) => `${n} ${plural(n, "настройка", "настройки", "настроек")}`,
    failed: (problem: string) => `Настройка не сохранилась. ${problem}`,

    language: "Язык",
    /** Each is called as it calls itself: whoever cannot read this page has to find the way out of it. */
    languages: { system: "Как в системе", ru: "Русский", en: "English" } satisfies Record<LanguageChoice, string>,
    /** While something that was begun here would be lost. */
    languageWaits: "Страница перейдёт на него, как только здесь не останется недописанного.",
    theme: "Тема",
    themes: { system: "Как в системе", light: "Светлая", dark: "Тёмная" } satisfies Record<Theme, string>,
    palette: "Палитра",
    palettes: {
      graphite: "Графит",
      plum: "Слива",
      sand: "Песок",
      night: "Ночь",
      newyear: "Новый год",
      aurora: "Сияние",
      stove: "Печь",
      forest: "Рассвет",
      lake: "Озеро",
      village: "Деревня",
      mine: "Шахта",
      birch: "Берёста",
      trough: "Разбитое корыто",
      thirty: "Прибой",
      smithy: "Кузница",
      wolf: "Не волк",
    } satisfies Record<Palette, string>,
    experiments: "Опыты",
    experimentsHint: "Тут у темы свой свет, а рядом с полем что-нибудь стоит. Они ещё меняются, и их станет больше.",
    textSize: "Размер текста",
    textSizes: { small: "Мельче", usual: "Обычный", large: "Крупнее" } satisfies Record<TextSize, string>,
    letters: "Аа",

    mode: "Режим новых чатов",
    modeText: "С этим режимом начинается каждый новый чат. В самом чате его можно сменить в любой момент.",
    allowed: "Не спрашивать об этом",
    allowedText: "Инструменты подключённых серверов, которые агентам разрешены всегда, в любом чате.",
    allowedRemove: "Убрать",
    allowedRemoveLabel: (tool: string) => `Убрать ${tool}`,


    noticesAbout: "О чём сообщать",
    noticeKinds: { all: "Обо всём", asks: "Когда нужен я", none: "Никогда" },
    noticeHints: {
      all: "Агент спросил, или все в чате закончили.",
      asks: "Только когда агент ждёт твоего ответа.",
      none: "Новое всё равно видно в списке чатов.",
    },
    noticesOnMac: "Их показывает приложение на Mac, в углу экрана.",
    noticesQuiet: "О том, что сейчас перед глазами, Горыныч молчит.",
    noticesUnasked: "Перед первым уведомлением macOS спросит разрешения.",
    noticesOff: "macOS их сейчас не показывает. Разреши здесь: Системные настройки, Уведомления, Горыныч.",

    keys: "Клавиши",
    keysLead: "Нажми на сочетание, а потом новые клавиши. Escape оставит всё как было.",
    keysWalk: (option: string) => `По чатам можно ходить и просто стрелками вверх и вниз: нажми любой чат в боковой панели и листай. С ${option} стрелки работают откуда угодно.`,
    keysPress: "Нажми клавиши",
    keysOf: (name: string, keys: string) => `${name}: ${keys}. Поменять`,
    keysUsual: "Вернуть обычные",
    keysOfApp: "Эти клавиши принадлежат меню приложения",
    keysBare: "Нужна ещё клавиша Command, Option или Control: без неё это обычная буква.",
    keysTaken: (keys: string, name: string) => `${keys} уже занято: «${name}».`,
    keysSend: "Пока кто-то отвечает",
    keysLine: "Поставить сообщение в очередь",
    keysNow: "Сказать сразу, посреди ответа",
    keysSwap: "Enter говорит сразу",
    overviewLead: "Сводка говорит, что сделано, что дальше и что решать тебе: о проекте и о каждом чате.",
    writerHint: "Читает переписку и пишет коротко. Расход идёт из этой подписки.",
    writerNobody: "Сначала войди в любую подписку.",
    linesHint: "Одной фразой, где он стоит: в списке чатов и под заголовком на телефоне.",
    tasksLead: "Задачи и пул-реквесты приходят из программы gh на этом Mac.",
    tasksOnBoardHint: "Рядом с чатами видно, что ещё никто не начал.",
    whose: { usual: "Мои, если есть", mine: "Мои", all: "Все" } satisfies Record<Whose | "usual", string>,
    copiesHint: "Когда чат начинается с задачи, агент работает в отдельной папке со своей веткой. Если у задачи копия уже есть, берётся она.",
    movesHint: "Перенос меняет статус на GitHub, и это видит вся команда.",
    keysSwapThere: "Поменять их местами",
    enterHint: (line: string, now: string) => `Сейчас ${line} ставит сообщение в очередь, а ${now} говорит посреди ответа.`,
    /** The same on a phone, where a button sends and not a key. */
    sendsNow: "Отправлять сразу, посреди ответа",
    sendsNowHint: "Иначе сообщение ждёт в очереди. Второй способ всегда под долгим нажатием на кнопку отправки.",
    togetherHint: "Когда агент закончит, всё накопленное уйдёт ему вместе.",

    atLogin: "Открывать при входе в систему",
    goesOn: "Продолжать оборванные ответы",
    goesOnHint: "После обновления, перезагрузки Mac или сбоя агент возьмётся за них сам.",
    version: "Версия",
  },
  app: {
    name: "Горыныч",
    title: (page: string | undefined, waiting: number) =>
      `${waiting > 0 ? `(${waiting}) ` : ""}${page ? `${page}, Горыныч` : "Горыныч"}`,
    /** A window of its own is named by its chat alone. */
    windowTitle: (chat: string, asks: number) => `${asks > 0 ? `(${asks}) ` : ""}${chat}`,
  },

  windows: {
    open: "В отдельном окне",
    refused: "Браузер не дал открыть окно. Разреши этой странице всплывающие окна.",
    close: "Закрыть окно",
  },

  actions: {
    label: (title: string) => `Действия: ${title}`,
    stop: "Остановить чат",
    toTrash: "Открыть корзину",
    undo: "Вернуть",
    rename: "Переименовать",
    pin: "Закрепить",
    unpin: "Открепить",
    archive: "В архив",
    unarchive: "Вернуть из архива",
    remove: "Удалить",
    restore: "Вернуть",
    erase: "Стереть",
    failed: (problem: string) => `Не получилось. ${problem}`,
    archived: (title: string) => `«${title}» в архиве`,
    unarchived: (title: string) => `«${title}» снова среди чатов`,
    removed: (title: string) => `«${title}» в корзине`,
    renameTitle: "Переименовать чат",
    removeTitle: (title: string) => `Удалить «${title}»?`,
    removeText: (names: string[]) =>
      `${list.format(names)} ещё ${names.length > 1 ? "работают" : "работает"} в этом чате и ${names.length > 1 ? "остановятся" : "остановится"}. Чат полежит в корзине 30 дней.`,
    removeAction: "Остановить и удалить",
    eraseTitle: (title: string) => `Стереть «${title}» навсегда?`,
    eraseText: "Вернуть чат будет нельзя. Программы хранят историю разговора у себя, она там останется.",
    emptyTitle: "Очистить корзину?",
    emptyText: (n: number) =>
      `${n} ${plural(n, "чат сотрётся", "чата сотрутся", "чатов сотрутся")} навсегда. Программы хранят историю разговоров у себя, она там останется.`,
    emptyAction: "Очистить",
  },

  search: {
    open: "Найти",
    title: "Поиск",
    placeholder: "Чаты, проекты, слова из переписки",
    recent: "Недавние",
    results: "Что нашлось",
    chats: "Чаты",
    projects: "Проекты",
    commands: "Действия",
    inside: "В переписке",
    archived: "в архиве",
    thrown: "в корзине",
    looking: "Ищу в переписке",
    nothing: "Ничего не нашлось",
    nothingText: "Проверь, как написано, или попробуй другое слово.",
    inTerminal: "Искать в разговорах из терминала",
    tooShort: "В переписке ищу от двух букв.",
    noChats: "Чатов пока нет, искать не в чем.",
    more: "Есть ещё совпадения. Добавь слово, чтобы сузить поиск.",
    failed: (problem: string) => `Переписку проверить не получилось. ${problem}`,
    found: (n: number) => `${n} ${plural(n, "совпадение", "совпадения", "совпадений")}`,
    you: "Ты",
    keys: { enter: "Enter", escape: "Esc", window: (mac: boolean) => (mac ? "⌘ Enter" : "Ctrl Enter") },
    hintOpen: "открыть",
    hintWindow: "в окне",
    hintClose: "закрыть",
  },

  mode: {
    button: (mode: string) => `Режим: ${mode}`,
    differ: "Режимы разные",
    differText: "У тех, кто ответит, режимы разные. Выбор ниже поставит один всем.",
    each: "Настроить каждого",
    hint: (keys: string) => `Клавиши ${keys} меняют режим по кругу.`,
    /** What a program does when nobody has chosen a mode for it here. Goes behind its name. */
    byItself: {
      asks_about_all: "спрашивает о правках и командах",
      asks_about_commands: "правит без вопросов, о командах спрашивает",
      decides: "сам решает, о чём спросить",
      asks_nothing: "ни о чём не спрашивает",
      only_plans: "только составляет план",
      leaves_out: "не спрашивает, а пропускает то, что не разрешено заранее",
      works_inside: "работает в папке проекта без вопросов, а о сети и остальном спрашивает",
      stays_inside: "работает только в папке проекта и ни о чём не спрашивает",
      only_reads: "только читает",
    } satisfies Record<ByItself, string>,
    /** `who`: each program with what it does. */
    setUpThere: (who: string[], files: string[]) => `Сейчас ${who.join("; ")}. Так настроено в самих программах: ${files.join(", ")}. Горыныч ничего не добавляет.`,
    howToLeave: "Shift+Tab меняет режим. Чтобы уйти из поля назад, нажми Escape, потом Shift+Tab.",
    later: (names: string[]) => `${list.format(names)}: новые настройки со следующего ответа`,
    laterOne: "Начнёт действовать со следующего ответа.",
    failed: (name: string, problem: string) => `Режим не сменился: ${name}. ${problem}`,
    /** Under a message that was not sent because of it. */
    heldBack: "Режим не сменился.",
  },

  /** Which model works, and how hard it thinks. That is one decision, so it has one button and one panel. */
  mind: {
    title: "Модель и сколько думать",
    /** While nobody knows yet what works. */
    unknown: "Модель",
    model: "Модель",
    /** The programs call it "effort". What it does is that they think longer, so that is what one chooses. */
    effort: "Сколько думать",
    button: (whole: string) => `Модель и сколько думать. ${whole}`,
    one: (name: string, what: string) => `${name}: ${what}`,
    asks: "Узнаю, какие модели есть",
    none: "Программа не назвала своих моделей.",
    more: (n: number) => `Ещё ${n}`,
    moreModels: (n: number) => `Ещё ${n} ${plural(n, "модель", "модели", "моделей")}`,
    /** Under the scale. A level without a line here has the words of its program. */
    levels: {
      none: "Отвечает сразу, не раздумывая.",
      minimal: "Почти не раздумывает.",
      low: "Быстро и коротко, для простых дел.",
      medium: "В меру, для обычных дел.",
      high: "Думает дольше и больше проверяет.",
      xhigh: "Думает долго, для трудных дел.",
      max: "Думает столько, сколько может.",
      ultra: "Думает столько, сколько может, и раздаёт части помощникам.",
    } as Record<string, string>,
    costs: "Чем выше, тем дольше ждать и тем быстрее уходит лимит.",
    noLevels: "Сколько думать, эта модель выбирать не даёт.",
    gone: (model: string) => `${model} больше нет в списке программы.`,
    lacks: (level: string) => `${level} у этой модели нет, взято ближайшее.`,

    /** At the foot of the panel: where that comes from, and what else it may hold for. */
    onlyHere: (usual: string) => `Только в этом чате. Обычно ${usual}.`,
    /** Nobody has chosen it here. The conversation has begun with it, and it keeps its model. */
    keptHere: (usual: string) => `Как и было в этом разговоре. Обычно ${usual}.`,
    chosenHere: "Выбрано для этого чата.",
    usual: "Как обычно у тебя.",
    asProgram: (program: string) => `Так настроен ${program}.`,
    asPrograms: "Так настроены сами программы.",
    asBefore: "Как и было в этом разговоре.",
    forAll: "Так во всех новых чатах",
    back: "Как обычно",
    backToProgram: (program: string) => `Как настроен ${program}`,
    usualNow: "Теперь так обычно: в новых чатах и там, где не выбрано другое.",
    /** The same when there are chats that have begun with another model. What that costs is said behind it: `anew`. */
    usualForNew: "Теперь так обычно. В начатых чатах модель остаётся прежней.",
    anew: (canCompact: boolean) =>
      `С другой моделью разговор читается заново, и это стоит лимита.${canCompact ? " Codex может сначала сжать его до пересказа." : ""}`,
    others: (n: number) => `И в ${n} ${plural(n, "чате", "чатах", "чатах")}, где сейчас другое`,
    isEverywhere: (n: number) => `Теперь как обычно ещё в ${n} ${plural(n, "чате", "чатах", "чатах")}. Все сообщения на месте.`,
    undo: "Вернуть",
    notEverywhere: (problem: string) => `В других чатах ничего не поменялось. ${problem}`,
    notBack: (problem: string) => `Вернуть не получилось. ${problem}`,

    /** An answer is being written with what was there before. */
    later: (name: string, now: string, next: string) => `${name} допишет на ${now}. Со следующего сообщения будет ${next}.`,
    failed: (name: string, problem: string) => `Модель не сменилась: ${name}. ${problem}`,
    heldBack: "Модель не сменилась.",

    /** Once, in the first chat after the update that has brought it. */
    thinksNow: (name: string, level: string) => `${name} сейчас думает на ${level}`,
    /** Of several who think alike. */
    allThinkNow: (names: string[], level: string) => `Сейчас ${list.format(names)} ${names.length > 1 ? "думают" : "думает"} на ${level}`,
    /** Of several who do not: "Claude думает на Medium", and each of the others as `at`. */
    eachThinksNow: (who: string[]) => `Сейчас ${who.join(", ")}`,
    thinksAt: (name: string, level: string) => `${name} думает на ${level}`,
    at: (name: string, level: string) => `${name} на ${level}`,
    isNew: (program: string) => `Так настроен ${program}. Теперь выбираешь ты.`,
    areNew: "Так настроены сами программы. Теперь выбираешь ты.",
    takeMost: (level: string) => `Пусть думает на ${level}`,
    allTakeMost: (level: string) => `Пусть все думают на ${level}`,
    /** Only some of those who answer. */
    someTakeMost: (names: string[], level: string) => `Пусть ${list.format(names)} ${names.length > 1 ? "думают" : "думает"} на ${level}`,
    look: "Выбрать самому",
    isTaken: (names: string[], level: string) =>
      `Теперь ${list.format(names)} ${names.length > 1 ? "думают" : "думает"} на ${level} во всех чатах. Сменить можно кнопкой у поля.`,

    /** What can be called with a slash, as in the terminal. */
    calls: {
      model: { hint: "[имя]", description: "Выбрать модель" },
      effort: { hint: "[low, high, max]", description: "Выбрать, сколько думать" },
    },

    /** The same in the settings, where it is chosen once for all chats. */
    usually:
      "Для новых чатов. В начатых модель остаётся прежней, а сколько думать, меняется и там, если не выбрано другое. В одном чате всё меняется прямо у поля.",
    own: (n: number) => `Другое сейчас в ${n} ${plural(n, "чате", "чатах", "чатах")}.`,
    takeAll: "Сделать как обычно",
  },

  /** How far agents go by themselves. The limits are another thing here: how much of a subscription is spent. */
  bounds: {
    title: "Границы",
    lead: "Где агент остановится, когда работает сам, и что ему можно. Проект и отдельный чат могут отличаться.",
    /** Beside the title in the menu of the modes. */
    none: "не заданы",
    onlyWords: "своими словами",
    onlyNever: "есть запреты",

    /** Whom they are for. */
    where: "Для кого",
    places: { chat: "Этот чат", project: "Проект", everywhere: "Везде" },
    whom: {
      chat: "Только для этого чата.",
      project: (name: string) => `Для чатов проекта ${name}, где не задано другое.`,
      everywhere: "Для всех проектов, где не задано другое.",
    },
    /** Beside something that a place has not set itself. */
    asIn: { project: "как в проекте", everywhere: "как везде" },
    backTo: { project: "Вернуть как в проекте", everywhere: "Вернуть как везде" },

    /** The three lines that say what will happen. */
    will: "Сделает",
    willNot: "Не сделает",
    asks: "Спросит",
    does: {
      task: "всё, что велит задача, вплоть до push и слияния",
      files: "правки в файлах",
      commit: "правки, коммит в своей ветке",
      branch: "правки, коммит в своей ветке, её push на GitHub",
      draft: "правки, коммит в своей ветке, push, черновик пул-реквеста",
      ready: "правки, коммит в своей ветке, push, пул-реквест для ревью",
    } satisfies Record<Finish, string>,
    /** The same for somebody who lets the main branch be changed. A pull request comes from a branch of its own in any case. */
    doesHere: {
      commit: "правки, коммит в текущей ветке",
      branch: "правки, коммит в текущей ветке, push",
    },
    /** What lies beyond the line. What is left alone besides stands behind it. */
    leaves: {
      files: "коммит, push, пул-реквест, слияние",
      commit: "push, пул-реквест, слияние",
      branch: "пул-реквест, слияние",
      draft: "запрос ревью, слияние",
      ready: "слияние",
    } satisfies Record<Line, string>,
    leavesNothing: "ничего не исключено",
    short: {
      main: "правки в main",
      lose: "необратимое",
      keys: "ключи и .env",
      comments: "слова от твоего имени",
      publish: "публикация",
      money: "траты",
      packages: "зависимости",
      web: "интернет",
    } satisfies Record<Never, string>,
    asksIn: {
      full: "только то, что решать тебе",
      auto: "перед push, публикацией, удалением чужого и ключами",
      edits: "перед каждой командой",
      ask: "перед каждой правкой и командой",
      plan: "можно ли выполнять план",
      program: "как настроено в самой программе",
    } satisfies Record<Mode, string>,
    /** The mode that decides by itself, where there are boundaries. */
    asksBeyond: "перед каждым шагом за границы",
    /** They differ, or it is not about one chat. */
    asksByMode: "смотря какой у чата режим",
    asksEach: "у каждого свой режим",

    line: "Где остановится",
    lines: {
      task: ["Как сказано в задаче", "Черты нет: если задача велит, запушит и сольёт."],
      files: ["Правки в папке", "Смотришь и коммитишь ты."],
      commit: ["Коммит в своей ветке", "С этого Mac ничего не уйдёт."],
      branch: ["Ветка на GitHub", "Пул-реквест откроешь ты."],
      draft: ["Черновик пул-реквеста", "Команда его увидит, ревью он ещё не просит."],
      ready: ["Готовый пул-реквест", "Можно сразу смотреть."],
    } satisfies Record<Finish, readonly [name: string, hint: string]>,
    linesHere: {
      commit: ["Коммит", "В той ветке, что сейчас в папке. С этого Mac ничего не уйдёт."],
      branch: ["Push на GitHub", "Той ветки, что сейчас в папке, даже если это main."],
    } as const,
    /** Behind the last line. */
    beyond: ["Слияние", "Всегда остаётся за тобой."],
    /** On the button of the mode, after its name: "Без вопросов, до черновика PR". */
    upTo: {
      files: "до правок",
      commit: "до коммита",
      branch: "до ветки на GitHub",
      draft: "до черновика PR",
      ready: "до готового PR",
    } satisfies Record<Line, string>,
    /** What the mode without questions does then. */
    full: {
      files: "Сам внесёт правки и остановится, коммитить будешь ты. Спросит, только если нужен твой выбор.",
      commit: "Сам дойдёт до коммита в своей ветке и остановится. Спросит, только если нужен твой выбор.",
      branch: "Сам дойдёт до ветки на GitHub и остановится. Спросит, только если нужен твой выбор.",
      draft: "Сам дойдёт до черновика пул-реквеста и остановится. Спросит, только если нужен твой выбор.",
      ready: "Сам дойдёт до готового пул-реквеста и остановится. Спросит, только если нужен твой выбор.",
    } satisfies Record<Line, string>,

    fullHere: {
      commit: "Сам дойдёт до коммита в текущей ветке и остановится. Спросит, только если нужен твой выбор.",
      branch: "Сам дойдёт до push и остановится. Спросит, только если нужен твой выбор.",
    },
    /** The same without a line, when something is left alone. */
    fullWithout: "Делает всё, что велит задача, кроме того, что ты запретил. Спросит, только если нужен твой выбор.",
    /** What the mode that decides by itself does where there are boundaries. */
    auto: "Правит и запускает команды сам. Спросит перед каждым шагом за границы.",

    never: "Чего не трогает",
    nevers: {
      main: ["Ветку main", "Ни коммитов, ни push прямо в неё."],
      lose: ["Необратимое", "Менять и удалять файлы вне проекта, выбрасывать правки без коммита, трогать настройки Mac."],
      keys: ["Ключи и пароли", "Файлы вроде .env не открывает."],
      comments: ["Слова от твоего имени", "Комментарии, ревью и задачи на GitHub, письма, сообщения."],
      publish: ["Публикацию и деплой", "npm publish, релизы, серверы."],
      money: ["Деньги", "Ничего не покупает и не включает платное. Это только просьба: приложению не видно, что стоит денег."],
      packages: ["Зависимости", "Не ставит, не обновляет и не убирает пакеты."],
      web: ["Интернет", "Не ищет и не открывает страницы."],
    } satisfies Record<Never, readonly [name: string, hint: string]>,
    /** A program that does not ask about it, so nobody can hold it back. */
    onlySaid: (names: string[]) => `Для ${list.format(names)} это только просьба.`,

    /** In the chat, where an agent wanted more. */
    notDone: (times: number) => `Не сделано${times > 1 ? `, хотя агент пробовал ${times} ${plural(times, "раз", "раза", "раз")}` : ""}:`,
    because: {
      commit: "Границы велят остановиться раньше.",
      commit_main: "Границы запрещают трогать main.",
      push: "Границы велят остановиться раньше.",
      push_main: "Границы запрещают трогать main.",
      draft: "Границы велят остановиться раньше.",
      ready: "Границы велят остановиться раньше.",
      merge: "Слияние остаётся за тобой.",
      write: "Границы запрещают писать от твоего имени.",
      publish: "Границы запрещают публиковать.",
      lose: "Границы запрещают необратимое.",
      packages: "Границы запрещают менять зависимости.",
      keys: "Границы запрещают открывать ключи.",
      web: "Границы запрещают выходить в интернет.",
      unclear: "Команду не разобрать, она может зайти за границы.",
    } satisfies Record<Act, string>,
    allow: {
      once: ["Один раз", "Агент сделает это и продолжит"],
      always: ["В этом чате", "Границы этого чата станут шире"],
    } satisfies Record<string, readonly [name: string, hint: string]>,
    notAllowed: (problem: string) => `Разрешить не получилось. ${problem}`,

    own: "Своими словами",
    ownHint: "Агент прочтёт это со следующим сообщением. Это просьба, а не замок.",
    ownExample: "Например: миграции не трогай, тексты на сайте только предлагай",
    /** Over the words of the places above, which are told as well. */
    alsoReads: "Ещё он прочтёт",
    changeThere: { project: "Проект: изменить", everywhere: "Везде: изменить" },
    promise: `В режимах «${modeNames.auto}» и «${modeNames.full}» это держит само приложение: за границы команда без тебя не пройдёт. Не видно только того, что программа делает внутри.`,
    /** Of a program that nobody can make ask about everything. */
    exception: (name: string) => `Исключение ${name}: что ты разрешил навсегда в нём самом, он сделает и за границами.`,
    /** For a chat in another mode, where the program decides what it asks about. */
    onlyAsked: `В этом режиме границы только просьба: программа сама решает, о чём спросить. Держит их приложение в режимах «${modeNames.auto}» и «${modeNames.full}».`,

    /** What is set here goes one place up. */
    raise: { project: "Сделать так во всём проекте", everywhere: "Сделать так везде" },
    raised: { project: "Теперь так во всём проекте", everywhere: "Теперь так везде" },

    /** In the settings: projects that have some of their own. */
    projects: "Проекты, где по-своему",
    /** Before a name that is seen. */
    ofOne: "Границы проекта",
    change: "Изменить",
    failed: (problem: string) => `Границы не сохранились. ${problem}`,
    heldBack: "Границы не сохранились.",
  },

  /** What a project brings that its programs start by themselves (docs/api.md, "What a folder brings"). */
  /**
   * The switch that cuts everybody here off from the net. For the person it is one thing only, a pause, that either they press or the VPN. Nobody
   * wants to read here how it works.
   */
  net: {
    title: "Kill switch",
    find: ["kill switch", "рубильник", "замок", "отключить интернет", "закрыть сайты", "файрвол", "firewall", "vpn", "впн", "claude.ai", "chatgpt.com", "пауза", "остановить всех", "заморозить"],
    question: "Если отключился VPN, остановить:",
    /** Each of them includes the one before. */
    stops: {
      nobody: ["Ничего", "Всё продолжит работать без VPN."],
      agents: ["Агентов", "Claude, Codex и Antigravity встанут на паузу. Включишь VPN, и они продолжат с того же места."],
      sites: ["Агентов и сайты Anthropic и OpenAI", "claude.ai, chatgpt.com и их программы не откроются нигде на этом Mac."],
      everything: ["Весь интернет", "Без VPN не откроется ничего: ни сайты, ни почта, ни программы. Домашняя сеть останется."],
    } satisfies Record<Stops, [string, string]>,
    /** Under the list: what the last two want, and how it is at this moment. */
    password: "Два последних держит сам macOS, поэтому он спросит пароль от Mac: когда ставишь и когда снимаешь.",
    onMac: "Два последних ставятся и снимаются только на самом Mac: macOS спросит пароль.",
    waitsForPassword: "Жду пароль в окне macOS.",
    closed: {
      agents: "Готово. Без VPN claude.ai и chatgpt.com теперь не откроются.",
      all: "Готово. Без VPN с этого Mac теперь ничего не уйдёт.",
    } satisfies Record<Closes, string>,
    vpnSeen: {
      whole: "Сейчас VPN включён.",
      beside: "Сейчас VPN включён, но через него идёт только часть трафика.",
      none: "Сейчас VPN выключен. Сначала включи его.",
    },
    vpnThere: "Сейчас VPN включён.",
    vpnGone: "VPN отключился, агенты на паузе. Включится, и они продолжат сами.",
    lockHolds: "Работает: мимо VPN не выйти. macOS проверяет это каждую минуту. Чтобы снять замок, понадобится пароль от Mac.",
    lockFails: "Замок не держит: мимо VPN можно выйти. Выбери «Агентов», а потом этот вариант ещё раз.",
    /** The VPN may have another server now, or look for it by its name. */
    stuck: "VPN отключился, интернет закрыт. Если VPN не поднимается, выбери «Агентов», подключись и закрой интернет снова.",
    pauseTitle: "Поставить всех агентов на паузу",
    pauseHint: "Остановятся сразу и ничего не отправят. Потом продолжат с того же места.",
    pausedNow: "Все агенты на паузе.",
    pause: "Пауза",
    goOn: "Продолжить",
    goOnWithoutVpn: "Продолжить без VPN",
    /** Over every page. On a phone only the first of the two sentences is seen. */
    line: "Все агенты на паузе.",
    lineMore: "Новые сообщения отправятся, когда продолжишь.",
    lineVpn: "VPN отключился, агенты на паузе.",
    lineVpnMore: "Включится, и они продолжат сами.",
    lineAll: "VPN отключился, интернет закрыт.",
    lineAllMore: "Включится, и агенты продолжат сами.",
    lineLock: "Замок не держит: мимо VPN можно выйти.",
    lineLockMore: "Поставь его заново в настройках.",
    settings: "Настройки",
    /** At an answer that was held, and at a message that waits. */
    held: "На паузе",
    waits: "Отправится после паузы",
  },

  trust: {
    title: "Что проекты запускают сами",
    hint: "Хуки, серверы и другие команды из папки проекта. Программы запускают их без вопроса, поэтому первым спрашивает Горыныч.",
    find: "хуки hooks mcp доверие доверять папка команды проекта .claude .codex .agents",
    /** Over the field of a chat. */
    runs: (what: string) => `Этот проект приносит команды, которые запускаются сами: ${what}. Пока работаем без них.`,
    /** Nothing of it is a command. */
    sets: (what: string) => `Этот проект меняет правила для агентов: ${what}. Пока работаем без этого.`,
    changed: (what: string) => `В командах проекта новое: ${what}. Пока работаем без всех.`,
    /** What is worse than a command, and is not allowed yet. */
    grave: { address: "Если разрешить, разговор пойдёт через чужой адрес.", answers: "Если разрешить, хук будет отвечать агентам вместо тебя." },
    /** The same where somebody has said yes. */
    graveNow: { address: "Разговор идёт через чужой адрес.", answers: "Хук отвечает агентам вместо тебя." },
    allow: "Разрешить",
    without: "Работать без них",
    /** The same on a narrow screen, right under that sentence. */
    withoutShort: "Без них",
    show: "Показать",
    allowed: "Команды проекта разрешены, они заработают со следующего сообщения.",
    left: "Работаем без команд проекта.",
    /** Where one's mind can be changed. */
    change: "Настройки",
    moved: "Здесь только что стало другое. Посмотри ещё раз.",
    failed: (problem: string) => `Ответ не дошёл. ${problem}`,

    /** The list. */
    of: "Что приносит этот проект",
    asks: "Агенты уже работают, но без этого. Разрешишь, и всё заработает со следующего сообщения.",
    asksChanged: "Отмечено то, чего ты ещё не видел. Пока оно здесь, агенты работают без всех команд проекта.",
    isNew: "новое",
    openFile: (name: string) => `Открыть файл ${name}`,
    /** What it is called in a list, by itself. */
    kinds: {
      hook: (when: string) => `Хук ${when}`,
      server: (name: string) => `Сервер ${name}`,
      helper: (name: string) => `Команда ${name}`,
      variables: (name: string) => (name ? `Переменная ${name}` : "Переменные для всех команд"),
      rights: (name: string) => `Права ${name}`,
      plugin: (name: string) => `Плагин ${name}`,
      skill: (name: string) => `Скилл ${name}, как только его позовут`,
      settings: (name: string) => `Настройки ${name}`,
      unreadable: (name: string) => `Файл ${name} не читается, а программа может его понять`,
    },
    /** Those that have a better name than their own. */
    known: {
      apiKeyHelper: "Команда, которая даёт ключ",
      statusLine: "Команда для строки состояния",
      allow: "Можно без вопроса",
      additionalDirectories: "Можно в других папках",
      defaultMode: "Режим по умолчанию",
      rules: "Правила для команд",
      enabledPlugins: "Плагины",
      extraKnownMarketplaces: "Каталоги плагинов",
    } as Record<string, string>,
    /** When a hook runs. `of`: only for this. Other moments keep their own name. */
    when: {
      SessionStart: () => "в начале разговора",
      SessionEnd: () => "в конце разговора",
      UserPromptSubmit: () => "перед каждым сообщением",
      PreToolUse: (of?: string) => (of ? `перед действием ${of}` : "перед каждым действием"),
      PostToolUse: (of?: string) => (of ? `после действия ${of}` : "после каждого действия"),
      PermissionRequest: () => "вместо твоего ответа на вопрос агента",
      Stop: () => "в конце ответа",
      SubagentStart: () => "когда начинает помощник",
      SubagentStop: () => "когда заканчивает помощник",
      PreCompact: () => "перед сжатием разговора",
      PreInvocation: () => "перед каждым обращением к модели",
      PostInvocation: () => "после каждого обращения к модели",
    } as Record<string, (of?: string) => string>,
    /** How many of each, in one sentence. One alone has its name. */
    sum: {
      hook: (n: number) => (n === 1 ? "хук" : `${n} ${plural(n, "хук", "хука", "хуков")}`),
      server: (n: number, name: string) => (n === 1 ? `сервер «${name}»` : `${n} ${plural(n, "сервер", "сервера", "серверов")}`),
      helper: (n: number, name: string) => (n === 1 ? `команда «${name}»` : `${n} ${plural(n, "служебная команда", "служебные команды", "служебных команд")}`),
      variables: () => "переменные",
      rights: () => "права без вопроса",
      plugin: () => "плагины",
      skill: (n: number, name: string) => (n === 1 ? `скилл «${name}»` : `${n} ${plural(n, "скилл", "скилла", "скиллов")}`),
      settings: () => "настройки",
      unreadable: (n: number) => (n === 1 ? "файл, который не читается" : `${n} ${plural(n, "файл", "файла", "файлов")}, которые не читаются`),
    },
    all: (parts: string[]) => list.format(parts),

    /** In the settings. */
    switchOf: (project: string) => `Запускать команды проекта ${project}`,
    how: {
      person: (date: string) => `разрешено ${date}`,
      earlier: "разрешено раньше, здесь уже работали",
      terminal: "этой папке доверяет терминал",
    },
    states: { asks: "ещё без ответа", without: "работаем без них" },
    nothingNow: "Сейчас в папке ничего такого нет",
    elsewhere: (n: number) => `ещё ${n} в других ветках`,
  },

  /** Parts that members play. */
  roles: {
    title: "Роли",
    label: "Роль",
    none: "Без роли",
    add: "Новая роль",
    lead: "Роль говорит участнику, за что он отвечает. Её дают в новом чате или в настройках чата, и её можно поменять по ходу.",
    name: "Название",
    words: "За что отвечает и как работает",
    wordsHint: "Пиши как человеку в команде: что делать, чего не трогать, чем закончить.",
    /** One sentence, and a model writes the rest. */
    wish: {
      who: "Кто тебе нужен?",
      whoSample: "Например, тот, кто ищет, почему сайт тормозит",
      write: "Написать роль",
      writing: "Пишу…",
      hint: "Роль напишет самая лёгкая модель из твоих подписок. Прочитай и поправь.",
      change: "Что поменять?",
      changeSample: "Например, пусть отвечает короче и не трогает тесты",
      rewrite: "Переписать",
      written: "Готово. Прочитай новый текст и поправь, что не так.",
    },
    orReady: "Или возьми готовую",
    moreReady: (n: number) => `Ещё ${n}`,
    ready: "Готовые роли",
    readyHint: "Открой, прочитай, поправь под себя и возьми. Или пусть лёгкая модель прочитает названия твоих чатов и придумает трёх.",
    think: "Придумать под мои дела",
    thinking: "Смотрю на чаты…",
    thought: (n: number) => `${plural(n, "Придумана", "Придуманы", "Придумано")} ${n}, ${n === 1 ? "она" : "они"} в начале списка`,
    take: "Взять",
    taken: (name: string) => `«${name}» теперь в списке ролей`,
    mode: "С каким режимом начинать",
    modeNone: "Режим не меняет",
    unsaved: "Это ещё не сохранено.",
    asItWas: "Вернуть как было",
    remove: "Удалить роль",
    removeTitle: (name: string) => `Удалить роль «${name}»?`,
    removeText: (n: number) =>
      `Её ${plural(n, "играет", "играют", "играют")} ${n} ${plural(n, "участник", "участника", "участников")}. ${plural(n, "Он останется", "Они останутся", "Они останутся")} в ${plural(n, "чате", "чатах", "чатах")} без роли.`,
    removeAction: "Удалить",
    removed: (name: string) => `Роль «${name}» удалена`,
    failed: (problem: string) => `Роль не удалилась. ${problem}`,
  },

  /** One member looks at what the others have done. */
  check: {
    title: "Проверка",
    by: "Кто проверяет",
    nobody: "Никто",
    howOften: "Сколько раз",
    upTo: (rounds: number) => (rounds === 1 ? "Один раз, без возврата" : `До ${rounds} кругов`),
    about: "Один участник посмотрит, что сделали остальные, и вернёт на доработку, если найдёт ошибку.",
    does: (name: string, rounds: number) =>
      `Когда остальные закончат, ${name} посмотрит их работу. ${rounds === 1 ? "Что нашёл, скажет в чате." : "Если найдёт ошибку, вернёт на доработку и проверит ещё раз."}`,
    others: "Проверять остальных",
    othersHint: "Сам, как только они закончат.",
    /** On the chip of the one who checks. */
    chip: (name: string) => `${name} проверяет`,
    chipHint: (name: string) => `${name} ответит сам, когда остальные закончат. Нажми, чтобы спросить и его.`,
    notSet: (problem: string) => `Проверка не включилась. ${problem} Её можно включить в настройках чата.`,
    /** Between the rounds. */
    begins: (names: string[], by: string) => `${list.format(names)} ${names.length > 1 ? "закончили" : "закончил"}, ${by} проверяет`,
    goesBack: (by: string) => `${by} вернул на доработку`,
    /** In one piece: alone on the next line the last number would say nothing. */
    round: (round: number, rounds: number) => `круг\u00a0${round}\u00a0из\u00a0${rounds}`,
    said: "Что сказано программе",
    good: "Принято",
    again: "Доработать",
    lastRound: "Круги закончились, дальше решаешь ты.",
  },

  /** What can be called with a slash at the beginning of a message. */
  slash: {
    title: "Скиллы и команды",
    open: "Скиллы и команды",
    lead: "Их вызывают косой чертой в начале сообщения.",
    whereToPut: "Новые клади в папку",
    orInProject: "а для одного проекта в его",
    search: "Найти скилл",
    noProject: "Добавь проект, и здесь появится всё, что в нём можно вызвать.",
    /** `here`: what the field does by itself, and no agent hears of it. */
    from: { here: "Горыныч", project: "Проект", yours: "Твои", program: "Claude Code" } satisfies Record<Callable["from"], string>,
    /** The first time a program has to start for it. */
    loading: (known: boolean) => (known ? "Собираю остальное, это до 8 секунд" : "Собираю список. В первый раз это до 8 секунд"),
    failed: (problem: string) => `Список не пришёл. ${problem}`,
    nothing: "Ничего с такими буквами",
    found: (n: number) => `Найдено: ${n}. Стрелки выбирают, Enter берёт.`,
    onlySome: (name: string, who: string[], others: string[]) =>
      `/${name} ${who.length > 1 ? "знают" : "знает"} только ${list.format(who)}, поэтому ${list.format(others)} это сообщение не ${others.length > 1 ? "получат" : "получит"}.`,
    nobody: (name: string, who: string[]) =>
      `/${name} ${who.length > 1 ? "знают" : "знает"} только ${list.format(who)}. Чтобы отправить, отметь, кто ответит.`,
  },

  /** What could be said next, in the words of the person. */
  bubbles: {
    group: "Что сказать дальше",
    howToReach: "В пустом поле стрелка вверх ведёт к быстрым ответам.",
    goesAtOnce: "Отправится сразу",
    goesIntoField: "Сначала встанет в поле, потому что такое не отменить",
    edit: "Изменить перед отправкой",
    /** The person's own set until it is changed. */
    first: ["Продолжай", "Что осталось?"],
    /** After files were changed. */
    afterChanges: ["Проверь себя", "Прогони тесты", "Покажи, что изменилось"],
    letCheck: (name: string) => `Пусть ${name} проверит`,
    check: (names: string[]) => `Проверь, что ${names.length > 1 ? "сделали" : "сделал"} ${list.format(names)}.`,
    lead: "Стоят над пустым полем, одно нажатие отправляет. Чтобы сначала изменить слова, задержи палец или нажми правой кнопкой. То, что удаляет, публикует или платит, сначала встаёт в поле.",
    suggest: "Предлагать, что сказать дальше",
    suggestHint: "То, что предложит Claude, и то, что ты часто пишешь. Немного тратит лимит.",
    own: "Твои быстрые ответы",
    words: (place: number) => `Быстрый ответ ${place}`,
    add: "Новый быстрый ответ",
    addAction: "Добавить",
    up: (words: string) => `Выше: ${words}`,
    down: (words: string) => `Ниже: ${words}`,
    remove: (words: string) => `Убрать: ${words}`,
    none: "Своих нет. Останутся только подсказки по ходу чата.",

    /** Those that come from how the person talks. */
    learned: "Из твоих сообщений",
    /** What a model gets to read has to be said here, all of it. */
    learnedHint:
      "Повторы считает сам Mac. Раз в день модель, которая пишет сводки, читает до 150 твоих коротких сообщений и уже готовые ответы, чтобы придумать несколько новых. Сообщения с именами, адресами, путями и ключами отсеиваются.",
    learnedNone: "Пока ничего не набралось. Здесь появится то, что ты пишешь снова и снова.",
    /** On the sign beside the words, and once in the row itself. */
    often: "Ты часто так пишешь",
    meant: "Придумано по твоим сообщениям",
    brought: "Ты часто так говоришь, пришло с профилем",
    times: (n: number) => `${n} ${plural(n, "раз", "раза", "раз")}`,
    usually: (when: string) => `обычно ${when}`,
    signs: {
      start: "в начале чата",
      plan: "после плана",
      push: "после отправки на GitHub",
      commit: "после коммита",
      error: "после ошибки",
      question: "после вопроса",
      tests: "после тестов",
      changes: "после правок",
    } satisfies Record<Sign, string>,
    aboutOne: (words: string) => `Откуда это: ${words}`,
    keep: "Оставить",
    keepOne: (words: string) => `Оставить: ${words}`,
    kept: (words: string) => `«${words}» теперь среди твоих быстрых ответов`,
    never: "Больше не предлагать",
    neverOne: (words: string) => `Больше не предлагать: ${words}`,
    neverAgain: (words: string) => `«${words}» больше не предлагается`,
    forget: "Забыть всё",
    forgotten: "Всё забыто, дальше с чистого листа",
    learnedFailed: (problem: string) => `Список не загрузился. ${problem}`,
  },

  /** What the Mac says by itself, again and again. */
  clock: {
    title: "Расписание",
    /** In the menu of a chat, under the same name as the group in the list. */
    action: "По расписанию",
    /** On the button that sends, for what is typed already. */
    actionThis: "Отправлять по расписанию",
    /** On a message that the clock has said. */
    said: "По расписанию",
    lead: "Mac сам пишет в чат по часам или через промежуток. Поставить можно в меню чата, а то, что уже набрано, правой кнопкой или долгим нажатием на кнопке отправки.",
    none: "Пока ничего не повторяется.",
    what: "Что говорить",
    whom: "Кому",
    when: "Когда",
    kinds: { every: "Через промежуток", at: "По часам" } satisfies Record<Rule["kind"], string>,
    often: "Как часто",
    choices: { 30: "30 минут", 60: "Час", 180: "3 часа" } as Record<number, string>,
    ownChoice: "Своё",
    minutes: "Минут между повторами",
    minutesHint: (least: number) => `Не чаще раза в ${least} минут.`,
    time: "Время",
    days: "Дни",
    next: (when: string) => `Скажет: ${when.charAt(0).toLowerCase()}${when.slice(1)}`,
    noDays: "Выбери хотя бы один день",
    awake: "Mac в это время не должен спать. Что пропустил, скажет один раз, когда проснётся.",
    already: "В этом чате уже повторяется",
    change: (words: string) => `Изменить: ${words}`,
    /** The same before words that are seen. */
    toChange: "Изменить:",
    begin: "Сохранить",
    remove: "Больше не повторять",
    removed: (words: string) => `Больше не повторяется: «${words}»`,
    /** On the clock beside a title. */
    repeats: "Повторяется",
    several: (n: number) => `${n} ${plural(n, "повтор", "повтора", "повторов")}`,
    /** For the row in the settings. */
    on: (words: string) => `Повторять: ${words}`,
    archived: "Чат в архиве, оттуда ничего не говорится",
    thrown: "Чат в корзине, оттуда ничего не говорится",
    off: "Выключено",
    failed: (problem: string) => `Расписание не сохранилось. ${problem}`,
    now: "Запустить сейчас",
    nowOf: (words: string) => `Запустить сейчас: ${words}`,
    begun: (words: string) => `Запущено: «${words}»`,
    /** On the button, for a moment. */
    isBegun: "Запущено",
    waits: (words: string) => `Встало в очередь: «${words}»`,
    open: "Открыть чат",
    notBegun: (problem: string) => `Не запустилось. ${problem}`,
    /** Over the chats where something is repeated, and to find only those. */
    group: "По расписанию",
    /** On the arrow that folds them away. */
    chats: "Чаты по расписанию",
    toAll: "Всё расписание",
    apart: "Отдельной группой в списке чатов",
    apartHint: "Ближайший сверху. Без этого чаты с расписанием стоят в своих проектах, среди остальных.",

    daily: "Каждый день",
    workdays: "По будням",
    weekends: "По выходным",
    onDay: [
      "По понедельникам",
      "По вторникам",
      "По средам",
      "По четвергам",
      "По пятницам",
      "По субботам",
      "По воскресеньям",
    ],
    inDay: ["В понедельник", "Во вторник", "В среду", "В четверг", "В пятницу", "В субботу", "В воскресенье"],
    shortDays: ["пн", "вт", "ср", "чт", "пт", "сб", "вс"],
    dayNames: ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"],
    today: "Сегодня",
    tomorrow: "Завтра",
    at: (time: string) => `в ${time}`,
    everyMinutes: (n: number) => plural(n, `Каждую ${n} минуту`, `Каждые ${n} минуты`, `Каждые ${n} минут`),
    everyHours: (n: number) => (n === 1 ? "Каждый час" : plural(n, `Каждый ${n} час`, `Каждые ${n} часа`, `Каждые ${n} часов`)),
    everyDays: (n: number) => (n === 1 ? "Раз в сутки" : `Раз в ${n} суток`),
  },

  /** Conversations that were begun in a terminal. */
  sessions: {
    title: "Из терминала",
    /** What goes on there right now. */
    live: { working: "работает", idle: "ждёт сообщения" } satisfies Record<NonNullable<Session["live"]>, string>,
    inTerminal: (state: string) => `В терминале, ${state}`,
    /** Over those whose folder is no project. */
    elsewhere: "В других папках",
    more: (n: number) => `Ещё ${n} в терминале`,
    moreOf: (n: number, project: string) => `Ещё ${n} в терминале, проект ${project}`,
    count: (n: number) => `${n} в терминале`,

    goOn: "Продолжить здесь",
    going: "Открываю",
    who: "Кто продолжит",
    nobody: "Отметь, кто продолжит.",
    remember: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "помнят" : "помнит"} весь разговор.`,
    read: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "прочтут" : "прочтёт"}, что было сказано.`,
    stays: "В терминале всё останется как есть, здесь пойдёт копия.",
    /** Only somebody who remembers it can be shown at work there. */
    looksOn: "До твоего первого сообщения чат показывает, что происходит в терминале.",
    same: "Это тот же разговор, с ним можно вернуться и в терминал.",
    gone: "Этого разговора больше нет",
    goneText: "Возможно, его удалили в самой программе.",
    opened: (title: string) => `«${title}» теперь среди чатов`,
    notOpened: (title: string, problem: string) => `«${title}» не открылся. ${problem}`,

    words: "Название или папка",
    program: "Программа",
    openNow: "Открыты сейчас",
    here: "Уже здесь",
    toChat: "Перейти в чат",
    choose: "Выбрать, кто продолжит",
    asking: "Спрашиваю программы, это пара секунд",
    failed: (problem: string) => `Разговоры не пришли. ${problem}`,
    silent: (name: string, problem: string) => `Разговоры ${name} не пришли. ${problem}`,
    empty: "Здесь будут разговоры из терминала",
    emptyText:
      "Начни разговор в claude, codex или agy, и он появится здесь. Его можно продолжить с любой подпиской и со всем, что уже сказано.",
    emptyOf: (project: string) => `В проекте ${project} таких разговоров пока нет`,

    /** From a chat back into the terminal. */
    back: "Продолжить в терминале",
    backOf: (name: string) => `Продолжить в терминале: ${name}`,
    /** What will happen, over the command. */
    backText: "Вставь команду в терминал на Mac: разговор пойдёт там с того же места, а сказанное там появится и в этом чате.",
    backOfMany: (name: string) =>
      `Вставь команду в терминал на Mac: там с того же места продолжит ${name}, а сказанное появится и в этом чате.`,
    beside: "Если написать сюда, пока терминал открыт, здесь пойдёт копия.",
    copied: "Команда уже скопирована.",
    asked: "Спрашиваю команду",
    nothingYet: (name: string) => `${name} здесь ещё не отвечал, продолжать в терминале нечего.`,
    copy: "Скопировать команду",
  },

  /** Everything from the terminal at once. */
  bringing: {
    all: "Добавить все",
    count: (n: number) => `${n} ${plural(n, "разговор", "разговора", "разговоров")}`,
    /** Over the list: what is in the terminal and not here. */
    /** Beside a button that takes half of a small phone, in large letters too. */
    notHere: (n: number) => `Новых: ${n}`,
    /** From how many folders, and since when. */
    about: (folders: number, since: string | undefined) =>
      [`${folders} ${plural(folders, "папка", "папки", "папок")}`, since && `самый старый от ${since}`].filter(Boolean).join(", "),

    title: "Добавить из терминала",
    lead: "Каждый разговор станет чатом с теми же словами и датами. В терминале всё останется как есть.",
    which: "Какие добавить",
    everything: "Все",
    month: "За последний месяц",
    place: "Один проект",
    choosePlace: "Какой проект",
    where: "Свежие, до двух недель, встанут среди чатов. Остальные лягут в архив, поиск их найдёт.",
    keeps: "Claude Code стирает свои разговоры через месяц. Здесь они останутся.",
    byThemselves: "Новые добавлять автоматически",
    byThemselvesText: "Разговор придёт сюда, когда в нём помолчат десять минут.",
    add: (n: number) => `Добавить ${n}`,
    nothing: "Добавлять нечего",
    nothingText: "Всё, что есть в терминале, уже здесь.",
    nothingThere: "Разговоров в claude, codex и agy на этом Mac пока нет.",

    /** While it goes on. */
    looking: "Смотрю, что есть в терминале",
    working: (added: number, total: number) => `Добавлено ${added} из ${total}`,
    meanwhile: "Можно заниматься другим, это идёт само.",
    stop: "Остановить",
    stopping: "Останавливаю",
    /** In the sidebar. */
    short: (added: number, total: number) => `Из терминала: ${added} из ${total}`,

    /** After it. */
    done: (n: number) => `${plural(n, "Добавлен", "Добавлено", "Добавлено")} ${n} ${plural(n, "разговор", "разговора", "разговоров")}`,
    shortDone: (n: number) => `Из терминала ${plural(n, "добавлен", "добавлено", "добавлено")} ${n}`,
    lies: (chats: number, archived: number) =>
      archived === 0 ? "Все стоят среди чатов." : chats === 0 ? "Все лежат в архиве." : `Среди чатов ${chats}, в архиве ${archived}.`,
    noneLeft: "Нового в терминале не нашлось, всё уже здесь.",
    stopped: (added: number, total: number) => `Остановлено: ${added} из ${total}`,
    failed: (n: number, problem: string | undefined) =>
      `${n} ${plural(n, "не добавился", "не добавились", "не добавились")}.${problem ? ` Последний: ${problem}` : ""}`,
    goOn: "Продолжить",
    again: "Попробовать ещё раз",
    undo: "Вернуть как было",
    undoTitle: "Вернуть как было?",
    undoText: (n: number) =>
      `${plural(n, "Добавленный чат уйдёт", "Добавленные чаты уйдут", "Добавленные чаты уйдут")} в корзину, там ${plural(n, "он пролежит", "они пролежат", "они пролежат")} 30 дней. Чаты, где уже появилось новое, останутся. В терминале ничего не изменится.`,
    undoAction: "Убрать в корзину",
    undone: (gone: number, kept: number) =>
      `В корзине ${gone} ${plural(gone, "чат", "чата", "чатов")}${kept > 0 ? `, ${kept} ${plural(kept, "остался: там есть новое", "остались: там есть новое", "остались: там есть новое")}` : ""}`,
    understood: "Понятно",
    problem: (problem: string) => `Не получилось. ${problem}`,

    /** For somebody who has just come and has worked in a terminal before. */
    welcome: (n: number) => `В терминале уже есть ${n} ${plural(n, "разговор", "разговора", "разговоров")}`,
    welcomeText: "Их можно добавить сюда разом: каждый станет чатом с теми же словами и датами. В терминале всё останется как есть.",
    choose: "Выбрать",
    later: "Не сейчас",
    laterText: "Это всегда можно сделать на странице «Из терминала»",
  },

  /** Where the chats are, and the copies of them. */
  profile: {
    /** What people type when they look for it. */
    find: ["перенести", "новый Mac", "сохранить настройки", "взять настройки", "импорт", "экспорт", "бэкап настроек", "привычки"],
    lead: "Как ты работаешь, по чатам за три месяца. Посчитано на этом Mac и никуда не уходит.",
    nothing:
      "Поработай здесь пару дней, и тут появится, как ты это делаешь: что говоришь чаще всего, кого о чём просишь, какие скиллы в деле.",
    says: "Чаще всего говоришь",
    quoted: (words: string) => `«${words}»`,
    asks: "Кого о чём просишь",
    asksOne: (words: string, name: string) => `«${words}» чаще слышит ${name}`,
    timesOf: (times: number, of: number) => `${times} из ${of}`,
    uses: "Скиллы в деле",
    begins: "Чаты начинаешь",
    beginsWith: (mode: string) => `В режиме «${mode}»`,
    about: (words: string) => `Что сделать: ${words}`,
    change: "Изменить",
    openSkill: "Открыть скилл",
    leaveOut: "Не показывать здесь",

    /** What was done there, by days. */
    github: {
      find: ["contributions", "contribution", "вклад", "активность", "зелёные квадратики", "коммиты за день", "сколько сделал", "github"] as string[],
      of: (me: string) => `GitHub, ${me}`,
      lead: "Здесь появится, сколько сделано на GitHub сегодня и за год.",
      old: (problem: string) => `Это последнее, что известно. ${problem}`,
      today: "Сегодня",
      week: "За 7 дней",
      row: "Подряд",
      days: (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`,
      year: "За год",
      inShort: (total: number, today: number) => `За год на GitHub: ${total}, сегодня: ${today}`,
      day: (date: string, many: number) => (many === 0 ? `${date}: ничего` : `${date}: ${many} ${plural(many, "вклад", "вклада", "вкладов")}`),
      hint: "Коммиты, задачи, ревью и PR, как в профиле на GitHub.",
    },
    has: "Что в нём",
    hasInside: (parts: string) => `В профиле: ${parts}.`,
    hasNothing: "В профиле пока ничего нет: всё здесь как у всех.",
    hasNot: "Входов, ключей, чатов, файлов и подключённых устройств в нём не бывает.",
    parts: {
      phrases: "Фразы",
      roles: "Роли",
      skills: "Скиллы",
      look: "Вид",
      keys: "Клавиши",
      chats: "Новые чаты",
      overview: "Сводка и задачи",
      dictation: "Диктовка",
      clock: "Расписание",
      folders: "Папки с контекстом",
      allowed: "Всегда разрешено",
    } satisfies Record<ProfilePart, string>,
    /** One thing of a part, where each is read on its own. */
    one: { roles: "Роль", skills: "Скилл", allowed: "Разрешение" } as Partial<Record<ProfilePart, string>>,

    save: "Сохранить профиль",
    saveText: "Один файл со всем, что делает Горыныч твоим. Возьми его на новый Mac или дай другому: ключей в нём нет, а твои слова есть.",
    saveFile: "Сохранить файл",
    fileName: "Мой Горыныч.gorynych",
    allowedOut: "Инструменты, о которых агенты не спрашивают. Другому это лучше не давать.",
    held: (names: string[]) => `Похоже, внутри ключи, поэтому останется здесь: ${list.format(names)}.`,
    beside: "Свежий профиль всегда лежит и рядом с копиями чатов.",

    take: "Взять из файла",
    takeTitle: "Взять профиль",
    takeText: "Сначала видно, что придёт. То, что уже есть здесь, само не поменяется.",
    chooseFile: "Выбрать файл",
    chooseAnother: "Выбрать другой файл",
    orDrop: "Или просто брось файл на окно.",
    madeAt: (when: string, own: boolean) => (own ? `Сделан этим Горынычем: ${when}.` : `Сделан другим Горынычем: ${when}.`),
    comes: "Что придёт",
    careful: "Сначала прочитай",
    carefulText: "Роли и скиллы дают команды агентам, режимы и разрешения снимают вопросы. Бери только то, чему доверяешь.",
    unseen: "Внутри есть невидимые знаки. Агент прочтёт то, чего здесь не видно.",
    same: (n: number, isAll: boolean) =>
      isAll ? "Всё из этого файла здесь уже есть." : `Ещё ${n} ${plural(n, "вещь", "вещи", "вещей")} из файла здесь уже есть.`,
    howMany: (fresh: number, differ: number) =>
      [fresh > 0 && `${fresh} ${plural(fresh, "новое", "новых", "новых")}`, differ > 0 && `${differ} ${plural(differ, "отличается", "отличаются", "отличаются")}`]
        .filter(Boolean)
        .join(", "),
    read: "Прочитать",
    fold: "Свернуть",
    files: (names: string[]) => `Файлы: ${names.join(", ")}`,
    fromOwn: "из набора над полем",
    neverOffered: (n: number) => `Не предлагать: ${n} ${plural(n, "фраза", "фразы", "фраз")}`,
    otherWords: "Здесь такая есть, но с другими словами.",
    withMode: (mode: string) => `Режим «${mode}».`,
    differs: (here: string, there: string) => `Здесь «${here}», в файле «${there}».`,
    differsSomehow: "Здесь по-другому.",
    /** What stands in a file under the name of a setting. */
    names: {
      suggest: "Предлагать, что сказать дальше",
      theme: "Тема",
      palette: "Палитра",
      icon: "Иконка",
      companion: "Кто сидит у поля",
      chronicle: "Летопись",
      text: "Размер текста",
      language: "Язык",
      sidebar: "Ширина боковой панели",
      keys: "Сочетания клавиш",
      enter: "Что делает Enter",
      mode: "Режим новых чатов",
      line: "Как уходит очередь",
      goOn: "Продолжать оборванные ответы",
      papers: "Ширина файла рядом с чатом",
      folderView: "Вид папок",
      skillsOrder: "Порядок скиллов",
      usual: "С кем начинать чат",
      minds: "Модель и сколько думать",
      overview: "Блоки сводки",
      tasksOf: "Чьи задачи показывать",
      boardTasks: "Задачи на доске",
      boardView: "Какая доска открыта",
      voiceWords: "Слова, которые надо знать",
      voiceSends: "Отправлять сказанное сразу",
      voiceLanguage: "На каком языке говоришь",
    },
    /** "Взять 12 фраз, 3 роли и вид". Only the first four parts can be more than one thing for the person. */
    counted: {
      phrases: (n: number) => `${n} ${plural(n, "фразу", "фразы", "фраз")}`,
      roles: (n: number) => `${n} ${plural(n, "роль", "роли", "ролей")}`,
      skills: (n: number) => `${n} ${plural(n, "скилл", "скилла", "скиллов")}`,
      look: () => "вид",
      keys: () => "клавиши",
      chats: () => "настройки чатов",
      overview: () => "сводку",
      dictation: () => "диктовку",
      clock: () => "расписание",
      folders: () => "названия папок",
      allowed: (n: number) => `${n} ${plural(n, "разрешение", "разрешения", "разрешений")}`,
    } satisfies Record<ProfilePart, (n: number) => string>,
    join: (parts: string[]) => list.format(parts),
    takeNothing: "Взять",
    takeThese: (parts: string) => `Взять ${parts}`,
    takeChosen: "Взять выбранное",
    canGoBack: "Всё можно вернуть одним нажатием.",
    taken: (parts: string) => `Взято: ${parts}.`,
    takenWhen: (when: string, parts: string) => `Взято из файла (${when}): ${parts}.`,
    putBack: "Вернуть как было",
    isBack: (kept: number) => (kept === 0 ? "Всё как было" : "Всё как было, кроме того, что изменилось уже после"),

    /** For whoever has just come. */
    haveOne: "У меня уже есть профиль",
    ideas: "Из профиля",
    hints: (names: string[]) => `Раньше были подключены: ${names.join(", ")}.`,
    hintsSeen: "Понятно",
  },

  copies: {
    where: "Чаты лежат только на этом Mac, в папке",
    afterwards:
      "Если удалить приложение, они останутся, и новая установка найдёт их на месте. Но программы для чистки стирают и эту папку, поэтому раз в день Горыныч сам делает копию.",
    last: (when: string) => `Последняя копия: ${when}`,
    sizeWithFiles: (size: string, files: string) => `${size}, и ${files} занимают файлы из чатов`,
    none: "Копий пока нет",
    noneText: "Первая появится сама, когда все закончат работу.",
    now: "Сделать копию",
    copying: "Делаю копию",
    failed: (problem: string) => `Копия не получилась. ${problem}`,
    kept: "Хранятся по одной за последние семь дней и четыре недели, в папке",
    reveal: "Показать в Finder",
    another: "Другая папка",
    usual: "Обычная папка",
    /** On the button under the folders. */
    keepIn: (name: string) => `Хранить в «${name}»`,
    keep: "Хранить здесь",
    without:
      "Входов, ключей и паролей в копии нет. На новом Mac войди в подписки заново и ещё раз подключи телефон. Чат, который ты стёр, останется в прежних копиях, пока они есть.",
    onlyOnTheMac: "Вернуть чаты из копии и выбрать другую папку можно на самом Mac.",

    back: "Вернуть из копии",
    backText: "Вернутся чаты, которых здесь нет. То, что есть сейчас, останется как есть и на всякий случай сначала тоже сохранится.",
    which: "Из какой копии",
    looking: "Смотрю, что в ней",
    inside: (chats: number, missing: number) =>
      `В ней ${chats} ${plural(chats, "чат", "чата", "чатов")}, ${missing === chats ? "и здесь их нет" : `здесь нет ${missing}`}.`,
    allHere: (chats: number) => (chats === 1 ? "Чат из этой копии уже здесь." : `Все ${chats} из этой копии уже здесь.`),
    bringBack: (n: number) => `Вернуть ${n} ${plural(n, "чат", "чата", "чатов")}`,
    returning: (done: number, total: number) => (total === 0 ? "Возвращаю чаты" : `Возвращаю чаты: ${done} из ${total}`),
    returned: (n: number, asksAgain: boolean) =>
      n === 0
        ? "Всё из этой копии уже было здесь"
        : `${plural(n, "Вернулся", "Вернулись", "Вернулось")} ${n} ${plural(n, "чат", "чата", "чатов")}${asksAgain ? ". Новые чаты снова будут спрашивать: «Без вопросов» и инструменты, разрешённые навсегда, из копии не берутся" : ""}`,
    problem: (problem: string) => `Не получилось. ${problem}`,

    /** On a new Mac. */
    found: "Нашлась копия твоих чатов",
    foundText: (when: string) =>
      `Последняя: ${when}. Чаты, настройки и история скиллов вернутся на свои места. В подписки нужно будет войти заново.`,
    chooseAnother: "Выбрать другую",
    laterText: "Вернуть чаты можно и потом: настройки, «Копии»",

    asFiles: "Чаты как файлы",
    asFilesText: "Markdown, по файлу на чат, в папках по проектам. Читается без Горыныча.",
    download: "Скачать",
  },

  /** Every skill with every version of it. */
  library: {
    title: "Скиллы",
    one: "Скилл",
    open: "Библиотека скиллов",
    openHint: "Читать, править, возвращать прошлые версии",
    find: "Имя или описание",
    count: (n: number) => `${n} ${plural(n, "скилл", "скилла", "скиллов")}`,
    of: "Где лежат",
    yours: "Мои",
    program: "Программа",
    kind: "Какие",
    kinds: { apart: "Разошлись", gone: "Удалённые" },
    order: "Порядок",
    orders: { name: "По имени", change: "По изменению" } satisfies Record<Order, string>,
    versions: (n: number) => `${n} ${plural(n, "версия", "версии", "версий")}`,
    command: "команда",
    apart: "разошлись",
    unsaved: "не сохранено",
    loadFailed: "Скиллы не загрузились",
    empty: "Скиллов пока нет",
    emptyText:
      "Скилл учит агента одному делу: как писать тексты, как готовить выпуск. Он лежит в папке, которую программа читает сама.",
    choose:
      "Выбери любой, чтобы прочитать или поправить. Каждая правка остаётся в истории, кто бы её ни сделал: ты, агент или редактор.",
    since: (date: string) => `История ведётся с ${date}.`,
    historyOf: (n: number) => `История, ${n} ${plural(n, "версия", "версии", "версий")}`,
    backup: "Скачать копию всего",
    actionsOfAll: "Действия с библиотекой",
    actions: (name: string) => `Действия со скиллом ${name}`,

    views: { read: "Читать", edit: "Править" },
    name: "Имя",
    description: "Когда его брать",
    body: "Текст для агента",
    head: "Вся шапка",
    headOthers: (keys: string[]) => `Ещё в шапке: ${keys.join(", ")}`,
    noDescription: "Без описания. Агент не поймёт, когда его брать.",
    /** A command waits for the person, and needs no words about when to take it. */
    noDescriptionOfCommand: (name: string) => `Без описания. Её вызывают косой чертой: /${name}`,
    withoutDescription: "Без описания",
    more: "Целиком",
    less: "Короче",
    files: (n: number) => `Ещё ${n} ${plural(n, "файл", "файла", "файлов")}`,
    knows: "Кто знает",
    ofProject: (project: string) => `Лежит в проекте ${project}`,
    ofCommand: "Команда в одном файле, её знает только своя программа",
    improve: "Доработать с агентом",
    improveWords: (name: string, path: string) => `Доработай скилл ${name}: он лежит в ${path}`,
    call: "Вызвать в чате",
    duplicate: "Дублировать",
    copyPath: "Скопировать путь",
    remove: "Удалить",
    removed: (name: string) => `${name} среди удалённых`,
    failed: (problem: string) => `Не получилось. ${problem}`,
    missing: "Такого скилла нет",
    missingText: "Возможно, его проект убрали из списка.",

    note: "Что поменялось, если хочешь сказать",
    noteShort: "Что поменялось",
    save: "Сохранить",
    saving: "Сохраняю",
    undoEdits: "Отменить правки",
    editsUndone: "Правки отменены",
    left: (names: string[]) => `Не сохранено: ${shortList(names)}`,
    leftAction: "Вернуться",

    clash: "Пока шла правка, скилл изменился",
    clashShow: "Посмотреть",
    clashText: "Сохранишь свой текст, и тот останется в истории. Возьмёшь тот, и твои правки уйдут.",
    clashBack: "Назад к правке",
    keepMine: "Сохранить мой",
    takeTheirs: "Взять тот",
    mine: "Твой текст",
    theirs: "Лежит сейчас",
    sameWords: "Тексты уже одинаковые.",

    drifted: "Копии разошлись",
    driftedText: (programs: string[]) =>
      `${programs.length === 2 ? `У ${programs[0]} один текст, у ${programs[1]} другой` : `У ${programs.join(", у ")} разный текст`}. Выбери верный, остальное сохранится в истории.`,
    driftedUnsaved: "Сначала сохрани или отмени правки.",
    whose: "Чья копия",
    copyFailed: "Копия не открылась",
    difference: "Чем отличаются",
    noDifference: "Текст одинаковый, отличаются другие файлы.",
    onlyHere: "есть только здесь",
    onlyThere: "здесь его нет",
    other: "другой",
    join: "Сделать везде такой",
    joined: "Теперь везде один текст",

    gone: "Скилл удалён",
    goneText: "Все его версии на месте.",
    goneUnsaved: "Твои правки тоже: вернёшь скилл, и их можно будет сохранить.",
    bringBack: "Вернуть",

    history: "История",
    by: { you: "Ты", outside: "Снаружи", first: "Первая версия" },
    outsideHint: "Агент, редактор или терминал",
    cameBack: (when: string) => `Вернулась версия: ${when}`,
    copyIn: (folder: string) => `Копия в ${folder}`,
    lines: (added: number, removed: number) =>
      `${added} ${plural(added, "строка добавлена", "строки добавлены", "строк добавлено")}, ${removed} ${plural(removed, "убрана", "убраны", "убрано")}`,
    now: "Так скилл выглядит сейчас.",
    isNow: "сейчас",
    toText: "К тексту",
    restore: "Вернуть эту версию",
    restoreText: "То, что есть сейчас, останется в истории.",
    nothingChanged: "Ничего не изменилось.",
    fileNew: "новый",
    fileGone: "удалён",
    fileBinary: "Не текст, показать нечего.",
    fileCut: "Это начало файла, целиком он слишком большой.",
    fileFailed: "Файл не открылся",
    changesOf: (file: string) => `Что изменилось в ${file}`,

    add: "Новый скилл",
    addNameHint: "Буквы, цифры, дефис и точка, без пробелов.",
    addDescriptionHint: "По этим словам агент понимает, что пора его взять.",
    addAction: "Создать",
    adding: "Создаю",
    copyOf: (name: string) => `Копия ${name}`,
    copyText: "Копируется текст. Другие файлы останутся у первого.",
  },

  /** A project from above: beside a chat, in a window of its own, and on the page of the project. */
  overview: {
    title: "Сводка",
    show: "Показать сводку",
    hide: "Скрыть сводку",
    /** In the list of windows of the Mac. */
    windowTitle: (project: string) => `Сводка: ${project}`,
    width: "Ширина сводки",
    menu: "Настроить сводку",

    backToChat: "Вернуть в окно чата",
    isOut: "Сводка проекта в своём окне",
    bringBack: "Вернуть сюда",
    isBack: "Сводка снова в окне чата",
    isBackText: "Это окно можно закрыть.",
    stay: "Оставить здесь",

    renew: "Обновить",
    making: "Собираю новую",
    makingFirst: "Собираю сводку, это секунд десять",
    none: "Сводки пока нет",
    willWrite: (name: string) => `Соберёт ${name} из чатов, git и заметок, секунд десять.`,
    /** While it is not known yet who is signed in. */
    somebody: "самая лёгкая модель",
    nobodyWrites: "Собрать её пока некому: войди хотя бы в одну подписку.",
    make: "Собрать",
    failed: (problem: string) => `Новая сводка не собралась. ${problem}`,
    loadFailed: "Сводка не загрузилась",
    notSaved: (problem: string) => `Не сохранилось. ${problem}`,

    blocks: {
      lately: "За последнее время",
      plan: "План",
      next: "Что дальше",
      remember: "Не забыть",
      tasks: "Задачи",
      trees: "Рабочие копии",
      history: "История",
      notes: "Созвоны и заметки",
    } satisfies Record<BlockId, string>,
    latelyNone: "За последние сутки здесь было тихо.",
    planNone: "Плана не нашлось. Его берут из файла PLAN.md, ROADMAP.md или TODO.md в проекте.",
    planDone: (percent: number) => `Сделано ${percent}%`,
    stepDone: "Сделано",
    stepLeft: "Осталось",
    stepsDone: (n: number) => `${plural(n, "Сделан", "Сделано", "Сделано")} ${n} ${plural(n, "шаг", "шага", "шагов")}`,
    stepsMore: (n: number) => `Ещё ${n}`,
    less: "Свернуть",
    lists: {
      next: "Что дальше",
      remember: "Не забыть",
      check: "Проверить",
      decide: "Решить",
      left: "Дальше",
      done: "Сделано",
      decided: "Решили",
    } satisfies Record<ListName, string>,
    /** What the field at the end of a list is for. What is done and what was decided only comes out of a chat. */
    add: {
      next: "Что ещё сделать",
      remember: "О чём не забыть",
      left: "Что ещё сделать",
    } satisfies Partial<Record<ListName, string>>,
    toChat: "В чат",
    toNewChat: "В новый чат",
    copy: "Скопировать",
    openChat: (title: string) => `Открыть чат «${title}»`,
    edit: "Изменить",
    drop: "Убрать",
    /** Of words that the Mac has not taken. */
    giveUp: "Не сохранять",
    lineActions: (words: string) => `Действия: ${words}`,

    /** The menu that arranges it. */
    arrange: "Блоки",
    up: (name: string) => `Выше: ${name}`,
    down: (name: string) => `Ниже: ${name}`,
    asUsual: "Вернуть как было",
    writer: "Кто собирает",
    writerUsual: "Самая лёгкая модель",
    nothingShown: "Все блоки скрыты.",

    /** Of what it speaks beside a chat. */
    faces: { label: "О чём сводка", chat: "Чат", project: "Проект", servers: "Серверы" },
    toWindow: "Показать окно",
    /** The message that a line has come from. */
    inChat: "Показать в чате",
    /** What finished work leaves to the person: under the last answer, in the head of the chat on a phone, in a notice. */
    yours: {
      open: (check: number, decide: number) =>
        check > 0 ? `Проверить ${check}${decide > 0 ? `, решить ${decide}` : ""}` : `Решить ${decide}`,
      reading: "Смотрю, что проверить",
    },
    /** What the person says to a line that has to be checked or decided. The words are those of the notes at lines of code. */
    answers: {
      begin: { check: "Не так", decide: "Ответить" },
      placeholder: { check: "Что не так", decide: "Как решаешь" },
      collect: { check: "К замечаниям", decide: "К ответам" },
      collectHint: "Копятся и уходят вместе, чтобы агент не взялся за дело, пока ты читаешь.",
      send: "Отправить",
      sendRemarks: (n: number) => `Отправить ${n} ${plural(n, "замечание", "замечания", "замечаний")}`,
      sendAll: (n: number) => `Отправить ${n} ${plural(n, "ответ", "ответа", "ответов")}`,
      waits: "Ещё не отправлено",
      drop: "Убрать",
      whom: (names: string[]) => `Кому: ${list.format(names)}`,
      openPage: "Открыть страницу",
      openPull: "Открыть пул-реквест",
      copyCommand: "Скопировать команду",
      onTheMac: "Открывается на Mac",
    },
    chat: {
      none: "Сводки этого чата пока нет",
      willWrite: (name: string) =>
        `${name} прочитает чат и напишет, что вышло, что проверить и что решить. Дальше сводки будут появляться сами: в конце долгой работы и когда ты возвращаешься к чату.`,
      making: "Читаю чат, обычно это меньше минуты",
      about: "О чём этот чат",
      /** Over that sentence. */
      aboutShort: "О чём",
      steps: (done: number, all: number) => `${done} из ${all}`,
      /** Over what has ended while the person was away, once. */
      offer: (name: string) => `${name} может написать о каждом чате по строке: что вышло и чего он ждёт.`,
      write: "Написать",
      no: "Не надо",
      reading: "Читаю, что вышло",
      needsYou: "Ждёт тебя",
      waits: "Ждёт ответа",
      answer: (words: string) => `Ответить: ${words}`,
      behind: "Что изменилось",
      pull: (n: number) => `Пул-реквест #${n}`,
      openPull: (n: number) => `Открыть пул-реквест #${n} на GitHub`,
      commit: (words: string) => `Коммит: ${words}. Показать в чате`,
      commitActions: (subject: string) => `Действия с коммитом «${subject}»`,
      inHistory: "Показать в истории проекта",
      moreCommits: (n: number) => `Ещё ${n} ${plural(n, "коммит", "коммита", "коммитов")}`,
      loose: (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")} без коммита`,
      showFiles: "Показать файлы чата",
      worked: (time: string) => `Агенты работали ${time}`,
      open: (line: string) => `Сводка: ${line}`,
      branch: (name: string) => `Ветка ${name}`,
      copy: "Скопировать",
      goOn: "Продолжить в новом чате",
      /** With these words the new chat begins, and the overview comes after them. */
      goOnWords: "Продолжаем начатое в другом чате. Вот что известно:",
      byItself: "Обновлять сводки чатов",
      byItselfHint: "В конце долгой работы и когда ты возвращаешься к чату, а в нём есть новое",
    },
  },

  /** A chat goes to another project. */
  move: {
    menu: "Перенести в проект",
    title: (title: string) => `Куда перенести «${title}»`,
    titleMany: (n: number) => `Куда перенести ${n} ${plural(n, "чат", "чата", "чатов")}`,
    about: "Переписка останется целой, а агенты продолжат в другой папке. Файлы прежней папки остаются на месте.",
    aboutMany: "Переписка в них останется целой, а агенты продолжат в другой папке. Файлы прежних папок остаются на месте.",
    remembers: {
      claude: "помнит весь разговор",
      codex: "продолжит разговор, а если не вспомнит, Горыныч перескажет",
      antigravity: "продолжит разговор, а если не вспомнит, Горыныч перескажет",
    } satisfies Record<Provider, string>,
    action: "Перенести",
    done: (title: string, project: string) => `«${title}» теперь в проекте ${project}`,
    doneMany: (n: number, project: string) => `${n} ${plural(n, "чат", "чата", "чатов")} теперь в проекте ${project}.`,
    /** Somebody is answering there. */
    follows: (title: string, project: string) => `«${title}» переедет в ${project}, как только там закончат отвечать`,
    allFollow: (n: number, project: string) =>
      `${n} ${plural(n, "чат", "чата", "чатов")} ${n === 1 ? "переедет" : "переедут"} в ${project}, как только там закончат отвечать.`,
    othersFollow: (n: number) => `Ещё ${n} ${n === 1 ? "переедет" : "переедут"}, как только там закончат отвечать.`,
    left: (n: number, problem: string) => `${plural(n, "Остался", "Остались", "Осталось")} ${n}: ${problem}`,
    /** While many are on their way. */
    others: "Сейчас переезжают другие чаты. Попробуй через несколько секунд.",
    /** Under the last answer of a chat that stands in a folder full of different things. */
    belongs: (name: string) => `Похоже, этот чат о ${name}`,
    there: "Перенести туда",
    stays: "Нет",
    /** In the chat itself, from then on. */
    remark: (from: string, to: string, folder: string) => `Чат переехал из ${from} в ${to}. Дальше агенты работают в ${folder}`,
    drop: (project: string) => `Перенести в ${project}`,
  },

  /** Many chats in a list, to do one thing with all of them. */
  choosing: {
    begin: "Выбрать несколько",
    label: "Выбранные чаты",
    count: (n: number) => (n === 0 ? "Выбери чаты" : `Выбрано: ${n}`),
    all: "Все",
    allOf: (project: string) => `Все чаты проекта ${project}`,
    allHere: "Все в этом списке",
    end: "Закончить выбор",
    unarchive: "Из архива",
    dragged: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")}`,
    archived: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")} в архиве.`,
    unarchived: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")} снова в списке.`,
    removed: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")} в корзине.`,
    back: (n: number) => `${plural(n, "Вернулся", "Вернулись", "Вернулись")} ${n} ${plural(n, "чат", "чата", "чатов")}.`,
    removeTitle: (n: number) => `Удалить ${n} ${plural(n, "чат", "чата", "чатов")}?`,
    /** In how many of them somebody would be cut off. */
    removeText: (busy: number) =>
      `В ${busy} ${plural(busy, "чате", "чатах", "чатах")} ещё работают, и там всё остановится. Чаты полежат в корзине 30 дней.`,
    eraseTitle: (n: number) => `Стереть ${n} ${plural(n, "чат", "чата", "чатов")} навсегда?`,
    eraseText: "Вернуть их будет нельзя. Программы хранят историю разговоров у себя, она там останется.",
  },

  /** Chats of a folder full of different things, each with the one that it is really about. */
  sorting: {
    title: "Разложить по проектам",
    /** Under the name of the folder in the list. */
    offer: (n: number) => `Разложить по проектам: ${n}`,
    leave: (project: string) => `Не предлагать для ${project}`,
    left: "Больше не предложу. Разложить можно в меню проекта.",
    lead: "Здесь вперемешку чаты о разных делах. Горыныч посмотрел, в каких папках агенты на самом деле работали, и предлагает, что куда.",
    safe: "Переписка останется целой, файлы не сдвинутся, а агенты помнят разговор. Вернуть можно всё разом.",
    fresh: "новый проект",
    /** The tick in front of a whole folder. */
    all: (name: string) => `Все чаты о ${name}`,
    written: (n: number) => `правили ${n} ${plural(n, "файл", "файла", "файлов")}`,
    read: (n: number) => `читали ${n} ${plural(n, "файл", "файла", "файлов")}`,
    named: "речь об этой папке",
    inCopy: (name: string) => `в копии ${name}`,
    given: "место выбрано тобой",
    answers: "сейчас отвечают, переедет следом",
    stays: (n: number) => `Остаются здесь: ${n}`,
    staysAbout: "Они сразу о разном, или по ним не видно, о чём. Если знаешь, куда, выбери место.",
    several: (names: string) => `о разном: ${names}`,
    touches: (name: string) => `немного о ${name}`,
    unknown: "не видно, о какой папке речь",
    where: (title: string) => `Куда «${title}»`,
    here: "Остаётся здесь",
    other: "Другой проект",
    openChat: "Открыть чат",
    go: (chats: number, goals: number) =>
      `Перенести ${chats} ${plural(chats, "чат", "чата", "чатов")} в ${goals} ${plural(goals, "проект", "проекта", "проектов")}`,
    nobody: "Отметь, что перенести",
    going: (at: number, of: number) => `Переношу ${at} из ${of}`,
    none: "Все чаты на своих местах",
    noneText: "Здесь остались только те, по которым не видно, о какой папке речь.",
    /** Nobody has to sort anything there. */
    one: "Это один проект, раскладывать здесь нечего.",
    noChats: "Здесь нет чатов.",
    unread: "Не вышло посмотреть, что к чему относится",
    done: (n: number) =>
      n === 0 ? "Ни один чат не переехал" : `${plural(n, "Переехал", "Переехали", "Переехали")} ${n} ${plural(n, "чат", "чата", "чатов")}`,
    goal: (name: string, n: number) => `${name}: ${n} ${plural(n, "чат", "чата", "чатов")}`,
    waits: (n: number) =>
      n === 1
        ? "В одном чате ещё отвечают. Он переедет сам, как только закончат."
        : `Ещё в ${n} ${plural(n, "чате", "чатах", "чатах")} отвечают. Они переедут сами, как только закончат.`,
    stayed: (title: string, problem: string) => `«${title}» на прежнем месте. ${problem}`,
    back: "Вернуть всё",
    allBack: "Всё снова на прежних местах",
    backWaits: (n: number) =>
      `Ещё в ${n} ${plural(n, "чате", "чатах", "чатах")} отвечают. ${n === 1 ? "Он вернётся" : "Они вернутся"} сразу после.`,
    notBack: (n: number) => `${plural(n, "Не вернулся", "Не вернулись", "Не вернулись")} ${n} ${plural(n, "чат", "чата", "чатов")}. Остальные на прежних местах.`,
    failed: (problem: string) => `Переехали не все. ${problem}`,
  },

  /** The folder of a project in the sidebar. */
  tree: {
    faces: "Что показать",
    chats: "Чаты",
    files: "Файлы",
    label: (project: string) => `Файлы проекта ${project}`,
    noProject: "Здесь будут файлы проекта. Сначала добавь проект.",
    failed: "Папка не открылась",
    empty: "Здесь пока нет ни одного файла",
    find: "Найти файл",
    found: "Найденные файлы",
    nothing: "Таких файлов нет",
    /** What nobody has committed. */
    onlyChanged: (n: number) => `Только изменённые: ${n}`,
    states: { changed: "Изменён", new: "Новый", gone: "Удалён", moved: "Переименован" } satisfies Record<FileState, string>,
    holds: (n: number) => `Внутри ${n} ${plural(n, "изменённый файл", "изменённых файла", "изменённых файлов")}`,
    secret: "Ключи или пароли, не открывается",
    by: (name: string, chat: string, ago: string) => `Последним менял ${name}, чат «${chat}», ${ago}`,
    actions: (name: string) => `Действия: ${name}`,
    toMessage: "Вставить в сообщение",
    toNewChat: "Новый чат об этом",
    toChat: (title: string) => `Чат, где его меняли: «${title}»`,
    /** Over the folder that is shown. */
    elsewhere: "Показать другую папку",
    folderOf: "Папка проекта",
    others: "Другие проекты",
    allCopies: "Все рабочие копии и что в них",
  },

  /** Issues and pull requests of GitHub. */
  /** The board of a team as it is on GitHub. */
  team: {
    boards: "Доски",
    none: "Без доски",
    /** For those who listen, beside the name of a board. */
    onYou: (n: number) => `${n} ${plural(n, "твоя задача", "твои задачи", "твоих задач")}`,
    find: "Задача",
    noColumn: "Без статуса",
    note: "Заметка на доске",
    open: "Открыть доску на GitHub",
    person: "На ком",
    repository: "Репозиторий",
    /** One of the ways of the team to look at it, with the name that it has there. */
    view: (name: string) => `Вид доски: ${name}`,
    noneOfMine: "На этой доске на тебе ничего нет.",
    empty: "На этой доске пока ничего нет.",
    more: (shown: number, more: number) => `Здесь первые ${shown}, на GitHub ещё ${more}.`,
    failed: "Доска не пришла",
    old: (problem: string, ago: string) => `${problem}. Доска здесь такая, какой была ${ago}.`,
    moveTo: (column: string) => `Перенести в «${column}»`,
    ask: "Перенести карточку на GitHub?",
    askText: (title: string, column: string, board: string) =>
      `«${title}» встанет в колонку «${column}» на доске «${board}». Это увидит вся команда. Дальше карточки переносятся сразу, без вопроса.`,
    move: "Перенести",
    staysPut: "Эта карточка стоит там, где её задача на GitHub. Переносить можно на доске команды.",
  },

  tasks: {
    title: "Задачи",
    number: (n: number) => `#${n}`,
    kinds: { issue: "Задача", pull: "Пул-реквест" } satisfies Record<Task["kind"], string>,
    states: {
      asked: "Ждёт твоего ревью",
      failing: "Проверки не прошли",
      changes: "Просят правки",
      ready: "Можно вливать",
      started: "Уже начата",
      going: "Проверки идут",
      review: "Ждёт ревью",
      open: "Открыт",
      draft: "Черновик",
      idle: "Никто не взял",
    } satisfies Record<TaskState, string>,
    /** What is said to an agent. */
    take: (n: number, title: string, url: string) => `Возьми задачу #${n}: ${title}\n${url}`,
    begin: "Начать чат",
    pulls: "Пул-реквесты",
    issues: "Открытые задачи",
    closes: (numbers: string) => `закрывает ${numbers}`,
    hasPull: (numbers: string) => `в работе: ${numbers}`,
    belongs: "Что с ней связано",
    /** `me` is the account there: some people have several, and `gh` sees only what one of them sees. */
    asOf: (ago: string, me?: string) => (me ? `GitHub, ${me}, ${ago}` : `GitHub, ${ago}`),
    askAgain: "Спросить GitHub ещё раз",
    onGitHub: "Открыть на GitHub",
    none: "Открытых задач нет.",
    noneOfMine: "На тебе задач нет.",
    showAll: "Показать все",
    signIn: "Войти в GitHub",
    allowBoards: "Разрешить читать доски",
    allowMoves: "Разрешить",
    /** Before the command that does the same as the button above it. */
    orType: "Или в Терминале:",
    /** Under the word that boards may not be read. */
    forgetIt: "Не напоминать",
    /** Among the tasks of everybody. */
    you: "ты",
    /** Before the names, for those who listen. */
    isOn: "На ком:",
    stand: "Статус:",
    whose: "Чьи задачи",
    some: (whose: string, n: number) => `${whose}, ${n}`,
    failed: (problem: string) => `Задачи не пришли. ${problem}`,
    actions: (n: number) => `Действия с задачей ${n}`,
  },

  /** The commits of a project with their branches, and who has made them. */
  history: {
    title: "История",
    all: "Вся история",
    none: "Коммитов здесь пока нет.",
    failed: (problem: string) => `История не открылась. ${problem}`,
    older: "Показать, что было раньше",
    begin: "Здесь всё началось",
    farther: "Дальше в прошлое страница не заглядывает, а git помнит всё.",
    whose: "Какие ветки показывать",
    onThisMac: "Ветки этого Mac",
    everybody: "Все ветки",
    /** The one that somebody has asked for by its address. */
    gone: (hash: string) => `Коммита ${hash} в этих ветках нет. Возможно, его переписали.`,
    loose: (n: number) => `Ещё не в коммитах: ${n} ${plural(n, "файл", "файла", "файлов")}`,
    branch: (name: string) => `Ветка ${name}`,
    remote: (name: string) => `Ветка ${name} на сервере`,
    tag: (name: string) => `Метка ${name}`,
    copy: (name: string) => `Рабочая копия ${name}, без ветки`,
    pull: (number: number, title: string) => `Пул-реквест ${number}: ${title}`,
    isOwn: "Папка проекта стоит здесь",
    liesIn: (path: string) => `Рабочая копия: ${path}`,
    isThere: "На сервере то же самое",
    more: (n: number) => `ещё ${n}`,
    /** Of a commit that was not pushed. */
    alone: "Ещё не на сервере",
    details: "Что изменилось",
    files: (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")}`,
    noFiles: "Файлы здесь не менялись.",
    stepFailed: (problem: string) => `Не удалось узнать, что изменилось. ${problem}`,
    changeOf: (path: string) => `Что изменилось в ${path}`,
    noLines: "В этом файле нет строк, которые можно показать.",
    moreLines: (n: number) => `Ещё ${n} ${plural(n, "строка", "строки", "строк")}`,
    copyHash: "Скопировать номер коммита",
    openThere: "На GitHub",
    ask: "Спросить агента",
    /** What is said to an agent. */
    askWords: (hash: string, subject: string) => `Объясни простыми словами, что изменил коммит ${hash} «${subject}» и зачем.`,
  },
  /** The page with all working copies of a project, and what may go of them. */
  worktrees: {
    /** In a sentence, how it is built. `main` is the branch in which everything comes together. */
    lead: (main: string) =>
      `Один и тот же проект лежит в нескольких папках, и в каждой своя ветка. Агенты работают в разных папках и не мешают ни друг другу, ни тебе. Когда готовое попадает в ${main}, папку можно убрать.`,
    single:
      "Сейчас вся работа идёт в одной папке. Можно завести рядом ещё одну, с тем же проектом и своей веткой: агент работает в ней, а твои файлы стоят на месте.",
    isMain: "папка проекта",
    weight: (n: number, size: string) => `${n} ${plural(n, "папка", "папки", "папок")}, вместе ${size}`,
    counting: "Считаю, сколько они занимают",
    standings: { working: "В работе", unsaved: "Сначала сохрани", free: "Можно убрать" } satisfies Record<Standing, string>,
    unsavedAbout: "Здесь есть то, чего больше нигде нет.",
    freeAbout: (size?: string) => (size ? `Освободится до ${size}. Ветки и коммиты останутся.` : "Ветки и коммиты останутся."),
    showFiles: "Показать файлы",
    merged: (main: string) => `всё уже в ${main}`,
    empty: "своих коммитов нет",
    /** How many commits it has that the main branch does not have, and the other way round. One of them is more than none. */
    apart: (ahead: number, behind: number, main: string) =>
      ahead > 0 ? `впереди ${main} на ${ahead}${behind > 0 ? `, позади на ${behind}` : ""}` : `позади ${main} на ${behind}`,
    onlyHere: (n: number) => `${n} ${plural(n, "коммит", "коммита", "коммитов")} только на этом Mac`,
    /** Over the lines that say what would be lost. */
    nowhereElse: "Чего больше нигде нет",
    andMore: (names: string, n: number) => `${names} и ещё ${n}`,
    quote: (words: string) => `«${words}»`,
    uncommitted: (names: string) => `Не в коммитах: ${names}`,
    unpushed: (names: string) => `Только на этом Mac: ${names}`,
    unmerged: (main: string, names: string) => (main ? `Ещё не в ${main}: ${names}` : `Только здесь: ${names}`),
    adrift: (names: string) => `Коммиты без ветки: ${names}`,
    unknown: (names: string) => `git этого не хранит: ${names}`,
    askToSave: "Попросить сохранить",
    /** What is said to an agent. */
    pleaseSave: (branch: string | undefined, server: boolean) => {
      const start = "Посмотри, что в этой рабочей копии ещё не сохранено, и разложи по понятным коммитам";
      if (!branch) return `${start}. Своей ветки здесь нет, сделай её.`;
      return server ? `${start}. Потом отправь ветку ${branch} на сервер.` : `${start}.`;
    },
    /** While the Mac looks at what would go. */
    looking: "Смотрю, не пропадёт ли что-нибудь.",
    /** Over the names of what is in no commit yet. */
    tooEarly: (branch: string) => `Копию ${branch} убирать рано`,
    goes: (size?: string) => (size ? `Папка удалится с диска, освободится до ${size}.` : "Папка удалится с диска."),
    branchStays: (branch: string) => `Ветка ${branch} и её коммиты останутся в проекте.`,
    aloneStays: (n: number) => `Из них ${n} только на этом Mac.`,
    lost: (names: string) => `Вместе с папкой пропадёт то, чего больше нигде нет: ${names}.`,
    chatsStay: (n: number) => (n === 1 ? "Чат отсюда продолжит в папке проекта." : "Чаты отсюда продолжат в папке проекта."),
    remove: "Убрать",
    removeAll: (n: number) => `Убрать все: ${n}`,
    removeAllTitle: (n: number) => `Убрать ${n} ${plural(n, "копию", "копии", "копий")}?`,
    frees: (size: string) => `Освободится до ${size}.`,
    allStays: "Ветки и коммиты останутся в проекте, а чаты оттуда продолжат в его папке.",
    allNames: (names: string) => `Уйдут: ${names}.`,
    isGoing: "Убираю",
    progress: (at: number, of: number) => `Убираю ${at} из ${of}`,
    stop: "Хватит",
    removed: (n: number, size?: string) =>
      `${plural(n, "Убрана", "Убраны", "Убрано")} ${n} ${plural(n, "копия", "копии", "копий")}${size ? `, освободилось до ${size}` : ""}.`,
    stayed: (branch: string, problem: string) => `${branch} осталась: ${problem}.`,
    /** Branches that lie in no folder. */
    branches: (n: number) => `Ветки без папки: ${n}`,
    branchMerged: (main: string) => `всё уже в ${main}`,
    branchAlone: "только на этом Mac",
    openBranch: "Открыть в своей папке",
    all: "Сколько они занимают и что можно убрать",
  },

  /** A task of GitHub that is read here. */
  task: {
    one: "Задача",
    /** In the form of a new chat. */
    choose: "Выбрать из GitHub",
    none: "Без задачи",
    find: "Найти задачу",
    nothing: "Такой задачи нет",
    onMe: "На мне",
    moreIn: (project: string) => `Ещё в проекте ${project}`,
    name: (n: number) => `Задача #${n}`,
    width: "Ширина задачи",
    /** What scrolls, for those who listen. */
    text: "Текст задачи",
    issue: { open: "Открыта", closed: "Закрыта", merged: "Закрыта" },
    pull: { open: "Открыт", closed: "Закрыт", merged: "Влит" },
    /** Before the name, for those who listen. */
    author: "Автор:",
    /** Instead of a name. */
    nobody: "Удалённый аккаунт",
    bot: "бот",
    empty: "Описания нет.",
    talk: "Обсуждение",
    earlier: (n: number) => `Раньше ещё ${n}, на GitHub`,
    verdicts: { approved: "Одобрено", changes: "Просит правки" } satisfies Record<NonNullable<TaskComment["verdict"]>, string>,
    unfold: "Показать",
    fold: "Свернуть",
    files: (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")}`,
    remarks: (n: number) => `${n} ${plural(n, "замечание", "замечания", "замечаний")} в коде`,
    closes: "Закрывает",
    isDoneIn: "В работе:",
    beginAnother: "Начать ещё один чат",
    failed: "Задача не открылась",
    old: (problem: string, ago: string) => `${problem}. Здесь то, что было ${ago}.`,
    /** `n` are on it already: GitHub puts the person beside them, and nobody is put off it. */
    take: (n: number) => (n > 0 ? "Добавить себя" : "Взять себе"),
    taken: (n: number) => `Задача #${n} теперь на тебе`,
    /** Over the field of a new chat about it. */
    follow: (n: number, column: string) => `Заодно перенести #${n} в «${column}» на GitHub`,
    /** Of the button that puts it into another column. */
    standsIn: (column: string, board: string) => `Статус: ${column}, доска «${board}»`,
  },

  /** Working copies of a project. */
  trees: {
    title: "Рабочие копии",
    one: "Рабочая копия",
    isMain: "основная",
    /** Under the title of a chat that works in one. */
    inCopy: (name: string) => `копия ${name}`,
    noBranch: "Без ветки",
    changed: (n: number) => `${n} ${plural(n, "файл изменён", "файла изменено", "файлов изменено")}`,
    clean: "всё в коммитах",
    ahead: (n: number) => `впереди на ${n}`,
    behind: (n: number) => `позади на ${n}`,
    gone: "папки больше нет",
    none: "В этой папке нет git, поэтому и копий нет.",
    failed: (problem: string) => `Копии не нашлись. ${problem}`,
    newChat: "Новый чат здесь",
    copyPath: "Скопировать путь",
    actions: (branch: string) => `Действия с копией ${branch}`,
    worksHere: "Чаты в этой копии",
    add: "Новая копия",
    addHint: "Отдельная папка со своей веткой",
    /** At a task, in the form of a new chat. */
    always: "Для каждой задачи новая копия",
    branch: "Название ветки",
    branchHint: (folder: string) => `Ляжет рядом с проектом, в ${folder}. Если такая ветка уже есть, откроется она.`,
    create: "Создать",
    creating: "Создаю",
    created: (branch: string) => `Копия ${branch} готова`,
    remove: "Убрать",
    removeTitle: (branch: string) => `Убрать копию ${branch}?`,
    removeGoneText: "Папки уже нет, git только забудет о ней. Ветка и её коммиты останутся.",
  },

  /** Notes and calls that lie beside the project. */
  /** Folders with calls, plans and notes that agents know beside the project. */
  context: {
    title: "Контекст",
    below: "Созвоны, планы, заметки",
    lead: "Созвоны, планы, заметки: всё, что агентам полезно знать, кроме самого проекта. Они заглядывают сюда сами, когда это нужно для дела, а сводка проекта берёт отсюда новое.",
    promise:
      "Файлы остаются на месте, и менять их агенты могут только с твоего разрешения. Прочитанное агентом уходит создателю его модели, как и всё, что он читает.",
    unconnected: "Подключи папку с созвонами, планами или заметками, например хранилище Obsidian. Агенты будут заглядывать в неё сами.",
    folders: "Папки с контекстом",
    connect: "Подключить папку",
    connectLong: "Подключить папку с контекстом",
    connectTo: (name: string) => `Подключить папку к проекту ${name}`,
    disconnect: (name: string) => `Отключить ${name}`,
    /** In the window for choosing a folder: it is meant for more than one project. */
    alsoForAll: "Для всех проектов",
    forAll: "Для всех проектов",
    forAllHint: "Эти папки знают агенты в каждом проекте. Проект может отказаться от любой из них на своей странице.",
    forOne: "Для одного проекта",
    noneYet: "нет",
    ofProject: (name: string) => `Контекст проекта ${name}`,
    shared: "для всех проектов",
    uses: (name: string) => `Агенты этого проекта знают папку ${name}`,
    count: (n: number) => `${n} ${plural(n, "папка", "папки", "папок")} с контекстом`,
    state: {
      looking: "Смотрю, что внутри",
      gone: "Папки сейчас нет: её переместили, или диск не подключён.",
      refused:
        "macOS не пускает в эту папку. Разрешить можно здесь: Системные настройки, Конфиденциальность и безопасность, Файлы и папки.",
      empty: "Текстовых заметок нет, но другие файлы агенты тоже смогут прочитать",
      notes: (n: number, when: string) => `${n} ${plural(n, "заметка", "заметки", "заметок")}, последняя ${when}`,
      most: (n: number) => `В поиск и сводку попадают ${n} самых новых`,
      read: (who: string, when: string) => `${who} читал ${when}`,
      unread: "Агенты сюда ещё не заглядывали",
    },
    /** Beside the field of a chat. */
    known: "Что знают агенты",
    knownProject: (name: string) => `Папка проекта ${name}`,
    /** Under the project in the form of a new chat. */
    also: (names: string[]) => `Контекст: ${names.join(", ")}`,
    question: "Есть созвоны, планы или заметки?",
    /** For the search: all the words that somebody could look for. */
    dropped: {
      offer: (name: string, project: string) =>
        `«${name}» это папка, приложить её нельзя. Зато агенты проекта «${project}» могут читать в ней сами.`,
      looking: "Ищу её на Mac",
      no: "Не надо",
      done: (path: string) => `Агенты теперь знают ${path}`,
    },
  },

  notes: {
    title: "Созвоны и заметки",
    none: "В подключённых папках пока нет заметок.",
    failed: (problem: string) => `Заметки не прочитались. ${problem}`,
    find: "Найти в заметках",
    nothing: "Ничего с такими словами.",
    open: "Открыть заметку",
    copyPath: "Скопировать путь",
    actions: (name: string) => `Действия с заметкой ${name}`,
  },

  /** All chats by what goes on in them. */
  board: {
    title: "Доска",
    columns: {
      queue: "Очередь",
      work: "В работе",
      needs: "Нужен я",
      review: "На проверке",
      done: "Готово",
    } satisfies Record<Column, string>,
    /** In a column without cards. */
    none: {
      queue: "Здесь то, что ещё не начато или не закончено.",
      work: "Сейчас никто не работает.",
      needs: "Никто не ждёт ответа.",
      review: "Всё новое просмотрено.",
      done: "Сюда уходит законченное, когда ты его посмотришь.",
    } satisfies Record<Column, string>,
    columnOf: (name: string, n: number) => `${name}, ${n}`,
    how: "Стрелки ведут по карточкам, Enter открывает чат, пробел берёт карточку, чтобы переставить.",
    toQueue: "В очередь",
    toDone: "В готовое",
    /** Over what the board shows and how. */
    show: "Показывать",
    byProject: "По проектам",
    /** Over the choice whose tasks are shown. */
    tasks: "Задачи GitHub",
    whose: { mine: "Мои", all: "Все", none: "Не показывать" } satisfies Record<Whose | "none", string>,
    /** What is chosen, when it is not what the board begins with. */
    allTasks: "Задачи всех",
    noTasks: "Без задач GitHub",
    asking: "Спрашиваю GitHub о задачах",
    /** The two ways to look at the board. */
    view: "Что на доске",
    views: { chats: "Чаты", team: "GitHub" } satisfies Record<View, string>,
    find: "Чат или задача",
    more: (n: number) => `Ещё ${n}`,
    /** For those who listen, while a card is carried with the keyboard. */
    taken: (title: string) => `Взято: ${title}. Стрелки выбирают колонку, пробел ставит, Escape возвращает.`,
    over: (column: string) => `Колонка: ${column}`,
    put: (title: string, column: string) => `${title}: теперь в колонке «${column}»`,
    back: "Осталось на месте",
    standsByItself: "Пока в чате работают или ждут ответа, его место выбирается само.",
    onlyTwo: "Сюда чат попадает сам. Поставить его можно в «Очередь» или «Готово».",
    empty: "На доске пока пусто",
    emptyText: "Здесь появятся чаты: кто работает, где нужен ты и что закончено.",
  },

  /** How the limits were spent over time. */
  spent: {
    range: "За какое время",
    days: (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`,
    summary: (days: number, percent: number, window: string | undefined) =>
      percent < 75
        ? `За ${days} дней не больше ${percent}%.`
        : `За ${days} дней доходило до ${percent}%${window ? `, чаще всего заполнялось окно «${window}»` : ""}.`,
    upTo: (percent: number) => `доходило до ${percent}%`,
    none: "История копится, пока Горыныч работает. Линия появится через пару часов.",
    /** Instead of the picture, for those who listen. */
    picture: (window: string, days: number, percent: number) => `${window}, за ${days} дней до ${percent}%`,
  },

  /** Over an open chat: every place with a word, one after the other. */
  find: {
    title: "Найти в этом чате",
    place: (at: number, all: number, more: boolean) => `${at} из ${all}${more ? "+" : ""}`,
    none: "Не нашлось",
    failed: "Не получилось",
    older: "Выше в чате",
    newer: "Ниже в чате",
  },

  /** What a shortcut does, for the settings, the tooltips and the search. */
  keys: {
    names: {
      search: "Найти",
      find: "Найти в этом чате",
      "needs-me": "К чату, который ждёт меня",
      "next-chat": "Следующий чат",
      "previous-chat": "Предыдущий чат",
      mode: "Сменить режим",
      mind: "Модель и сколько думать",
      stop: "Остановить ответы в чате",
      dictate: "Диктовать",
      archive: "Чат в архив",
      sidebar: "Скрыть боковую панель",
      overview: "Сводка проекта",
      net: "Поставить всех агентов на паузу или продолжить",
      "new-chat": "Новый чат",
      "own-window": "Чат в отдельном окне",
      back: "Назад",
      forward: "Вперёд",
      settings: "Настройки",
      "close-window": "Закрыть окно",
      slate: "Дать задачу спутнику из любой программы",
    } satisfies Record<ShortcutId, string>,
    taken: {
      copy: "Скопировать",
      paste: "Вставить",
      cut: "Вырезать",
      selectAll: "Выбрать всё",
      undo: "Отменить",
      redo: "Повторить",
      quit: "Выйти из приложения",
      reload: "Обновить страницу",
      minimize: "Свернуть окно",
      hide: "Скрыть приложение",
      newTab: "Новая вкладка",
      switchApps: "Переключить приложение",
      systemSearch: "Поиск на компьютере",
      bigger: "Крупнее",
      smaller: "Мельче",
      usualSize: "Обычный размер",
      send: "Отправить сообщение",
    } satisfies Record<Taken, string>,
    nobodyWaits: "Больше никто не ждёт.",
    /** A chat was to get a window of its own, and none is open. */
    noChat: "Сначала открой чат, тогда он выйдет в своё окно.",
    lastChat: "Последний чат",
  },

  common: {
    close: "Закрыть",
    cancel: "Отмена",
    back: "Назад",
    retry: "Повторить",
    ready: "Готово",
    copied: "Скопировано",
    copyFailed: "Не скопировалось. Выдели текст и скопируй сам.",
    loading: "Загружаю",
    failed: "Не получилось",
    save: "Сохранить",
    clear: "Очистить",
    /** At an edge that can be pulled. */
    edge: "Потяни, и станет шире или уже. Двойное нажатие вернёт обычную ширину.",
    percent: (value: number) => `${value}%`,
    names: (names: string[]) => list.format(names),
  },

  time: {
    now: "сейчас",
    momentAgo: "только что",
    ago: (span: string) => `${span} назад`,
    yesterday: "вчера",
    /** Over the things of one day. */
    today: "Сегодня",
    theDayBefore: "Вчера",
    lessThanMinute: "меньше минуты",
    seconds: (n: number | string) => `${n} с`,
    minutes: (n: number) => `${n} мин`,
    hours: (n: number) => `${n} ч`,
    days: (n: number) => `${n} дн`,
  },

  problem: {
    noConnection: "Нет связи с Mac.",
    unknown: (status: number) => `Mac ответил ошибкой ${status}.`,
  },

  connection: {
    lost: "Нет связи с Mac, переподключаюсь",
    neverTitle: "Mac не отвечает",
    neverText: "Проверь, что он включён и не спит. Я пробую снова сам, страницу обновлять не нужно.",
    tryNow: "Попробовать сейчас",
  },

  /**
   * On a phone that does not get through to the Mac: the step at which the way ends, and what can be done about it. `device` is
   * "iPhone" or "iPad", and missing for any other. `when` is the last word of the Mac, "14:03" or "22 дек., 14:03".
   */
  way: {
    /** The step at which the way ends. */
    title: {
      looking: "Mac не отвечает",
      offline: "Здесь нет интернета",
      no_internet: "Интернет здесь не работает",
      no_tailscale: "Эта сеть не пускает к Tailscale",
      stranger: "Вместо Mac отвечает кто-то другой",
      busy: "Mac занят",
      slow: "Связь слишком слабая",
      asleep: "Mac, скорее всего, спит",
      refused: "Дорога до Mac обрывается сразу",
      silent: "Mac не отвечает",
      away: "Похоже, это не домашняя сеть",
    } satisfies Record<Verdict, string>,
    /** What can be done about it. */
    what: {
      looking: () => "Смотрю, где обрывается дорога до него.",
      offline: () => "Горыныч откроется сам, как только появится связь.",
      no_internet: () =>
        "Не отвечает никто: ни Apple, ни Tailscale, ни твой Mac. Так бывает при слабом сигнале, в Wi-Fi, где сначала нужно войти на его странице, и когда завис VPN. Открой любой сайт, а если не поможет, выключи VPN.",
      no_tailscale: () =>
        "Через него идёт дорога к твоему Mac, а остальной интернет работает. Попробуй мобильную сеть вместо Wi-Fi или наоборот. Если включён VPN, выключи его на минуту.",
      stranger: () => "Так выглядит Wi-Fi, в котором сначала нужно войти на его странице. Открой любой сайт и войди.",
      busy: () => "Он не спит, и дорога до него цела, но на нём столько работы, что Горыныч не успевает ответить. Откроется сам.",
      slow: () => "Mac отвечает, а страница сюда не доходит. Горыныч пробует дальше сам. Быстрее может оказаться другая сеть.",
      asleep: (device?: string) =>
        `Последний раз он отвечал, когда работал от батареи. С закрытой крышкой он от неё засыпает, и ${device ? `с ${device}` : "отсюда"} его не разбудить. Горыныч откроется сам, когда Mac проснётся. Если он точно не спит, выключи здесь VPN на минуту.`,
      refused: (device?: string) =>
        `Интернет и Tailscale работают. Чаще всего так мешает VPN ${device ? `на ${device}` : "на этом устройстве"}: выключи его на минуту или смени Wi-Fi на мобильную сеть. Не помогло: значит, Mac без сети или спит, или на нём закрыт доступ снаружи.`,
      silent: (device?: string) =>
        `Дорога до него есть, а сам он молчит: спит, выключен или остался без сети. ${device ? `С ${device}` : "Отсюда"} его не разбудить. Горыныч откроется сам, как только Mac ответит.`,
      away: (device?: string) =>
        `Этот адрес работает только в одной сети с твоим Mac. Проверь, что ${device ? `на ${device}` : "здесь"} включён Wi-Fi и что это та же сеть. Если сеть та, значит, Mac спит или на нём закрыта дверь. Откроется само, как только он ответит.`,
    } satisfies Record<Verdict, (device?: string) => string>,
    /** The same in the line under the title of a page, while what is on it stays. Beside three buttons a phone has room for twenty letters. */
    short: {
      looking: "Нет связи с Mac",
      offline: "Нет интернета",
      no_internet: "Интернет не работает",
      no_tailscale: "Tailscale недоступен",
      stranger: "Нужен вход в Wi-Fi",
      busy: "Mac занят, жду ответа",
      slow: "Слабая связь",
      asleep: "Mac, похоже, спит",
      refused: "Mac недоступен",
      silent: "Mac не отвечает",
      away: "Не домашняя сеть",
    } satisfies Record<Verdict, string>,
    why: "Почему нет связи с Mac",
    steps: "Что проверено",
    net: {
      good: (device?: string) => (device ? `Интернет на ${device} есть` : "Интернет есть"),
      bad: (device?: string) => (device ? `Интернета на ${device} нет` : "Интернета нет"),
      going: () => "Проверяю интернет",
      unknown: () => "Интернет отсюда пока не проверить",
    },
    tailscale: {
      good: "Tailscale отвечает",
      bad: "Tailscale не отвечает",
      going: "Проверяю Tailscale",
      unknown: "Tailscale отсюда пока не проверить",
    },
    address: {
      going: "Стучусь в Mac",
      unknown: "Адрес Mac отсюда пока не проверить",
      answered: "Адрес Mac отвечает",
      busy: "Адрес Mac отвечает",
      refused: "Адрес Mac отказал сразу",
      broken: "Адрес Mac оборвал разговор",
      silent: "Адрес Mac молчит",
      wrong: "По адресу Mac отвечает кто-то другой",
    } satisfies Record<Ending | "going" | "unknown", string>,
    mac: {
      awake: "Mac не спит",
      heard: (when: string, onBattery: boolean) => `Последний ответ Mac: ${when}, ${onBattery ? "он был на батарее" : "он был на зарядке"}`,
      unknown: "Про сам Mac отсюда ничего не видно",
    },
    tryNow: "Попробовать сейчас",
    trying: "Пробую",
    asked: (time: string) => `Проверено в ${time}`,
  },

  nav: {
    label: "Разделы",
    sidebar: "Боковая панель",
    chats: "Чаты",
    accounts: "Подписки",
    projects: "Проекты",
    board: "Доска",
    settings: "Настройки",
    system: "Система",
    newChat: "Новый чат",
    newChatIn: (project: string) => `Новый чат в проекте ${project}`,
    needsMe: "Нужен я",
    needsMeCount: (n: number) => `${n} ${plural(n, "чат ждёт", "чата ждут", "чатов ждут")} ответа`,
    /** Over what has ended while the person was away: at night, and at any other time. */
    overnight: "За ночь",
    meanwhile: "Пока тебя не было",
    readAll: "Отметить всё прочитанным",
    archive: "Архив",
    allChats: "Все чаты",
    limits: "Лимиты подписок",
    /** What is seen of it, where there is room for a word. */
    limitsShort: "Лимиты",
    collapse: "Свернуть панель",
    sidebarWidth: "Ширина панели",
    expand: "Развернуть панель",
    home: "Горыныч, на главную",
  },

  chats: {
    title: "Чаты",
    empty: "Пока ни одного чата",
    emptyText: "Выбери проект и тех, кто будет отвечать. Можно сразу нескольких.",
    noProject: "Проект убран из списка",
    waiting: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "ждут" : "ждёт"} ответа`,
    working: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "работают" : "работает"}`,
    nobody: "Без участников",
    untitled: "Без названия",
    trash: "Корзина",
    where: "Какие чаты показать",
    filters: "Фильтры",
    words: "Название чата",
    project: "Проект",
    account: "Подписка",
    activity: "Состояние",
    needs: "Нужен я",
    inWork: "В работе",
    /** Over the chats that the person has pinned. */
    pinned: "Закреплённые",
    free: "Свободные",
    reset: "Сбросить",
    /** What the list is narrowed by, one after another. A press takes one away. */
    chosen: "Выбрано",
    takeBack: (name: string) => `Убрать: ${name}`,
    typed: (words: string) => `«${words}»`,
    showAll: (n: number) => `Показать все ${n}`,
    showMore: (n: number) => `Показать ещё ${n}`,
    showLess: "Свернуть",
    showAllOf: (n: number, project: string) => `Показать все ${n}, проект ${project}`,
    showLessOf: (project: string) => `Свернуть, проект ${project}`,
    filter: "Проект или чат",
    filterNothing: "Ни проекта, ни чата с такими словами.",
    sidebarEmpty: "Здесь появятся проекты и чаты.",
    nothing: "Ничего не подошло",
    nothingText: "Убери часть условий или поищи эти слова в переписке.",
    searchInside: "Искать в переписке",
    archiveEmpty: "В архиве пусто",
    archiveEmptyText: "Сюда уходят чаты, которые не нужны под рукой. Вернуть их можно в любой момент.",
    trashEmpty: "Корзина пуста",
    trashText: "Удалённые чаты лежат здесь 30 дней, потом стираются сами.",
    emptyTrash: "Очистить корзину",
    erasedInDays: (n: number) => `Сотрётся через ${n} ${plural(n, "день", "дня", "дней")}`,
    erasedSoon: "Сотрётся меньше чем через сутки",
  },

  /** The mark at the left of a title, in words. */
  status: {
    failed: "Не закончил, ты ещё не смотрел",
    unread: "Есть новое",
    /** Of a project whose chats are folded away. */
    inside: {
      waits: "внутри ждут ответа",
      failed: "внутри есть ошибка",
      unread: "внутри есть новое",
      works: "внутри работают",
    },
  },

  chat: {
    missing: "Такого чата нет",
    missingText: "Возможно, ссылка старая или чат открыт на другом Mac.",
    toChats: "К чатам",
    loadFailed: "Чат не загрузился",
    empty: "Здесь пока пусто",
    emptyText: "Напиши первое сообщение. Ответят все, кто отмечен внизу.",
    emptyTextOne: (name: string) => `Напиши первое сообщение, ответит ${name}.`,
    olderFailed: "Более ранние сообщения не загрузились.",
    laterFailed: "Следующие сообщения не загрузились.",
    yourMessage: "Твоё сообщение",
    /** Under the first lines of a long one. */
    whole: (lines: number) => (lines > 1 ? `Показать целиком, ${lines} ${plural(lines, "строка", "строки", "строк")}` : "Показать целиком"),
    lessOfIt: "Свернуть",
    answerOf: (name: string) => `Ответ: ${name}`,
    down: "Вниз",
    /** Something was written there since the person has gone up. */
    downToNew: "Новое ниже",
    lookingFor: "Ищу это место в чате",
    placeGone: "Этого сообщения в чате нет, показываю конец.",
    inTrash: (when: string) => `Чат в корзине. ${when}.`,
    inArchive: "В архиве",
    outOfArchive: "Вернуть",
    gone: "Бывший участник",
    settings: "Участники и настройки",
    table: "Таблица",
    code: "Код",
    copyCode: "Скопировать код",
    image: (alt: string) => (alt ? `Картинка: ${alt}` : "Картинка"),
    checked: "Сделано",
    unchecked: "Не сделано",
  },

  /** What can be done with something that was said. */
  said: {
    copy: "Скопировать",
    copyMine: "Скопировать сообщение",
    copyAnswer: (name: string) => `Скопировать ответ: ${name}`,
    bare: "Скопировать без разметки",
    /** What stands under the last action, without the words in between. */
    outcome: "Скопировать только итог",
    round: (n: number) => (n > 1 ? "Скопировать вопрос и все ответы" : "Скопировать вопрос и ответ"),
    actsOfMine: "Действия с сообщением",
    actsOfAnswer: (name: string) => `Действия с ответом: ${name}`,
    change: "Изменить",
    changeMine: "Изменить сообщение",
    changing: "Изменение сообщения",
    newWords: "Новый текст сообщения",
    sendAgain: "Отправить ещё раз",
    stopAndSend: "Остановить и отправить",
    anew: "Ответить заново",
    anewOf: (name: string) => `Ответить заново: ${name}`,
    /** The same question to somebody who was not asked. */
    askToo: (name: string) => `Спросить и ${name}`,
    askFailed: (name: string, problem: string) => `Не получилось спросить: ${name}. ${problem}`,
    stops: (names: string[]) =>
      `${list.format(names)} ещё ${names.length > 1 ? "отвечают и остановятся" : "отвечает и остановится"}.`,
    filesStay: "Файлы останутся как есть.",
    changed: (n: number) => `С тех пор ${plural(n, "изменён", "изменены", "изменено")} ${n} ${plural(n, "файл", "файла", "файлов")}`,
    commandsOnly: "С тех пор агенты запускали команды, а те могли изменить файлы.",
    commandsToo: "Команды могли изменить и другие файлы",
    putAside: "Продолжение осталось в прежнем варианте.",
    /** At the end of an answer that is longer than the view. */
    toBeginning: "К началу",
    toAnswerOf: (name: string) => `К ответу: ${name}`,
    toBeginningOf: (name: string) => `К началу ответа: ${name}`,
  },

  /** Files of the folder that go back to how they were before a message. */
  before: {
    /** In the form of a message that is changed. */
    withMessage: "Вернуть файлы, какими они были до этого сообщения",
    /** Over the field, before an older version of the chat goes on. */
    withWay: "Вернуть файлы, какими они были в этом варианте",
    /** In the menu of a message, and over the list. */
    act: "Вернуть файлы",
    title: "Файлы до этого сообщения",
    lead: "Они станут такими, какими были до него. Разговор останется как есть, а агенты узнают о файлах со следующим сообщением.",
    files: (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")}`,
    list: "Какие файлы вернутся",
    /** Of a file that only these answers have changed. One that becomes what it was says nothing. */
    how: { goes: "новый, исчезнет", returns: "появится снова", lines: "уйдут только эти правки" },
    /** No agent has named it, and it may have been somebody else. The sentence below the list says what to do about that. */
    duringCommand: "менялся во время команды",
    others: "Их меняли и другие",
    /** Who else has had a file in hand. */
    hands: (names: string[]) => `Ещё меняли: ${list.format(names)}.`,
    you: "ты или другая программа",
    chat: (title: string) => `чат «${title}»`,
    lostChat: "удалённый чат",
    howShared: {
      back: "Станет прежним целиком, и те правки пропадут.",
      goes: "Исчезнет целиком.",
      returns: "Появится снова, каким был.",
      lines: "Уйдут только правки этих ответов, остальное сохранится.",
    },
    closed: "Не вернутся",
    but: {
      large: "больше 5 МБ",
      link: "это ссылка",
      filter: "лежит в Git LFS или шифруется",
      order: "настройка для программ",
      key: "в нём ключ, такие не запоминаются",
      lost: "неизвестно, что в нём было",
    },
    /** Files that only somebody else has changed. */
    beside: (n: number) =>
      `Ещё ${n} ${plural(n, "файл изменился", "файла изменились", "файлов изменились")} без участия этих ответов и ${plural(n, "останется", "останутся", "останутся")} как есть.`,
    commits: (n: number) => `${n} ${plural(n, "коммит", "коммита", "коммитов")} с тех пор ${plural(n, "останется", "останутся", "останутся")} в истории.`,
    byCommand: "Файлы, которые менялись во время команды, агент сам не называл. Если такой файл правил кто-то ещё, сними с него галочку.",
    same: "Файлы такие же, как были до этого сообщения.",
    /** The answers have left nothing in them, and somebody else has. */
    onlyOthers: (n: number) =>
      `Возвращать нечего: от этих ответов в файлах ничего не осталось. ${n} ${plural(n, "файл изменился", "файла изменились", "файлов изменились")} без их участия и ${plural(n, "останется", "останутся", "останутся")} как есть.`,
    looking: "Смотрю, какие файлы изменились",
    failed: (problem: string) => `Не получилось посмотреть на файлы. ${problem}`,
    no: {
      off: "Горыныч не запоминает файлы перед сообщениями: в настройках, в «Чатах», это выключено.",
      never: "Какими файлы были до этого сообщения, неизвестно. Горыныч запоминает их перед каждым новым и хранит 30 дней.",
      late: "Агент взялся за файлы раньше, чем Горыныч успел их запомнить.",
      moved: "С тех пор чат переехал, а те файлы остались в прежней папке.",
      gone: "Папки этого чата сейчас нет на месте. Может быть, отключён диск.",
      branch: "В папке теперь другая ветка. Вернись на прежнюю, и файлы можно будет вернуть.",
      too_much: "В этой папке слишком много файлов, чтобы их запоминать.",
      broken: "С тех пор в папке сразу изменилось слишком много, и уже не понять, что было раньше.",
    },
    back: (n: number) => `Вернуть ${n} ${plural(n, "файл", "файла", "файлов")}`,
    backAndSend: (n: number) => `Вернуть ${n} ${plural(n, "файл", "файла", "файлов")} и отправить`,
    stopFirst: (names: string[]) =>
      `${list.format(names)} ещё ${names.length > 1 ? "отвечают" : "отвечает"}. Останови ответ, и файлы можно будет вернуть.`,
    stop: "Остановить",
    /** In a notice and in the chat. */
    returned: (n: number) => `${n} ${plural(n, "файл вернулся", "файла вернулись", "файлов вернулись")} к прежнему виду`,
    stayed: (n: number) => `Не получилось вернуть ${n} ${plural(n, "файл", "файла", "файлов")}`,
    undone: (n: number) => `Возврат отменён: ${n} ${plural(n, "файл", "файла", "файлов")} снова как перед ним`,
    undo: "Отменить",
    /** Of an undoing. */
    again: "Вернуть ещё раз",
    more: (n: number) => `и ещё ${n}`,
    notBack: (problem: string) => `Файлы остались как есть. ${problem}`,
    /** The list was read by a page that is not there any more. */
    onlyWords: "Файлы успели измениться и останутся как есть. Повтори, и уйдёт только сообщение.",
    settings: {
      title: "Файлы до сообщений",
      keep: "Помнить файлы перед каждым сообщением",
      keepHint: "Тогда их можно вернуть вместе с сообщением. Они лежат только на этом Mac, не дольше 30 дней.",
      offHint: "Новое не запоминается, а сохранённое сотрётся в течение дня.",
      size: (size: string) => `Сейчас занимают ${size}`,
      nothing: "Пока ничего не сохранено",
      forget: "Стереть",
      forgetTitle: "Стереть сохранённые файлы?",
      forgetText: "Вернуть файлы к прежним сообщениям будет нельзя. С файлами в проектах ничего не случится.",
      forgotten: "Стёрто. Файлы перед новыми сообщениями запоминаются дальше.",
      gone: "Стёрто.",
    },
  },

  /** A chat that begins with a part of another one. */
  branch: {
    here: "Новый чат отсюда",
    only: (name: string) => `Новый чат только с ${name}`,
    failed: (problem: string) => `Новый чат не получился. ${problem}`,
    /** The name of the other chat follows. */
    from: "Начало взято из чата",
    to: "Отсюда отделился чат",
  },

  /** Several versions of a message or an answer, and the way from one to another. */
  ways: {
    ofMessage: "Варианты сообщения",
    ofAnswer: (name: string) => `Варианты ответа: ${name}`,
    place: (n: number, all: number) => `${n} из ${all}`,
    earlier: "Предыдущий вариант",
    later: "Следующий вариант",
    failed: (problem: string) => `Другой вариант не открылся. ${problem}`,
    looking: "Другой вариант разговора. Напиши, и он продолжится.",
    /** Whoever is at work in the version that counts now. */
    stops: (names: string[]) => `${list.format(names)} тогда ${names.length > 1 ? "остановятся" : "остановится"}.`,
    back: "К текущему",
  },

  member: {
    starting: "Запускается",
    thinking: "Думает",
    writing: "Пишет",
    queued: "Ответит, когда закончит прошлое",
    /** It has read the next message before it had said anything to this one. */
    below: "Ответ ниже, сразу на оба сообщения",
    sent: "Отправлено",
    noAnswer: "Без ответа",
    stopped: "Остановлено",
    failed: "Не закончил",
    failedBecause: (problem: string) => `Не закончил. ${problem}`,
    finished: (name: string) => `${name}: ответ готов`,
    stop: (name: string) => `Остановить: ${name}`,
    /** Asks whom. */
    stopSome: "Остановить",
    stopAll: "Всех",
    stopFailed: (name: string, problem: string) => `Не получилось остановить: ${name}. ${problem}`,
    /** An answer has broken off or was stopped, and there is something of it. */
    goOn: "Продолжить",
    /** The same, with nothing done yet. */
    again: "Повторить",
    forOne: (words: string, name: string) => `${words}: ${name}`,
    goOnAll: "Продолжить всем",
    againAll: "Повторить всем",
    againFailed: (name: string, problem: string) => `Не получилось продолжить: ${name}. ${problem}`,
  },

  /** What the app wears, on a page of its own. */
  wardrobe: {
    title: "Гардероб",
    lead: "Темы, спутники и значки: во что Горыныч одет.",
    mirror: "Как это выглядит вместе",
    themes: "Темы",
    companions: "Спутники",
    icons: "Значки",
    nobody: "Выбери спутника ниже, и он встанет на край поля.",
    /** The part of a shelf that fills by itself: a thing for each deed in the chronicle. */
    fromDeeds: "За дела",
    fromDeedsHint: "Приходят сами, по одной вещи за каждое дело. Какие уже сделаны, помнит",
    toChronicle: "Летопись",
    parcel: "Свёрток",
    byItself: "Развернётся сам. За что, не скажем.",
    looking: "Смотрю, пришло ли",
    shows: (name: string) => `Что умеет ${name}`,
    poses: {
      rests: "Тихо",
      walks: "Гуляет",
      sits: "Ты пишешь",
      works: "Идёт работа",
      needed: "Нужен ты",
      done: "Трудное сделано",
      spent: "Кончился лимит",
      sleeps: "Ночь",
    } satisfies Record<Pose, string>,
  },

  /**
   * What was done together, as gingerbreads. The names are those of the tales, and under each stands in plain words what has happened. `fact` and `word` are
   * pressed into the back: what it was, and what somebody has said to it. Where names come in, they are those who have really done it.
   */
  chronicle: {
    title: "Летопись",
    lead: "Что вы сделали вместе. Считается само, спешить некуда.",
    hint: "Что было сделано вместе, пряниками. Считается само.",
    fresh: "Новое",
    loading: "Листаем чаты.",
    failed: "Летопись не открылась",
    none: "Что вы сделали вместе. Считается само, и первый пряник ещё в печи.",
    /** Before the first look at it: everything that was there already. */
    before: (many: number) =>
      `Пока никто не считал, испеклось ${["два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать"][many - 2] ?? many}`,
    beforeText: "За этими работами вас застали ещё до летописи.",
    oven: "В печи",
    ovenLead: "Румянится, пока вы работаете.",
    unnamed: "Пока без имени",
    commits: (have: number, of: number) => `${have} ${plural(have, "коммит", "коммита", "коммитов")} из ${of}`,
    boxes: "Не открывать",
    boxesLead: "Откроются сами. Что внутри, не скажем.",
    box: "НЕ ОТКРЫВАТЬ",
    /** What comes out of it when somebody tries nevertheless, one after the other. */
    fromTheBox: { first: "ПРОСИЛИ ЖЕ", second: "НУ ПРАВДА", third: "ОНО СПИТ", last: "ЛАДНО, КЫШ" },
    showAll: "Открыть всё сразу",
    hideAll: "Спрятать, чего ещё не было",
    toCome: "Ещё впереди",
    toComeWord: "Место для даты",
    off: "Без летописи",
    isOff: "Летописи нет",
    isOffText: "Ничего не считается, и никто о ней не напомнит. Вернёшь, и посчитается всё, что было.",
    on: "Вернуть летопись",
    turnOver: "Перевернуть",
    showOthers: "Показать другому",
    copied: "Картинка в буфере обмена. Чата и даты на ней нет.",
    how: "Пряник. Стрелки поворачивают, Enter переворачивает.",
    front: (title: string, line: string) => `${title}. ${line}`,
    back: (words: string) => `На обороте: ${words}`,
    chat: (name: string) => `Чат «${name}»`,
    openChat: "Открыть чат",
    chatIsGone: "Чата уже нет",
    said: (word: string) => `«${word}»`,
    baked: (title: string) => `Испеклось: ${title}`,
    /** With each gingerbread comes something to wear. */
    reward: {
      icon: "Значок к этому прянику",
      palette: "Тема к этому прянику",
      wear: "Надеть",
      giveBack: "Снять",
      withIt: {
        icon: (name: string) => `К прянику прилагается значок «${name}».`,
        palette: (name: string) => `К прянику прилагается тема «${name}».`,
      },
      withThem: "К каждому прилагается вещь, она уже в гардеробе.",
      /** Once, for whoever had gingerbreads before anything came with them. */
      came: (many: number) => `В гардероб ${plural(many, "пришла", "пришли", "пришло")} ${many} ${plural(many, "вещь", "вещи", "вещей")}`,
      cameText: "По одной за каждое дело, которое уже есть в Летописи.",
      toWardrobe: "К каждому делу прилагается вещь для гардероба.",
    },
    look: "Посмотреть",
    later: "Потом",
    deeds: {
      three: {
        title: "Одна голова хорошо",
        line: (names: string[]) => `Спрошены были ${names.length === 2 ? "двое" : "все трое"} сразу, и каждый ответил своё.`,
        fact: (names: string[]) => `Первый вопрос\nсразу ${names.length === 2 ? "двоим" : "всем троим"}.`,
        word: "Мы ошибаемся по-разному",
        hint: "Один ответ хорошо. А если спросить сразу нескольких?",
      },
      head: {
        title: "Отрубили голову, выросла другая",
        line: "В тот день кончился лимит, а работа не кончилась.",
        fact: "Лимит кончился,\nработа нет.",
        word: "Рубите: у меня вторая подписка",
        hint: "Однажды кончится лимит. Не расстраивайся.",
      },
      check: {
        title: "Доверяй, но проверяй",
        line: "И нашёл один ошибку у другого, и не промолчал.",
        fact: ([finder, other]: string[]) => (finder && other && finder !== other ? `${finder} нашёл ошибку\nу ${other}.` : "Один нашёл ошибку\nу другого."),
        word: "Уверенно, красиво, неправильно",
        hint: "Пусть один посмотрит, что сделал другой.",
      },
      night: {
        title: "Утро вечера мудренее",
        line: "Сели за работу в сумерках, а к утру было готово.",
        fact: "Работа шла всю ночь\nи к утру готова.",
        word: "Ты спал. Мы нет",
        hint: "Кто-то должен поспать, пока остальные работают.",
      },
      bun: {
        title: "Колобок",
        line: "Долго ловили ошибку двое, а поймал третий.",
        fact: "Двое не поймали ошибку,\nтретий поймал.",
        word: ([first, second, third]: string[]) =>
          first && second && third ? `Я от ${first} ушёл, я от ${second} ушёл, к ${third} пришёл` : "Я от первого ушёл, я от второго ушёл, к третьему пришёл",
        hint: "Если двое не поймали, позови третьего.",
      },
      fish: {
        title: "Золотая рыбка",
        line: "Трижды переделали и вернули, как было.",
        fact: "Три круга правок\nи снова первый вариант.",
        word: "Верните, как было",
        hint: "Бывает, что лучше всего было вначале.",
      },
      thirty: {
        title: "Тридцать три богатыря",
        line: "И стало коммитов тридцать три, и все были по делу.",
        fact: "33 коммита\nв одном проекте.",
        word: "Все как на подбор: fix, fix, fix",
        hint: "Начинается всё с одного коммита.",
      },
      turnip: {
        title: "Репка",
        line: "Тянули все трое, и ты с ними, и вытянули.",
        fact: "Одну задачу тянули\nвсе трое и ты.",
        word: "Последний коммит сделала мышка",
        hint: "Тянуть надо всем вместе, до самого коммита.",
      },
      stove: {
        title: "Тридцать лет и три года",
        line: "Лежал проект три месяца, а потом встал и пошёл.",
        fact: "Проект лежал три месяца\nи встал.",
        word: "Встал и сделал",
        hint: "Вспомни про то, что давно лежит.",
      },
      what: {
        title: "То, не знаю что",
        line: "Сказано было три слова, и сделано с первого раза.",
        fact: "Просьба в три слова,\nпринято с первого раза.",
        word: "Принёс. Не знаю что",
        hint: "Скажи коротко. Очень коротко.",
      },
      iron: {
        title: "Куй железо, пока горячо",
        line: "Двое взялись разом, и никто никому не попал по пальцам.",
        fact: "Двое работали разом\nнад одним делом.",
        word: "Пальцы целы",
        hint: "Два молота, одно железо.",
      },
      wolf: {
        title: "Работа не волк",
        line: "Неделю никто ничего не просил. В лес она не убежала.",
        fact: "Неделю отдыхали,\nи ничего не случилось.",
        word: "Я тут ни при чём",
        hint: "Отдохни неделю. Правда.",
      },
    } satisfies Record<DeedId, DeedWords>,
  },

  /** Pictures of the app. Each has a name and says something about work. */
  icons: {
    title: "Значок",
    hint: "Стоит в Dock и в Finder, и когда приложение закрыто тоже. iPhone возьмёт его, если заново добавить страницу на экран «Домой».",
    all: {
      heads: ["Три головы", "Одна всегда на посту."],
      hats: ["С Новым годом", "Шапок хватило на всех."],
      asleep: ["Отбой", "Всё сделано. Говори тише."],
      cough: ["Кхе-кхе", "Лимит кончился. Бывает."],
      fire: ["С огнём", "Починилось с первого раза."],
      stove: ["На печи", "Тридцать три года лежал. Теперь работают другие."],
      hut: ["Избушка", "К лесу задом, к тебе передом."],
      dark: ["В темноте", "Свет погасили, а они работают."],
      dots: ["Точки", "Для тех, кто помнит первый монитор."],
      prince: ["Иду на вы", "Предупреждает, прежде чем прийти."],
      egg: ["Игла в яйце", "Где лежит твой вход? Там, где и лежал."],
      choir: ["Хор", "Спелись. Только слова у всех разные."],
      newhead: ["Отросла", "Ещё с пластырем, а уже с мнением."],
      lens: ["Под лупой", "Сказано, что всё работает. Ну-ну."],
      rooster: ["Кукареку", "Готово. Теперь об этом знают все."],
      bun: ["Колобок", "От двоих ушёл. Про третьего ему не сказали."],
      turnip: ["Репка", "В спринт не влезла. В значок тоже."],
      boots: ["Встал и пошёл", "Три месяца лежал. Первыми не выдержали сапоги."],
      unknown: ["Не знаю что", "Сделано строго по описанию."],
    } satisfies Record<Icon, readonly [name: string, about: string]>,
  },

  /** A box on the edge of the field before the New Year, and what is in it. */
  present: {
    label: "Подарок к Новому году",
    title: (year: number, isHere: boolean) => (isHere ? `С Новым ${year} годом` : `С наступающим ${year} годом`),
    about: "Тема с ёлкой, Дед Мороз и значок, на котором шапок хватило на всех.",
    tryOn: "Примерить",
    no: "Не надо",
    tried: "Как тебе?",
    triedText: "Снегурочка ждёт в гардеробе, это в настройках. Там и всё остальное.",
    keep: "Оставить",
    giveBack: "Вернуть, как было",
  },

  /** What whoever opens the app for the first time sees. */
  meeting: {
    title: "Знакомство",
    skip: "Пропустить",
    who: "Горыныч собирает твоих агентов",
    whoLead: "Работают на подписках, которые у тебя уже есть.",
    states: {
      checking: "проверяю вход",
      ready: "готов",
      signed_out: "нужно войти",
      not_installed: "не установлен",
      problem: "не отвечает",
    } satisfies Record<AccountStatus, string>,
    install: "Поставить",
    nobody: "Хватит и одной программы. Как только она будет готова, выберем папку.",
    where: "Где работаем?",
    whereKnown: "Здесь они уже работали в терминале.",
    whereNew: "Агенты читают и меняют файлы в папке проекта.",
    choose: "Выбрать папку",
    other: "Другая папка",
    ask: (names: string[]) => (names.length > 2 ? "Спроси сразу троих" : names.length > 1 ? "Спроси сразу двоих" : `Спроси ${names[0]}`),
    askLead: (count: number, folder: string) =>
      count > 1 ? `Они прочтут папку «${folder}» и ответят рядом.` : `Он прочтёт папку «${folder}» и ответит.`,
    field: "Первый вопрос",
    question: "Что это за проект и с чего бы ты начал? Два-три предложения, ничего не меняй.",
    send: "Спросить",
    sending: "Спрашиваю",
    checkTitle: "Теперь пусть один проверит другого",
    checkText: "Ошибаются они по-разному, и второй часто видит то, что пропустил первый.",
    check: (checker: string, other: string) => `${checker}, проверь ${other}`,
    checkWords: (other: string) => `Проверь, что ответил ${other}: всё ли верно и чего не хватает. Коротко, ничего не меняй.`,
    later: "Потом",
    aloneTitle: "Вдвоём они проверяют друг друга",
    aloneText: "Подключи вторую программу, когда захочешь, и она сможет проверять первую.",
    connect: "Подключить",
    stays: "Горыныч посидит тут",
    staysText: "Принесёт письмо, когда ты нужен. Сменить или убрать его можно правой кнопкой.",
    fine: "Хорошо",
  },

  /** Whoever stands on the edge of the field and shows how things are. */
  companion: {
    title: "Спутник",
    lead: "Стоит на краю поля и показывает, как идут дела. Молчит. Только в широком окне.",
    names: {
      gorynych: "Горыныч",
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
    } satisfies Record<Companion, string>,
    none: "Никого",
    away: "Убрать",
    needed: "Нужен ты",
    /** In the chats or on the desktop of the Mac. Only in the app. */
    chooseFirst: "Выбери, кто это будет, и его можно выпустить на рабочий стол, поверх всех окон.",
    /** Once. */
    offer: {
      title: "Выпустить его на рабочий стол?",
      text: "Встанет на Док, поверх окон. По нему видно, как идут дела во всех чатах, ему можно дать задачу и ответить агенту, не открывая Горыныча. Двигается мышью, прячется одним нажатием.",
      yes: "Выпустить",
      no: "Не надо",
    },
    where: "Где он стоит",
    inChats: "В чатах",
    onDesktop: "На рабочем столе",
    leadOut: "Стоит на Доке, поверх окон, и показывает, как идут дела во всех чатах. Говорит, только когда что-то изменилось.",
    letOut: "Выпустить на рабочий стол",
    hidden: "Скрыт",
    hiddenTillTomorrow: "Скрыт до завтра",
    show: "Показать",
    /** `keys`: as they are written in a menu. */
    keys: (keys: string) => `Звать клавишами ${keys}`,
    keysHint: "Из любой программы. Поменять можно в разделе «Клавиши».",
    keysTaken: "Это сочетание занято другой программой. Выбери другое в разделе «Клавиши».",
    aside: "Сейчас его не видно: этот экран видит кто-то ещё, например запись, созвон или удалённый доступ.",
    showAnyway: "Показывать всё равно",
    stepsAside: "Отходит, пока экран видят другие",
    stepsAsideHint: "Например, на созвоне с показом экрана или при записи. macOS замечает это не всегда, а с монитором через DisplayLink не замечает совсем, поэтому перед важным показом лучше скрыть его заранее.",
  },

  /** On the slate that the companion on the desktop of the Mac holds out. */
  slate: {
    task: "Что сделать?",
    chats: "Что сейчас в чатах",
    more: (n: number) => `Ещё ${n}, все в Горыныче`,
    ended: "Готово",
    next: "Что дальше?",
    new: "Новая задача",
    openChat: "Открыть чат",
    nothing: {
      title: "Пока некому работать",
      text: "Добавь в Горыныче проект и войди хотя бы в одну подписку.",
      open: "Открыть Горыныча",
    },
  },

  /** A subscription is used up, and another one goes on. */
  fire: {
    spent: (window: string) => `Лимит кончился: ${window.toLowerCase()}`,
    goOn: (name: string) => `Продолжить с ${name}`,
    /** What the other one is told, as a message of the person. */
    words: (name: string) => `Продолжи с того места, где остановился ${name}: у него кончился лимит.`,
    failed: (problem: string) => `Передать другому не получилось. ${problem}`,
  },

  tools: {
    done: (n: number) => `Выполнил ${n} ${plural(n, "действие", "действия", "действий")}`,
    failedCount: (n: number) => `${n} с ошибкой`,
    failed: "Ошибка",
    ok: "Выполнено",
    allowed: (title: string) => `Разрешено: ${title}`,
    copy: "Скопировать целиком",
    /** What the person has changed by hand in a file. */
    byHand: (name: string) => `Ты изменил ${name}`,
    byHandChange: (name: string) => `Что изменилось в ${name}`,
  },

  ask: {
    permission: (name: string) => `${name} просит разрешения`,
    question: (name: string) => `${name} спрашивает`,
    waits: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "ждут" : "ждёт"} ответа`,
    allow: "Разрешить",
    deny: "Отказать",
    addNote: "Добавить пояснение",
    note: "Пояснение",
    notePlaceholder: "Что учесть",
    answer: "Ответить",
    many: "Можно выбрать несколько",
    own: "Свой ответ",
    ownPlaceholder: "Или ответь своими словами",
    skip: "Не отвечать",
    denied: (title: string) => `Отказано: ${title}`,
    skipped: (title: string) => `Оставлено без ответа: ${title}`,
    noAnswer: "Без ответа",
    withdrawn: (title: string) => `Вопрос снят: ${title}`,
    failed: (problem: string) => `Ответ не дошёл. ${problem}`,
    forever: "Разрешать всегда",
    foreverText: (tool: string) =>
      `Или раз и навсегда: о «${tool}» больше никто не спросит, ни в одном чате. Передумать можно в настройках.`,
  },

  /** Above the composer: what an agent has started and what has outlived it, and a disk without room. */
  left: {
    runs: (name: string) => `Работает ${name}`,
    label: (name: string) => `Агент запустил это и оставил работать: ${name}`,
    stop: "Остановить",
    stopOf: (name: string) => `Остановить ${name}`,
    failed: (name: string, problem: string) => `Остановить ${name} не получилось. ${problem}`,
    all: "Все серверы проекта",
  },
  /** What runs for a project, beside the chat. */
  servers: {
    coming: "Смотрю, что работает",
    failed: "Список не загрузился",
    memory: "Память",
    /** With a size at the end of the line. */
    holds: "Этот чат держит",
    holdsNothing: "Этот чат сейчас не занимает память",
    ofProject: (size: string, containers?: string) => `Весь проект: ${size}${containers ? `, из них контейнеры ${containers}` : ""}`,
    runs: "Работает",
    none: "Здесь пока ничего не работает. Сервер появится сам, когда его поднимет агент или ты запустишь его в терминале в папке проекта. Потом его можно остановить и запустить снова без агента.",
    rests: "Можно запустить снова",
    /** Who has started it: the open chat, another one by its title, or the person. */
    here: "Из этого чата",
    terminal: "Из терминала",
    chatIsGone: "Чата уже нет",
    inside: (folder: string) => `в папке ${folder}`,
    at: (ago: string) => `Работал ${ago}`,
    processor: (share: number) => `процессор ${share} %`,
    stop: "Остановить",
    stopOf: (name: string) => `Остановить ${name}`,
    stopAll: "Остановить все",
    start: "Запустить",
    startOf: (name: string) => `Запустить ${name}`,
    again: "Запустить заново",
    againOf: (name: string) => `Запустить ${name} заново`,
    more: (name: string) => `Что сделать с ${name}`,
    copyCommand: "Скопировать команду",
    /** What the server has written since it was started from here. */
    log: "Что он пишет",
    logOf: (name: string) => `Что пишет ${name}`,
    logEmpty: "Пока ничего не написал.",
    forget: "Убрать из списка",
    /** In a new tab of a phone, while the Mac opens the way to its site. */
    opening: "Открываю сайт с Mac",
    /** Before a command runs from here for the first time. */
    ask: {
      title: (name: string) => `Запустить ${name} на этом Mac?`,
      text: "Так его уже запускали. Согласишься один раз, и дальше хватит одного нажатия.",
      folder: (folder: string) => `В папке ${folder}`,
    },
    docker: {
      title: "Контейнеры",
      of: (group: string) => `Контейнеры: ${group}`,
      off: "Docker не запущен. Откроешь его, и контейнеры этого проекта появятся здесь.",
      missing: "Docker на этом Mac не установлен, а в проекте есть файл для него.",
      rests: "Остановлен",
      ill: "сообщает о проблеме",
      stopAllOf: (title: string) => `Остановить все. ${title}`,
      startAll: "Запустить все",
      startAllOf: (title: string) => `Запустить все. ${title}`,
    },
  },
  /** What a version has brought. The words about each are in src/fresh/versions.ts. */
  fresh: {
    find: ["что нового", "что изменилось", "изменения", "changelog", "ченджлог", "версии", "история версий"] as string[],
    updated: "Горыныч обновился",
    version: (version: string) => `Свежее из печи, версия ${version}`,
    show: "Показать",
    showOf: (title: string) => `Показать: ${title}`,
    /** Over the small things. */
    also: "И к чаю",
    done: "Понятно",
    all: "Все версии",
  },
  /** The app itself has fallen. */
  falls: {
    line: (times: number) => (times > 1 ? `Горыныч упал уже ${times}-й раз за час.` : "Горыныч упал и открылся снова."),
    lineMore: "Чаты на месте.",
    why: "Что случилось",
    dismiss: "Убрать",
    title: "Горыныч упал",
    when: (at: string, version: string, times: number) => `${at}, версия ${version}${times > 1 ? `, ${times}-й раз за час` : ""}`,
    loading: "Читаю, что записано…",
    nothing: "Об этом уже ничего не осталось.",
    failed: "Не удалось прочитать, что случилось",
    kinds: {
      endless: "Он запутался: ходил по кругу, пока не кончилась память под эту работу, и macOS его остановила.",
      memory: "Mac не хватило памяти, и macOS закрыла Горыныча, чтобы освободить место.",
      mistake: "В нём нашлась ошибка. Программу тогда останавливают сразу, чтобы она ничего не испортила.",
      unknown: "Почему, не записано. Так бывает, когда программу закрыли принудительно или Mac не хватило памяти.",
    } satisfies Record<FallKind, string>,
    inHand: "В этот момент он проверял команду агента.",
    /** Right before the title of the chat. */
    inHandOf: "В этот момент он проверял команду агента. Чат:",
    command: "Команда",
    noMore: "Больше он её не проверяет. Когда агент попросит снова, решишь ты.",
    kept: "Чаты, файлы и входы на месте. Если ответ оборвался, в чате есть кнопка «Продолжить».",
    explain: "Объяснить простыми словами",
    explaining: "Читаю отчёт…",
    explainHint: "Отчёт прочитает самая лёгкая модель из твоих подписок.",
    explained: "Объяснение",
    report: "Что записала macOS",
    whole: "Вместе с командой, на которой он упал",
    copy: "Скопировать отчёт",
    github: "Сообщить на GitHub",
    githubHint: "Для GitHub отчёт копируется без команды: там его увидят все.",
  },
  /** How Gorynych itself is. */
  health: {
    /** What people type when they look for it, also when they only complain. */
    find: ["тормозит", "медленно", "зависло", "не отвечает", "греется", "перезапустить", "журнал", "лог"] as string[],
    findPrograms: ["память", "процессор", "оперативная", "процессы", "освободить память"] as string[],
    findDisk: ["диск", "кончилось место", "сколько занимает", "освободить место"] as string[],
    findTroubles: ["сломалось", "ошибка", "ошибки", "не открывается", "вылетает", "упал"] as string[],
    fine: "Всё в порядке",
    look: "Есть на что взглянуть",
    works: (n: number) => `${plural(n, "Работает", "Работают", "Работают")} ${n} ${plural(n, "агент", "агента", "агентов")}.`,
    nobody: "Сейчас никто не работает.",
    open: (span: string) => `Горыныч открыт ${span}.`,

    room: (left: string) => `На диске осталось ${left}`,
    roomText: "Когда место кончится, новые сообщения не запишутся. Больше всего обычно занимают Корзина и старые сборки.",
    memory: "Mac не хватает памяти",
    memoryText: (n: number, size: string) =>
      `${n} ${plural(n, "агент закончил", "агента закончили", "агентов закончили")} и ${plural(n, "держит", "держат", "держат")} ${size}. Их разговоры останутся, если освободить её сейчас.`,
    silent: (name: string, span: string) => `${name} молчит ${span}`,
    silentText: "Ничего не пишет и не делает. Бывает, что он просто чего-то ждёт, например сборку на GitHub.",
    address: "С телефона сейчас не войти",
    addressText: "Адрес не работает. Почему, написано на странице устройств.",
    copies: "Копия чатов не получилась",
    account: (name: string) => `${name} ждёт входа`,
    accountText: "Без него агенты этой подписки не ответят.",
    login: "После перезагрузки Mac Горыныч сам не откроется",
    loginText: "Тогда с телефона не войти, повторяющиеся задачи ждут, а оборванные ответы не продолжатся, пока ты его не откроешь.",
    loginYes: "Открывать вместе с Mac",
    loginNo: "Не надо",
    toDevices: "К устройствам",
    toCopies: "К копиям",
    toAccounts: "К подпискам",
    stop: "Остановить",
    stopOf: (name: string) => `Остановить ${name}`,

    programs: "Работают сейчас",
    programsNone: "Программы агентов закрыты и памяти не занимают. Они откроются, когда ты кому-нибудь напишешь.",
    /** Of a program that is open. The last one has finished and still holds a server, or a command in the background. */
    states: { starting: "Запускается", working: "Работает", waiting: "Ждёт ответа", idle: "Держит то, что запустил" },
    since: (at: string) => `программа открыта с ${at}`,
    /** Whoever has left the chat. */
    someone: "Агент",
    leftBehind: (name: string) => `${name}, без агента`,
    rests: (n: number, size: string) =>
      `${plural(n, "Отдыхает", "Отдыхают", "Отдыхают")} ${n}, ${plural(n, "держит", "держат", "держат")} ${size}`,
    restsText: (span: string) => `Закончили и закроются сами, последний через ${span}. Разговоры останутся.`,
    rest: "Освободить сейчас",

    details: "Подробнее",
    who: "Кто",
    memoryOf: "Память",
    processor: "Процессор",
    processorText: "Процессор считается в процентах одного ядра за последние секунды.",
    parts: { app: "Горыныч", window: "Его окна", tunnel: "Адрес для телефона", ear: "Диктовка" },

    disk: "Место на диске",
    free: "Свободно",
    places: {
      chats: "Чаты",
      files: "Файлы из чатов",
      before: "Файлы до сообщений",
      skills: "История скиллов",
      voice: "Модель для диктовки",
      accounts: "Дополнительные подписки",
      drawn: "Страницы открытых файлов",
      copies: "Копии чатов",
      other: "Остальное",
    },
    spare: "Страницы открытых файлов появятся снова, когда откроешь файл.",
    freeUp: (size: string) => `Освободить ${size}`,

    troubles: "Сбои за неделю",
    troublesNone: "За неделю ничего не сломалось.",
    ended: "Горыныч неожиданно закрылся",
    times: (n: number) => `${n} ${plural(n, "раз", "раза", "раз")}`,
    moreTroubles: (n: number) => `Ещё ${n}`,

    copy: "Скопировать отчёт",
    copyText: "Для того, кто чинит. Имён, путей и адресов в нём нет. Прочитать его, открыть журнал и любой чат простым текстом можно на отдельной странице, она работает и тогда, когда эта сломана.",
    toPlain: "Открыть простую страницу",
    /** Over the report itself. */
    read: "Отчёт и последние шаги",
    onlyOnTheMac: "Освободить память и место можно только на самом Mac.",
    failed: (problem: string) => `Не получилось. ${problem}`,
  },
  room: {
    little: (left: string) => `На диске этого Mac осталось ${left}. Когда место кончится, новые сообщения не запишутся.`,
    waiting: (n: number) =>
      `На диске этого Mac нет места. Последнее из ответов, ${n} ${plural(n, "запись", "записи", "записей")}, ждёт в памяти и сохранится, как только место появится. До тех пор не закрывай Горыныча.`,
  },

  composer: {
    label: "Сообщение",
    placeholder: (names: string[]) => `Сообщение для ${list.format(names)}`,
    forAll: "Сообщение для всех",
    forSome: (n: number) => `Сообщение для ${n} участников`,
    to: "Кто ответит",
    nobody: "Выбери, кто ответит",
    noMembers: "В чате не осталось участников. Добавь кого-нибудь, чтобы продолжить.",
    addMember: "Добавить участника",
    send: "Отправить",
    sending: "Отправляю",
    notDelivered: "Не доставлено.",
    /** The Mac cannot be reached. It goes by itself when that is over. */
    away: "Ждёт связи",
    tooLate: "Связи не было слишком долго.",
    pageWasClosed: "Страница закрылась раньше, чем оно ушло.",
    /** On another device, or in the app on this Mac. */
    leftOn: (device?: string) => (device ? `Осталось на устройстве ${device}.` : "Осталось в приложении на Mac."),
    without: (names: string[]) =>
      `Уйдёт без ${names.length > 1 ? "файлов" : "файла"} ${shortList(names)}: ${names.length > 1 ? "они не успели" : "он не успел"} дойти.`,
    /** Of a message that was changed and has not arrived. `words`: how the old one begins, nothing when it had only files. */
    insteadOf: (words: string) => (words ? `Это новый вариант сообщения «${words}»` : "Это новый вариант одного из прежних сообщений."),
    /** It was written in another version of the chat than the one on the screen. */
    forOtherVersion: "Оно написано в другом варианте разговора.",
    again: "Отправить ещё раз",
    discard: "Убрать",
    signedOut: (name: string) => `${name}: вход закончился`,
  },

  /** What was written and not sent. */
  begun: {
    draft: (words: string) => `Черновик: ${words}`,
    unsent: (words: string) => `Не доставлено: ${words}`,
    /** The sign for it, in words. */
    mark: "Есть черновик",
    /** Written at the same moment on two devices. */
    other: (device?: string) => (device ? `Ещё черновик, ${device}:` : "Ещё черновик:"),
    take: "Взять",
    takeText: "То, что в поле, подождёт на его месте",
    drop: (words: string) => `Убрать черновик: ${words}`,
    notNow: "Нет связи с Mac. То, что в поле, пока негде сохранить.",
  },

  /** What was sent while somebody is at work. It stands over the field until its turn comes. */
  line: {
    label: "Очередь",
    /** For those who listen. */
    count: (n: number) => `В очереди ${n} ${plural(n, "сообщение", "сообщения", "сообщений")}`,
    /** What has to happen first: for one message, for several one after another, and for several that go as one. */
    one: (names: string[]) => `Уйдёт, когда ${either.format(names)} закончит`,
    inTurn: (names: string[]) => `Уйдут по очереди, когда ${either.format(names)} закончит`,
    asOne: (names: string[]) => `Уйдут вместе, когда ${either.format(names)} закончит`,
    oneChecked: "Уйдёт, когда закончится проверка",
    inTurnChecked: "Уйдут по очереди, когда закончится проверка",
    asOneChecked: "Уйдут вместе, когда закончится проверка",
    asks: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "ждут" : "ждёт"} твоего ответа, потом пойдёт очередь`,
    stopping: (names: string[]) => `Уйдёт, как только ${either.format(names)} остановится`,
    /** Nobody is at work, and all the same nothing goes by itself. */
    stopped: (names: string[]) => `${list.format(names)} ${names.length > 1 ? "остановлены" : "остановлен"}, очередь ждёт`,
    failed: (names: string[]) => `${list.format(names)} не ${names.length > 1 ? "закончили" : "закончил"} ответ, очередь ждёт`,
    limit: (names: string[], span: string) => `Лимит ${list.format(names)} вернётся через ${span}, очередь ждёт`,
    goesOn: (span: string) => `Очередь пойдёт сама через ${span}, когда вернётся лимит`,
    editing: "Очередь ждёт, пока ты правишь",
    waitsForEdit: "Очередь ждёт конца правки",
    editedElsewhere: "Правят на другом устройстве",
    goOn: "Продолжить",
    /** Beside the other way: when the limit is back. */
    goOnNow: "Продолжить сейчас",
    goOnAt: (time: string) => `Продолжить в ${time}`,
    goOnThen: (moment: string) => `Продолжить ${moment}`,
    callOff: "Отменить",
    together: "Вместе",
    togetherText: "Всё уйдёт одним сообщением",
    now: "Сейчас",
    /** The same in full, beside the other way. */
    nowText: "Сказать сейчас, не прерывая",
    stopFor: "Остановить и начать с этого",
    /** It has been said into the running work. */
    given: "Прочтёт, как закончит этот шаг",
    reads: (names: string[]) =>
      `${list.format(names)} ${names.length > 1 ? "прочтут, как закончат" : "прочтёт, как закончит"} этот шаг`,
    toLine: "Поставить в очередь",
    /** On the button that sends, while somebody is at work. */
    twoWays: (line: string, now: string) => `${line} ставит в очередь, ${now} говорит сразу`,
    refused: "Посреди ответа не берёт, уйдёт первым",
    edit: "Изменить",
    up: "Выше",
    down: "Ниже",
    remove: "Убрать",
    removed: "Сообщение убрано из очереди",
    /** The same for those who listen, with the message it is about. */
    forOne: (action: string, words: string) => `${action}: ${words}`,
    actions: "Действия",
    editor: "Правка сообщения в очереди",
    save: "Сохранить",
    leaveIt: "Не менять",
    gone: "Этого сообщения в очереди уже нет. Правка лежит в поле ввода.",
    notSent: "Не отправлено.",
    /** Nothing of it has come to the Mac. */
    notLeft: "Осталось на этом устройстве",
    waitsForFiles: "Ждёт файлы",
    files: (n: number) => `${n} ${plural(n, "файл", "файла", "файлов")}`,
    movedTo: (place: number, all: number) => `Теперь ${place} из ${all}`,
    howTo: "Enter изменяет, Delete убирает, Alt или Option со стрелкой переставляет",
    howToReach: "Стрелка вверх ведёт к очереди.",
  },

  newChat: {
    title: "Новый чат",
    project: "Проект",
    chooseProject: "Выбери проект",
    freest: "Больше места",
    addAccount: "Добавить подписку",
    noProjects: "Чат живёт в папке проекта",
    noProjectsText: "Все участники видят её файлы и работают в ней. Добавь первую папку с Mac.",
    addProject: "Добавить проект",
    members: "Кто участвует",
    setUp: (name: string) => `Настроить: ${name}`,
    mode: "Режим",
    noAccounts: "Отвечать пока некому",
    noAccountsText: "На Mac нет ни Claude Code, ни Codex, ни Antigravity. Поставь хотя бы одну программу и войди в неё.",
    placeholder: "С чего начать",
    start: "Начать чат",
    starting: "Создаю чат",
    needProject: "Осталось выбрать проект",
    needBranch: "Осталось назвать ветку новой копии",
    needMember: "Осталось отметить, кто участвует",
    limit: (label: string, used: string) => `${label} ${used}`,
  },

  settings: {
    title: "Участники и настройки",
    name: "Название чата",
    members: "Участники",
    fromNext: "Режим меняется сразу, если программа это умеет, а модель и роль со следующего ответа.",
    remove: "Убрать",
    removeLabel: (name: string) => `Убрать из чата: ${name}`,
    removeTitle: (name: string) => `Убрать ${name} из чата?`,
    removeText: "То, что уже сказано, останется в чате. Вернуть этот разговор с того же места не получится.",
    add: "Добавить в чат",
  },

  accounts: {
    title: "Подписки",
    own: "Вход этого Mac",
    signIn: "Войти",
    renew: "Продлить вход",
    goOn: "Продолжить вход",
    check: "Проверить",
    checkLabel: (name: string) => `Проверить: ${name}`,
    remove: "Удалить",
    removeLabel: (name: string) => `Удалить ${name}`,
    add: "Добавить аккаунт",
    addAny: "Добавить подписку",
    which: "Какую программу подключаем?",
    onlyOne: "Второй аккаунт пока добавить нельзя.",
    twin: (name: string) => `Тот же аккаунт, что у «${name}». Лимиты общие.`,
    addTo: (provider: string) => `Добавить аккаунт ${provider}`,
    none: "Здесь пока нет ни одного входа.",
    signInEnds: (span: string) => `Вход закончится через ${span}`,
    signInEnded: "Вход закончился",
    signedOutText: "Войди, чтобы эта подписка могла отвечать в чатах.",
    notInstalledText: (provider: string) => `Поставь программу ${provider} на Mac и нажми «Проверить».`,
    problemText: "Программа на Mac не ответила.",
    antigravity: "Пока работает только вход, который уже есть на этом Mac. Второй аккаунт добавить нельзя.",
    noLimits: "Лимиты программа не сообщила.",
    resetIn: (span: string) => `сброс через ${span}`,
    resetPassed: "срок сброса прошёл",
    checkedAgo: (ago: string) => `Проверено ${ago}`,
    checkFailed: (problem: string) => `Не получилось проверить. ${problem}`,
    removeTitle: (name: string) => `Удалить «${name}»?`,
    removeText:
      "Горыныч забудет этот вход, и отвечать в чатах эта подписка больше не сможет. Сами чаты останутся. Аккаунт у провайдера и оплата не изменятся.",
    nameLabel: "Как его назвать",
    nameHint: "Название видно только в Горыныче, например «Работа».",
    nameTaken: "Такое название уже есть",
    addAndSignIn: "Добавить и войти",
  },

  signIn: {
    title: (provider: string, account: string) => `Вход: ${provider} ${account}`,
    /** Of the program that the tasks come through. */
    tasks: "Вход в GitHub",
    tasksText: "Войдёт программа gh на этом Mac, через неё приходят задачи и доски команды. Вход хранит она сама.",
    tasksDone: "Задачи уже идут.",
    /** The same, for the right to put cards into other columns. */
    movesText: "Программа gh на этом Mac получит право менять доски. Подтверди это на странице GitHub.",
    movesDone: "Теперь карточки можно переносить.",
    whose:
      "Подключится тот аккаунт, в который ты вошёл на странице по ссылке. Если нужен другой, скопируй ссылку и открой её в приватном окне.",
    starting: "Готовлю вход на Mac",
    openStep: "Открой страницу и войди в нужный аккаунт",
    codeStep: "Скопируй код с той страницы и вставь сюда",
    finishStep: "Закончи вход на той странице",
    takeStep: "Скопируй код",
    typeStep: "Открой страницу и введи его там",
    open: "Открыть страницу",
    copyLink: "Скопировать ссылку",
    anyDevice: "Открыть её можно на любом устройстве, не только на этом.",
    code: "Код со страницы",
    confirm: "Подтвердить",
    copyCode: "Скопировать код",
    waiting: "Жду, когда ты закончишь вход",
    checkingCode: "Проверяю код",
    done: "Вход выполнен",
    doneText: (name: string) => `${name} может отвечать в чатах.`,
    doneAs: (email: string) => `Подключён аккаунт ${email}.`,
    twin: (name: string) => `Это тот же аккаунт, что у подписки «${name}». Лимиты у них общие, места больше не стало.`,
    other: "Войти другим аккаунтом",
    keep: "Оставить так",
    failed: "Войти не получилось",
    again: "Попробовать ещё раз",
    cancel: "Отменить вход",
  },

  projects: {
    title: "Проекты",
    lead: "Папки на Mac, в которых работают агенты.",
    find: "Найти проект",
    nothing: "Такого проекта нет.",
    add: "Добавить проект",
    empty: "Проектов пока нет",
    emptyText: "Добавь папку с Mac, и в ней можно будет начать чат.",
    chats: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")}`,
    chatsOf: (n: number, name: string) => `${n} ${plural(n, "чат", "чата", "чатов")}, проект ${name}`,
    actions: (name: string) => `Действия с проектом ${name}`,
    page: "Страница проекта",
    pageOf: (name: string) => `Страница проекта ${name}`,
    /** For those who listen: the arrow that folds them away. */
    chatsIn: (name: string) => `Чаты: ${name}`,
    missing: "Такого проекта нет",
    missingText: "Возможно, его убрали из списка. Папка на диске и чаты от этого не пропадают.",
    toProjects: "К проектам",
    pin: "Закрепить",
    unpin: "Открепить",
    pinned: "закреплён",
    reveal: "Показать в Finder",
    foldOthers: "Свернуть остальные",
    removeFromList: "Убрать из списка",
    remove: "Убрать",
    removeTitle: (name: string) => `Убрать «${name}» из списка?`,
    removeText: "Папка на диске и чаты останутся.",
  },

  folders: {
    title: "Выбери папку",
    up: "Выше",
    git: "git",
    addThis: (name: string) => `Добавить «${name}»`,
    /** To the notes of a project. */
    connect: (name: string) => `Подключить «${name}»`,
    connectAny: "Подключить",
    add: "Добавить",
    addLabel: (name: string) => `Добавить проект ${name}`,
    openLabel: (name: string) => `Открыть папку ${name}`,
    openDrive: (name: string) => `Открыть ${name}`,
    empty: "В этой папке нет других папок.",
    failed: "Папка не открылась",
    already: "Уже в списке",
    path: "Путь к папке",
    find: "Найти папку",
    /** For those who listen, when the dialog opens. */
    how: "По папкам ведут стрелки: вправо открывает, влево возвращает. Enter выбирает.",
    view: "Вид",
    columns: "Колонки",
    tree: "Дерево",
    list: "Список",
    places: "Места",
    home: "Домашняя папка",
    inside: (name: string) => `Папки в «${name}»`,
    nowIn: (name: string, n: number) => `${name}, ${n} ${plural(n, "папка", "папки", "папок")}`,
    nothingInside: "Других папок внутри нет",
    newChatIn: (name: string) => `Новый чат в «${name}»`,
    wholeHome: "Агенты увидят всю домашнюю папку. Настройки Mac и ключи без тебя не тронут.",
    chooseInMac: "Выбрать в окне macOS",
    choosingInMac: "Жду выбора в окне macOS",
    looking: "Ищу папки",
    found: (n: number) => `${plural(n, "Нашлась", "Нашлось", "Нашлось")} ${n} ${plural(n, "папка", "папки", "папок")}`,
    nothing: "Папок с таким названием нет",
    nothingText: "Искал в домашней папке и на дисках. Если знаешь путь, впиши его в поле с путём.",
    findFailed: (problem: string) => `Поискать не получилось. ${problem}`,
  },

  /** A newer version of the app has been found on this Mac. */
  update: {
    ready: (version: string) => `Версия ${version} готова`,
    renew: "Обновить",
    renewTo: (version: string) => `Обновить до ${version}`,
    hint: "Горыныч закроется и сразу откроется новым. Чаты и окна останутся на месте.",
    looks: "Искать новые версии",
    comes: "Раз в шесть часов спрашивает GitHub, нет ли версии новее, и предлагает её здесь. Ничего о тебе не сообщает.",
    looksNot: "Сам Горыныч не спрашивает. Новые версии лежат на github.com/LUTIISS/Gorynych.",
    refused: (version: string, problem: string) => `Версия ${version} не подошла. ${problem}`,
    failed: (problem: string) => `Обновить не получилось. ${problem}`,
  },

  /** Pictures and other files beside the words of a message. */
  files: {
    add: "Приложить файлы",
    /** While something is carried over the chat. */
    drop: "Отпусти, чтобы приложить",
    chosen: "Приложено",
    /** For those who listen. */
    count: (n: number) => `${plural(n, "Приложен", "Приложено", "Приложено")} ${n} ${plural(n, "файл", "файла", "файлов")}`,
    takeBack: (name: string) => `Убрать: ${name}`,
    again: "Ещё раз",
    againOne: (name: string) => `Ещё раз: ${name}`,
    failed: (n: number, problem: string) =>
      `${n === 1 ? "Файл не дошёл." : `${n} ${plural(n, "файл не дошёл", "файла не дошли", "файлов не дошли")}.`} ${problem}`,
    waits: "Уйдёт, как только дойдут файлы.",
    /** A message without files that was written after one that waits for them. */
    follows: "Уйдёт следом за прошлым.",
    /** They were on their way when the page was closed. */
    leftBehind: (names: string[]) =>
      `${shortList(names)}: ${names.length > 1 ? "не успели дойти, приложи их" : "не успел дойти, приложи его"} ещё раз.`,
    /** For a picture without a name of its own. */
    nameless: (time: string) => `Картинка ${time}`,
    refused: {
      close: "Понятно",
      large: (names: string[]) =>
        `${shortList(names)}: больше 30 МБ, столько не отправить. Если ${names.length > 1 ? "они лежат" : "он лежит"} на Mac, напиши путь.`,
      many: (most: number, names: string[]) => `К сообщению можно приложить до ${most} файлов. Не вошли: ${shortList(names)}.`,
      folders: (names: string[]) =>
        `${shortList(names)}: ${names.length > 1 ? "папки приложить" : "папку приложить"} нельзя. Если ${names.length > 1 ? "они лежат" : "она лежит"} на Mac, напиши путь.`,
      empty: (names: string[]) => `${shortList(names)}: внутри пусто.`,
    },
    sizes: ["Б", "КБ", "МБ", "ГБ"],
    /** For those who listen, before the name of a file in the chat. */
    save: "Сохранить файл",
    viewer: {
      place: (at: number, all: number) => `${at} из ${all}`,
      next: "Следующая",
      previous: "Предыдущая",
      original: "Открыть оригинал",
      originalComes: "Открываю оригинал",
      originalFailed: "Оригинал здесь не открылся. Его можно сохранить.",
      failed: "Картинка не открылась",
    },
  },

  /** Files on the Mac that a chat speaks of, and how they are looked at. */
  papers: {
    kinds: {
      pdf: "PDF",
      picture: "Картинка",
      markdown: "Текст",
      code: "Код",
      text: "Текст",
      table: "Таблица",
      document: "Документ",
      slides: "Презентация",
      sound: "Звук",
      film: "Видео",
      page: "Страница",
      archive: "Архив",
      folder: "Папка",
      other: "Файл",
    } satisfies Record<PaperKind, string>,
    /** Leads from a file to the field of the message. */
    say: ({ page, lines, quote, cell, at }: About) => {
      if (page !== undefined) return `Написать о странице ${page}`;
      if (cell) return `Написать о ячейке ${cell}`;
      if (at) return `Написать о месте ${at}`;
      if (lines) return lines[0] === lines[1] ? `Написать о строке ${lines[0]}` : `Написать о строках ${lines[0]}–${lines[1]}`;
      return quote ? "Написать о выделенном" : "Написать о файле";
    },
    /** This then stands in the field, and the person goes on behind it. */
    about: (name: string, { page, lines, quote, cell, sheet, at }: About) => {
      if (page !== undefined) return `«${name}», стр. ${page}:`;
      if (cell) return `«${name}»${sheet ? `, лист «${sheet}»` : ""}, ячейка ${cell}:`;
      if (at) return `«${name}», ${at}:`;
      if (lines) return `«${name}», ${lines[0] === lines[1] ? `строка ${lines[0]}` : `строки ${lines[0]}–${lines[1]}`}:`;
      return quote ? `«${name}», «${quote}»:` : `«${name}»:`;
    },
    /** From a window of its own, where there is no field of the message. */
    remark: {
      to: (names: string[]) => `Сообщение для ${names.join(", ")}`,
      sent: (names: string[]) => `Сообщение ушло в чат: ${names.join(", ")}`,
    },
    /** All files of a chat, from its head. */
    ofChat: {
      title: "Файлы чата",
      none: "Здесь собираются файлы, которые агенты сделали или изменили, и те, что дал им ты.",
      failed: "Список файлов не загрузился",
      made: (name: string) => `${name} сделал`,
      changed: (name: string) => `${name} изменил`,
      fromYou: "От тебя",
      used: (names: string[]) => `${names.length > 1 ? "Читали" : "Читал"} ${list.format(names)}`,
      groups: { given: "От тебя", used: "Читали", made: "Сделали" },
      nothing: {
        given: "Здесь будет то, что ты прикрепишь к сообщению или назовёшь в нём.",
        used: "Здесь будет то, что агенты прочитают для работы: документы, созвоны, код.",
        made: "Здесь будет то, что агенты сделают или изменят.",
      },
      code: (n: number) => `Код: ${n}`,
      /** In the panel beside the chat. */
      about: { given: "Прикреплено тобой", used: "Читали агенты", made: "Сделали агенты" },
    },
    panel: "Открытый файл",
    tabs: "Открытые файлы",
    width: "Ширина файла",
    close: "Закрыть файл",
    closeOne: (name: string) => `Закрыть: ${name}`,
    more: (name: string) => `Что сделать с файлом ${name}`,
    coming: "Открываю файл",
    preview: (name: string) => `Предпросмотр: ${name}`,
    /** An agent has written it anew while it was open. */
    renewed: "Обновился только что",
    place: (page: number, all: number) => `${page} из ${all}`,
    page: (page: number, all: number) => `Страница ${page} из ${all}`,
    previous: "Предыдущая страница",
    next: "Следующая страница",
    larger: "Крупнее",
    smaller: "Мельче",
    pageFailed: "Страница не нарисовалась",
    pictureFailed: "Картинка не открылась",
    again: "Ещё раз",
    /** A page in HTML. */
    web: {
      as: "Как показывать",
      look: "Вид",
      code: "Код",
      locked: "Скрипты и всё, что приходит из сети, здесь выключены.",
    },
    /** From one file to the next, as they lie in their folder. */
    inFolder: {
      title: "Файлы этой папки",
      place: (at: number, all: number) => `Файл ${at} из ${all}`,
      previous: "Предыдущий файл",
      next: "Следующий файл",
    },
    /** A folder, or an archive. */
    inside: {
      title: "Что внутри",
      empty: "Внутри пусто",
      more: (n: number) => `И ещё ${n}`,
    },
    laying: "macOS собирает страницы. Первый раз это занимает несколько секунд.",
    drawnHere: {
      document: "Нарисовано без Word. Строки и страницы там могут лечь иначе.",
      slides: "Нарисовано без PowerPoint. Шрифты и отступы там могут отличаться.",
    },
    onlyFirst: "Видна только первая страница. Остальные открывает программа, в которой файл сделан.",
    table: {
      /** Over the numbers of the rows. */
      number: "Номер строки",
      sheets: "Листы",
      empty: "На этом листе пусто",
      more: (rows: number) => `Ещё ${rows} ${plural(rows, "строка", "строки", "строк")}. Целиком таблицу можно сохранить.`,
    },
    cut: "Это начало файла, дальше он слишком длинный. Целиком его можно сохранить.",
    nothing: "В файле пусто",
    share: "Поделиться",
    /** Safari lets a page share only right after a press, and a large file takes longer than that. */
    shareNow: "Файл готов, поделиться",
    sharing: "Готовлю файл",
    part: (percent: number) => `${percent} %`,
    copyPath: "Скопировать путь",
    inProgram: "Открыть в своей программе",
    inFinder: "Показать в Finder",
    /** In the list of files at the left, with what lies around it. */
    inTree: "Показать среди файлов",
    failed: (problem: string) => `Не получилось. ${problem}`,
    /** Why a file is not shown: over it, and what can be done. */
    why: {
      not_named: ["Отсюда этот файл не открыть", "Здесь открывается то, что назвали в чате или что лежит в проекте."],
      gone: ["Файла нет на месте", "Его могли удалить, переименовать или перенести. Если он появится снова, откроется сам."],
      secret: ["Ключи и пароли не показываю", "По имени или по тому, где он лежит, это похоже на ключ или вход. Такие файлы не открываются, кто бы их ни назвал."],
      closed: [
        "macOS не пускает в эту папку",
        "Разреши на Mac: Системные настройки, Конфиденциальность и безопасность, Файлы и папки, Горыныч.",
      ],
      asks: [
        "macOS спрашивает на Mac",
        "На его экране вопрос, можно ли Горынычу смотреть в эту папку. Ответь там, и файл откроется здесь сам. Если вопроса нет, диск ещё просыпается или файл едет из iCloud.",
      ],
      wide: [
        "Эту папку целиком не показываю",
        "Она слишком общая, и в ней много такого, чего чат не касается. Файл отсюда откроется, если назвать его в чате.",
      ],
      locked: ["Нужен пароль", "Файл защищён паролем. На Mac он откроется в своей программе."],
      broken: ["Файл не читается", "Он повреждён, или агент его ещё пишет. Тогда он скоро откроется сам."],
      too_much: ["Файл слишком большой", "Здесь его не показать. Его можно сохранить или открыть на Mac."],
      too_long: ["Mac не успел его нарисовать", "Такой файл рисуется слишком долго. Его можно сохранить или открыть на Mac."],
      not_drawn: ["Такой файл здесь не показать", "Его можно сохранить или открыть на Mac в своей программе."],
    } satisfies Record<Why, [title: string, text: string]>,
  },

  voice: {
    speak: "Надиктовать",
    /** Under the pointer, together with the key. */
    speakHint: (key: string) => `Надиктовать, ${key}`,
    starting: "Включаю микрофон",
    recording: "Идёт запись",
    /** In the empty field, until the first word is there. */
    speakNow: "Говори, слова появятся здесь",
    /** The same while the model is still on its way into memory. */
    speakAhead: "Говори, модель ещё загружается, слова догонят",
    writing: "Распознаю",
    /** It has just been started. After a new version of the app that can take a quarter of a minute. */
    loading: "Загружаю модель, это только в начале",
    /** For those who listen: the words have gone into the field without a sound. */
    written: (words: string) => `Записано: ${words}`,
    silent: "Ничего не услышал",
    done: "Готово",
    cancel: "Отмена",
    again: "Ещё раз",
    discard: "Убрать",
    problem: {
      notAllowedInApp:
        "Горыныча не пускают к микрофону. Разрешить можно здесь: Системные настройки, Конфиденциальность и безопасность, Микрофон.",
      notAllowedOnMac:
        "Браузер не дал микрофон. Разреши его этой странице. Если не поможет, разреши самому браузеру: Системные настройки, Конфиденциальность и безопасность, Микрофон.",
      notAllowed: "Браузер не дал микрофон. Разреши его этой странице в настройках сайта или в настройках самого браузера.",
      notFound: "Микрофон не найден. Подключи его и попробуй ещё раз.",
      notReadable: "Микрофон молчит. Возможно, его занял звонок или другая программа.",
      notStarted: "Запись не началась.",
    },
    microphone: {
      title: "Микрофон",
      /** For those who listen. Others see the name alone. */
      button: (name: string) => `Микрофон: ${name}`,
      system: "Как в системе",
      mute: (name: string) => `${name} молчит. Проверь, не выключен ли он, или выбери другой микрофон.`,
      refused: (name: string, instead: string) => `${name} не включился, поэтому слушает ${instead}.`,
      /** The one that was chosen, while it is not there. */
      away: "Сейчас не подключён",
      awayText: (name: string) => `${name} сейчас не подключён, поэтому слушает микрофон, выбранный в системе.`,
      show: "Показать все микрофоны",
      openSettings: "Открыть настройки macOS",
    },
    model: {
      title: "Голосовой ввод",
      text: (size: string) =>
        `Говори вместо того, чтобы печатать. Речь распознаёт сам Mac, звук с него никуда не уходит. Для этого один раз нужно скачать модель, ${size}.`,
      /** It works with the model that Echo, another app, has brought. */
      borrowed: (size: string) =>
        `Голосовой ввод готов, можно говорить. Модель сейчас большая, от Echo: пока ты диктуешь, она занимает 2 ГБ памяти. Наша занимает втрое меньше, её нужно один раз скачать, ${size}.`,
      size: (megabytes: number) => `${megabytes} МБ`,
      fetch: "Скачать",
      fetching: (percent: number) => `Скачано ${percent}%`,
      goesOn: "Mac скачивает сам, ждать здесь не нужно.",
      ready: "Голосовой ввод готов, можно говорить.",
      notInBuild: "В этой сборке Горыныча нет распознавания речи.",
    },
    settings: {
      language: "На каком языке говоришь",
      languages: { ru: "Русский", en: "Английский", auto: "Сам определит" },
      words: "Имена и названия, которые часто звучат",
      wordsHint: "По одному на строке. Так они запишутся без ошибок.",
      sends: "Сразу отправлять",
      sendsHint: "Сообщение уйдёт, как только речь станет текстом.",
    },
  },

  /** Said once before the first link is made, on the phone before it is connected, and in short where the way from outside is opened. */
  fullAccess: {
    title: "Телефон получит полный доступ к этому Mac",
    titleThere: "Этот телефон получит полный доступ к твоему Mac.",
    can: "С него агенты читают и меняют файлы и выполняют команды от твоего имени. Это бета, пользуйся ей с умом.",
    guards: "Ссылка сработает один раз и живёт пять минут, а ключ лежит внутри телефона и открывается твоим лицом. По дороге всё зашифровано.",
    lost: "Потеряешь телефон, отключи его на Mac в настройках, раздел «Телефон и доступ», или закрой там весь доступ. Горыныч на нём закроется сразу.",
    yes: "Понимаю, подключить",
    /** Later, under the code. */
    short: "Кто подключится, сможет на этом Mac всё то же, что и ты.",
    /** Beside the switch. */
    offer: "Это бета, и доступ полный: с телефона агенты меняют файлы и выполняют команды от твоего имени. Пользуйся ей с умом.",
  },
  /** Getting in without the phone in the hand, or without the Mac in reach. The door itself is apps/server/src/entrance.rs. */
  entrance: {
    title: "Вход без телефона",
    lead: "С чужого компьютера, когда телефон с собой, или по коду, когда телефона больше нет.",
    find: ["пароль", "войти", "вход", "коды", "восстановить", "забыл", "потерял телефон", "украли телефон", "чужой компьютер", "гость", "безопасность"],
    password: "Пароль",
    notSet: "Не задан",
    setAt: (day: string) => `Задан ${day}`,
    set: "Задать пароль",
    change: "Сменить",
    changeLabel: "Сменить пароль",
    remove: "Убрать пароль",
    more: "Ещё о пароле",
    codes: "Коды восстановления",
    codesLeft: (left: number, of: number) => (left === 0 ? "Не осталось ни одного" : `Осталось ${left} из ${of}`),
    codeUsed: (day: string) => `последний потрачен ${day}`,
    newCodes: "Новые коды",
    kept: "Mac хранит не пароль и не коды, а отпечатки, из которых их не достать.",
    firstOnTheMac: "Первый пароль задают на самом Mac, в этом же разделе настроек.",
    inTheWindow: "Пароль задают и меняют в окне Горыныча: там Mac спросит палец.",
    shut: "На вопрос о новом устройстве ответили «Это не я», значит, пароль знает кто\u2011то ещё. Пока пароль прежний, по нему впускают только вместе с кодом.",
    openAgain: "Снова впускать по нему",
    rests: (time: string) =>
      `Было пять неудачных попыток войти подряд. До ${time} по паролю никого не впускают, а подключённые устройства работают как раньше.`,
    offer: {
      title: "А если телефона нет под рукой?",
      text: "Задай пароль, и сможешь войти с любого компьютера: телефон только подтвердит, что это ты. А если он потерялся, поможет код.",
      no: "Не сейчас",
    },
    form: {
      setTitle: "Пароль для входа",
      changeTitle: "Новый пароль",
      removeTitle: "Убрать пароль?",
      codesTitle: "Сделать новые коды?",
      new: "Новый пароль",
      newHint: "Хотя бы десять знаков. Легче всего запомнить несколько слов.",
      see: "Показать пароль",
      hide: "Скрыть пароль",
      old: "Старый пароль",
      now: "Пароль",
      forgot: "Не помню пароль",
      remembered: "Помню пароль",
      code: "Код восстановления",
      codeHint: "Один из восьми. После этого он больше не действует.",
      byTheMac: "Mac спросит палец или свой пароль, чтобы это точно был ты.",
      asking: "Подтверди на Mac",
      save: "Сохранить",
      removeText: "Войти можно будет только по ссылке с подключённого устройства. Коды восстановления тоже перестанут действовать.",
      codesText: "Прежние коды сразу перестанут действовать, и на бумаге тоже.",
      codesGo: "Сделать новые",
    },
    changed: "Пароль сменён",
    removed: "Пароля больше нет",
    paper: {
      title: "Сохрани эти коды",
      text: "Каждый впустит один раз, вместе с паролем. Больше мы их не покажем.",
      apart: "Держи их отдельно от пароля и не в телефоне: они нужны, когда его нет.",
      copy: "Скопировать",
      save: "Скачать",
      print: "Напечатать",
      kept: "Коды сохранены",
      notKept: "Коды ещё не сохранены, и второй раз их не увидеть. Закрыть всё равно?",
      closeAnyway: "Закрыть без кодов",
      close: "Готово",
      head: "Коды восстановления Горыныча",
      file: "Коды Горыныча.txt",
      how: (address: string) =>
        `Открой ${address} на любом компьютере, введи пароль и один из этих кодов. Каждый код действует один раз. Пароль сюда не записывай.`,
      yourAddress: "адрес своего Mac",
    },
    /** On the screen of a computer that is not connected. */
    wayIn: {
      fromComputer: "На телефоне или на Mac открой в Горыныче «Телефон и доступ», нажми «Подключить устройство» и введи сюда буквы оттуда.",
      lettersLabel: "Буквы или ссылка",
      notLetters: "Это не похоже ни на буквы, ни на ссылку",
      title: "Войти по паролю",
      text: "Если ты задал его на Mac. Телефон спросит, ты ли это, а без телефона подойдёт код восстановления.",
      password: "Пароль",
      code: "Код восстановления",
      codeHint: "Шестнадцать букв и цифр, пробелы не важны",
      noPhone: "Телефона нет, есть код",
      hasPhone: "Телефон с собой",
      go: "Войти",
      going: "Проверяю",
      guest: "Забыть этот компьютер через час",
      guestText: "Для чужого компьютера: ключа на нём не останется.",
      onlyGuest: "Этот браузер не умеет проверять, что это ты, поэтому впустить его можно только на час.",
      wait: (time: string) => `Следующая попытка через ${time}. Буквы с телефона и код восстановления подойдут и сейчас.`,
      asksTitle: "Подтверди на телефоне",
      asksText: "На телефоне и на Mac уже открылся вопрос. Нажми там это число.",
      number: (number: number) => `Число ${number}`,
      left: (time: string) => `Вопрос ждёт ещё ${time}`,
      noPhoneTitle: "Телефона нет под рукой?",
      noPhoneText: "Вместо него подойдёт один из кодов восстановления.",
      enterCode: "Ввести код",
      codeTitle: "Войти по паролю и коду",
      codeText: "Код из тех восьми, которые Горыныч показал, когда ты задал пароль. Он сработает один раз.",
      others: "Другие способы",
      again: "Попробовать ещё раз",
      no: {
        not_me: { title: "Не впустили", text: "На подключённом устройстве нажали «Это не я». Если это ошибка, открой вход снова там же, в разделе «Телефон и доступ»." },
        wrong_number: { title: "Нажали другое число", text: "Введи пароль ещё раз, и появится новое." },
        late: { title: "Никто не ответил", text: "Вопрос ждёт три минуты. Возьми телефон и попробуй ещё раз." },
        replaced: {
          title: "Теперь спрашивают не про этот экран",
          text: "Только что с этим паролем вошёл ещё кто\u2011то, и вопрос на телефоне уже о нём. Если это был не ты, нажми там «Это не я» и смени пароль.",
        },
      },
    },
    /** On a device that is connected. */
    letIn: {
      title: "Впустить новое устройство?",
      says: (name: string) => `${name}, пароль верный.`,
      forAnHour: "Побудет час и забудется.",
      forGood: "Останется подключённым.",
      which: "Какое число на его экране?",
      notThere: "Твоего числа здесь нет? Значит, входишь не ты.",
      address: (host: string) => `Адрес на том экране должен быть ${host}. Если там другой, страницу подделали.`,
      again: "Только что с этим паролем пришёл ещё кто\u2011то. Сверь число внимательно.",
      notMe: "Это не я",
      left: (time: string) => `Вопрос ждёт ещё ${time}`,
      isIn: (name: string) => `Впустили: ${name}`,
      wrongTitle: "На том экране другое число",
      wrongText: "Никого не впустили. Если это всё-таки ты, введи там пароль ещё раз.",
      shutTitle: "Никого не впустили",
      shutText: "Кто\u2011то знает пароль для входа. С этой минуты по нему не впускают, даже если нажать верное число. Смени его.",
      overTitle: "Вопрос закрыт",
      overText: "На него уже ответили, или прошло три минуты.",
      answer: "Ответить",
      later: "Позже",
      waits: "Новое устройство ещё ждёт ответа",
      show: "Показать",
    },
    guest: {
      mark: "Гость",
      line: (time: string) => `Ты здесь гость, ещё ${time}`,
      stays: (time: string) => `Ещё ${time}`,
      leave: "Выйти",
      leaveTitle: "Выйти с этого компьютера?",
      leaveText: "Горыныч здесь закроется и забудет его.",
    },
    lost: {
      title: "Что из этого потерялось?",
      text: "Отключи его, и на нём всё закроется сразу, а его ключ больше не подойдёт.",
      none: "Кроме этого компьютера сейчас ничего не подключено.",
      gone: "Отключено",
      guest: (time: string) => `Гость, ещё ${time}`,
      done: "Готово",
    },
    letters: "Или открой на другом компьютере этот адрес и введи там буквы:",
    lettersLeft: (time: string) => `Буквы действуют ещё ${time}`,
    lettersOver: "Буквы больше не действуют. Сделай новую ссылку, и появятся новые.",
    copyLetters: "Скопировать буквы",
    lettersGuest: "Забыть тот компьютер через час",
    lettersGuestText: "Для чужого: ключа на нём не останется.",
  },
  devices: {
    lead: "Горыныч открывается и с телефона, и с другого компьютера. Подключённое устройство управляет твоим Mac: пишет агентам и разрешает им команды. Если оно потерялось, отключи его здесь, и там всё закроется сразу.",
    /** The window of the app is no device. */
    none: "Пока только окно на этом Mac. Телефоны и браузеры появятся здесь.",
    add: "Подключить устройство",
    current: "Это устройство",
    seen: (ago: string) => `На связи ${ago}`,
    seenNow: "Сейчас на связи",
    since: (date: string) => `Подключено ${date}`,
    by: (name: string) => `Впустили с «${name}»`,
    byGone: "Впустили с устройства, которого здесь уже нет",
    brought: "С него впустили ещё",
    broughtText: "Отмеченные отключатся вместе с ним.",
    disconnect: "Отключить",
    disconnectLabel: (name: string) => `Отключить ${name}`,
    disconnectTitle: (name: string) => `Отключить «${name}»?`,
    disconnectText: "Горыныч на нём сразу закроется. Подключить снова можно новой ссылкой.",
    /** With its key goes everything that has come in with it. */
    disconnectPhoneText:
      "Горыныч на нём сразу закроется, и в Safari, и на экране «Домой». Подключить снова можно новой ссылкой.",
    disconnectSelfText: "Горыныч здесь сразу закроется. Чтобы вернуться, понадобится новая ссылка с Mac.",
    loadFailed: "Список не загрузился",
    linkTitle: "Подключить устройство",
    linkText: "Наведи камеру нового устройства на код или открой на нём ссылку. Она сработает один раз.",
    hereText: "Открой эту ссылку в нужном браузере на этом Mac. Она сработает один раз.",
    here: "Подключить браузер на этом Mac",
    near: "Подключить телефон дома",
    nearText: "Наведи камеру телефона, который уже узнаёт этот Mac и сидит в той же сети. Ссылка сработает один раз.",
    phone: "Подключить телефон",
    firstTitle: "Телефону нужен доступ снаружи",
    firstText: "Сейчас Горыныч открывается только на самом Mac. Доступ снаружи включается один раз, и дальше хватит кода для камеры.",
    firstAction: "Включить доступ снаружи",
    linkEarly: "Адрес совсем новый. Если телефон скажет, что сервер не найден, подожди минуту и открой ещё раз.",
    /** Nobody has come by the code for a while. Before the page has opened once, the phone itself cannot say why. */
    nobody: "Не открывается? Выключи на телефоне VPN на минуту или смени Wi-Fi на мобильную сеть, а потом наведи камеру ещё раз.",
    notYetTitle: "Доступ снаружи ещё готовится",
    notYetText: "Как только он откроется, здесь будет код для камеры телефона.",
    notYetAction: "Что осталось сделать",
    qr: "QR-код со ссылкой подключения",
    validFor: (time: string) => `Действует ещё ${time}`,
    expired: "Ссылка больше не действует",
    newLink: "Сделать новую",
    copyLink: "Скопировать ссылку",
    linkFailed: "Ссылка не создалась",
    joined: (name: string) => `Подключено: ${name}`,
    joinedText: "Горыныч на нём уже открывается.",
    joining: (name: string) => `Подключается: ${name}`,
    joiningText: "Закончи на нём: осталось подтвердить, что это ты.",
  },

  /** The way through the network at home, without Tailscale. */
  near: {
    title: "В домашней сети",
    offer: "Дома можно и без Tailscale",
    offerText: "Телефон в одной сети Wi-Fi с этим Mac откроет Горыныча прямо с него. Вне дома он не откроется.",
    facts: [
      "Ни аккаунта, ни VPN, ни чужих серверов: всё остаётся в этой сети.",
      "Дверь открыта только здесь. Унесёшь Mac в кафе, и её там нет.",
      "Вход такой же, как снаружи: ссылка на один раз, потом лицо.",
    ],
    /** Said before the button: it is some work on the phone. */
    needs: "Телефон один раз познакомится с этим Mac: три шага в его настройках, минуты две.",
    turnOn: "Включить",
    how: "Как это устроено",
    howText: [
      "Браузер верит только тому, за кого кто-то поручился. За имя вроде mac.local никто в интернете не поручится, поэтому Mac ручается за себя сам: делает сертификат, и телефон принимает его один раз.",
      "Этот сертификат годится для одного имени, имени этого Mac. Даже если его украдут, выдать себя с ним за банк или почту не выйдет.",
      "Mac слушает один порт и только в сетях, которые ты назовёшь домом. Их он узнаёт по роутеру.",
      "macOS может один раз спросить, пускать ли входящие соединения к gorynych-tunnel. Это та самая дверь.",
    ],
    isOpen: "Открыто",
    starting: "Открываю",
    elsewhere: "Mac сейчас в другой сети",
    elsewhereText: "Здесь дверь закрыта. Открывай её только там, где знаешь всех, кто в сети.",
    here: "Здесь тоже дом",
    offline: "Mac сейчас не в сети",
    offlineText: "Дверь откроется сама, как только он вернётся в домашнюю сеть.",
    broken: "Дверь не открылась, пробую снова сам.",
    copyAddress: "Скопировать адрес",
    steps: "Что сделать с телефоном",
    meet: "Познакомь его с этим Mac",
    /** Whoever sits in front of the window of the app has AirDrop at hand. */
    meetText: "Нужен один раз каждому устройству. Надёжнее всего по AirDrop: телефон положит профиль в Настройки и сам подскажет, что дальше.",
    airDrop: "Отправить по AirDrop",
    airDropFailed: (problem: string) => `AirDrop не открылся. ${problem}`,
    byCamera: "Показать код для камеры",
    byCameraText: "Телефон откроет страницу с тремя шагами. Она без замка, потому что доверия ещё нет, и ничего твоего на ней нет.",
    mark: (mark: string) => `Отпечаток сертификата начинается с ${mark}. На телефоне должно быть то же.`,
    qr: "QR-код страницы с тремя шагами",
    join: "Подключи его",
    joinText: "Когда телефон скажет, что узнаёт этот Mac, наведи камеру ещё раз, на новый код.",
    connect: "Показать ссылку",
    came: (ago: string) => `Последний раз заходили ${ago}`,
    more: "Ещё: домашняя сеть",
    close: "Выключить",
    closed: "Дверь в домашнюю сеть закрыта",
    forget: "Забыть и начать заново",
    forgetTitle: "Сделать новый сертификат?",
    forgetText: "Устройства, которые узнавали этот Mac дома, перестанут его узнавать. Каждому придётся пройти три шага ещё раз.",
    forgetAction: "Забыть",
    onlyOnMac: "Включается и выключается только на самом Mac.",
    failed: (problem: string) => `Не получилось. ${problem}`,
  },

  /** What a link leads to, wherever one pastes it. */
  pasted: {
    group: "Ссылка",
    mac: {
      title: "Подключить Mac по этой ссылке",
      about: "Это ссылка другого Горыныча. Его чаты встанут в общий список, а агенты и подписки останутся там.",
    },
    chat: (title: string) => `Открыть чат «${title}»`,
    noChat: {
      title: "Подключить другой Mac",
      about: "Это чат с Mac, который сюда не подключён. Подключи его, и чат откроется здесь.",
    },
    claude: {
      title: "Скопировать команду",
      about:
        "Это сессия Claude Code на claude.ai. Запусти команду в терминале, в папке того же репозитория: Claude Code перенесёт разговор на этот Mac, и здесь он должен появиться среди чатов из терминала. Сессию с другого Mac (Remote Control) так не забрать: подключи сам тот Mac.",
    },
    teleportCopied: "Команда скопирована",
    codex: {
      title: "Открыть в браузере",
      about: "Это задача Codex в облаке. Перенести её сюда Codex не умеет, но ветку с её работой можно продолжить в новом чате.",
    },
    github: (repo: string, number: number, isPull: boolean) => `Открыть ${isPull ? "пул-реквест" : "задачу"} ${repo} #${number}`,
    githubText: "Откроется здесь, с текстом и обсуждением. Оттуда же можно начать чат.",
  },

  /** Other Gorynychs of the person, whose chats stand in this one. */
  macs: {
    title: "Другие Mac",
    /** What people type when they look for it. */
    find: ["второй Mac", "другой Mac", "Mac mini", "рабочий Mac", "чаты с другого Mac", "другая учётка", "удалённый Mac"],
    lead: "Чаты другого Горыныча встанут здесь в общий список: рабочий Mac, Mac mini в шкафу, другая учётка этого же Mac. Агенты, подписки и файлы останутся там.",
    field: "Ссылка с того Mac",
    placeholder: "https://gorynych.example.ts.net/connect#…",
    how: "На том Mac открой в настройках «Телефон и доступ», нажми «Подключить устройство» и скопируй ссылку сюда. Другому компьютеру нужен ещё «Доступ снаружи», другой учётке этого Mac не нужен.",
    add: "Подключить Mac",
    adding: "Знакомлюсь",
    added: (name: string) => `Подключено: ${name}. Чаты уже в списке.`,
    states: {
      looking: "Ищу его",
      here: "На связи",
      away: "Спит или без сети",
      awaySince: (when: string) => `Спит или без сети. Был на связи ${when}`,
      strange: "Больше не пускает этот Mac",
      opened: "Соединение вскрывают по дороге",
    },
    chats: (n: number) => `${n} ${plural(n, "чат", "чата", "чатов")}`,
    about: (name: string) => `Что сделать: ${name}`,
    rename: "Назвать иначе",
    name: "Название",
    remove: "Отключить",
    removeAsk: (name: string) => `Отключить «${name}»?`,
    removeText: (name: string) => `Его чаты уйдут из этого списка. На самом ${name} всё останется как есть.`,
    /** In a chat that lives there. */
    awayLine: (name: string, when: string | undefined) =>
      `${name} спит или без сети${when ? `, был на связи ${when}` : ""}. Что напишешь сейчас, подождёт его.`,
    /** A virus scanner or a program of an employer opens the sealed line to it. In the settings, and shorter in a chat that lives there. */
    openedText: (address: string) =>
      `Соединение с этим Mac кто-то вскрывает по дороге. Так делают антивирусы и рабочие компьютеры. Чаты через него не идут. Исключи адрес ${address} из проверки или подключись из другой сети.`,
    openedLine: (name: string, address: string) =>
      `Соединение с ${name} кто-то вскрывает по дороге. Что напишешь сейчас, подождёт. Исключи адрес ${address} из проверки антивируса или подключись из другой сети.`,
    strangeLine: (name: string) => `${name} больше не пускает этот Mac. Подключить снова можно новой ссылкой, в настройках «Телефон и доступ».`,
    /** On the other side: among the devices, and under the link. */
    disconnectText: "Чаты с этого Mac там сразу пропадут. Подключить снова можно новой ссылкой.",
    joinedText: "Чаты с этого Mac уже видны и там.",
    seesChats: "Видит чаты и их файлы, пишет агентам и может разрешить им всё, что можно разрешить здесь",
    sameLink: "Подойдёт и другому Mac с Горынычем: вставь её там в поиск.",
    sameLinkHere: "Подойдёт и Горынычу в другой учётке этого Mac: вставь её там в поиск.",
  },

  /** The way for a phone, on the page with the devices. */
  outside: {
    title: "Доступ снаружи",
    beta: "Бета",
    offer: "Открывай Горыныча на iPhone где угодно",
    offerText: "В дороге, в кафе, на диване: чаты, ответы агентам и уведомления.",
    facts: [
      "На телефон ничего ставить не нужно.",
      "Для этого Mac не открывает ни одного порта.",
      "Кто не показал лицо, не увидит ничего.",
    ],
    /** Said before the button and not under it: whoever does not want this has to know before the press. */
    needs: "Адрес держит Tailscale: один раз понадобится бесплатный аккаунт. Твой VPN останется как есть.",
    turnOn: "Включить",
    how: "Как это устроено",
    howText: [
      "Служба, которая держит адрес, называется Tailscale Funnel. Она живёт внутри Горыныча и не трогает ни VPN, ни настройки сети.",
      "Всё, что идёт через Tailscale, запечатано на телефоне и открывается только на Mac. По дороге это никто не прочтёт.",
      "Само имя адреса видно всем. Поэтому вход защищают ссылка, которая работает один раз и пять минут, и твоё лицо.",
      "Приложение Tailscale на телефоне не нужно. Если оно там уже есть, оно не помешает.",
      "Это бета: всё здесь новое, и сбои ещё бывают.",
    ],
    steps: "Что осталось",
    signIn: "Войди в Tailscale",
    signInText: "Один раз, дальше само. Подойдёт вход через Apple, Google или GitHub.",
    signInOpen: "Открыть страницу входа",
    signInSoon: "Готовлю страницу входа",
    signedIn: "Вход в Tailscale",
    allow: "Разреши этому Mac публичный адрес",
    allowText: "Tailscale спросит об этом один раз.",
    allowOpen: "Дать разрешение",
    allowed: "Разрешение на публичный адрес",
    approve: "Впусти этот Mac в сеть компании",
    approveText: "Новый компьютер в ней подтверждает администратор.",
    approveOpen: "Открыть страницу",
    address: "Адрес",
    opening: "Адрес готовится",
    openingText: "В первый раз это до 10 минут, страницу можно закрыть.",
    openingWhy: {
      certificate: "Ждём сертификат для адреса, без него телефон страницу не откроет.",
      relay:
        "Не получается связаться с посредником Tailscale, через которого придёт телефон. Чаще всего мешает VPN: попробуй другой его сервер.",
      name: "Этот Mac пока не находит адрес: имя расходится по интернету постепенно, а VPN может помнить старое. Телефон часто видит его раньше.",
      silence: "Адрес найден, но отсюда пока не отвечает. С телефона уже может открыться.",
      refused: "Адрес отвечает не так, как должен.",
    },
    tryPhone: "Попробовать с iPhone",
    waits: "Дальше пойдёт само, как только закончишь там.",
    isOpen: "Открыт",
    copyAddress: "Скопировать адрес",
    connectPhone: "Подключить iPhone",
    atLogin: "Открывать Горыныча при входе в систему",
    atLoginHint: "После перезагрузки Mac доступ вернётся сам, как только ты введёшь пароль.",
    awake: "Не давать Mac засыпать",
    awakeHint: "Только на зарядке. Спящий Mac с телефона не разбудить.",
    broken: "Доступ прервался, пробую снова сам.",
    because: (problem: string) => `Причина: ${problem}`,
    /** What the Mac has noticed itself, for whoever wonders why the phone could not get in. */
    wholeDay: "За сутки",
    sinceThen: (time: string) => `С ${time}`,
    noPause: (when: string) => `${when} без перерывов.`,
    pauses: (when: string, n: number, longest: string) =>
      n === 1
        ? `${when} Mac был недоступен один раз: ${longest}.`
        : `${when} Mac был недоступен ${n} ${plural(n, "раз", "раза", "раз")}, дольше всего ${longest}.`,
    pauseWhy: {
      closed: "Сам Горыныч был закрыт, например обновлялся.",
      asleep: "Mac спал, а спящий Mac с телефона не разбудить.",
      memory: "Чаще всего Mac не хватало памяти, и всё на нём замирало. Помогает закрыть лишнее и не запускать столько сборок сразу.",
      busy: "Чаще всего Mac был так занят, что всё на нём замирало.",
      service: "Чаще всего сам Горыныч не успевал ответить, хотя дорога до Mac была цела. Так бывает, когда на Mac слишком много работы.",
      line: "Чаще всего до Mac не доходил интернет. Если на нём включён VPN, дело скорее всего в нём.",
      way: "Чаще всего не отвечал Tailscale, через который приходит телефон.",
    },
    pauseShort: {
      closed: "Горыныч был закрыт",
      asleep: "Mac спал",
      memory: "Mac замер, не хватало памяти",
      busy: "Mac замер, был слишком занят",
      service: "Горыныч не успевал ответить",
      line: "На Mac не было интернета",
      way: "Не отвечал Tailscale",
    },
    pausesWhen: "Когда именно",
    /** What a phone has told about itself, beside what the Mac knows of the same time. `when` is "с 10:03 до 10:20" or "в 10:03". */
    missed: (name: string, when: string) => `${name}: не получалось войти ${when}`,
    missedFrom: (from: string, to: string) => `с ${from} до ${to}`,
    missedAt: (time: string) => `в ${time}`,
    somePhone: "Телефон",
    /** The Mac was to blame. */
    missHere: {
      closed: "Горыныч на Mac был в это время закрыт.",
      asleep: "Mac в это время спал, а спящий Mac с телефона не разбудить. На зарядке он не засыпает и с закрытой крышкой.",
      memory: "Mac в это время не хватало памяти, и Горыныч на нём не отвечал.",
      busy: "Mac был в это время так занят, что всё на нём замирало.",
      service: "Mac не спал и дорога до него была цела, но Горыныч на нём не успевал ответить.",
      line: "На Mac в это время не было интернета. Если на нём включён VPN, дело, скорее всего, в нём.",
      way: "Не отвечал сам Tailscale, через который приходит телефон.",
    } satisfies Record<Pause["why"], string>,
    /** It was not, as far as the Mac knows: it has looked all the time and noticed nothing. */
    missThere: {
      offline: "Телефон был без интернета.",
      no_internet: "На телефоне не работал интернет: не отвечал никто, не только Mac. Так бывает при слабом сигнале и в Wi-Fi со страницей входа.",
      no_tailscale: "Сеть, в которой был телефон, не пускала к Tailscale. Помогает другая сеть.",
      stranger: "Вместо Mac телефону отвечал кто-то другой: так выглядит Wi-Fi со страницей входа.",
      refused: "Телефону отказывали сразу, а сам Mac перерыва у себя не заметил. Скорее всего, мешал VPN на телефоне: выключи его на минуту и открой снова.",
      asleep: "Телефон не дождался ответа, а сам Mac перерыва у себя не заметил. Скорее всего, дело в сети телефона или в его VPN.",
      silent: "Телефон не дождался ответа, а сам Mac перерыва у себя не заметил. Скорее всего, дело в сети телефона или в его VPN.",
      busy: "Mac не спал и дорога до него была цела, но Горыныч на нём не успевал ответить.",
      slow: "Mac отвечал, а данные до телефона не доходили: слишком слабая связь.",
    } satisfies Record<WayEnds, string>,
    /** Nobody has looked on the Mac at that time, so only the phone can speak. */
    missUnknown: {
      refused: "Телефону отказывали сразу. Так бывает, когда на нём включён VPN или когда доступ снаружи закрыт.",
      asleep: "Телефон не дождался ответа. Последний раз Mac работал от батареи и, скорее всего, спал.",
      silent: "Телефон не дождался ответа. Mac спал, был без сети или выключен.",
    },
    missedMore: (n: number) => `Ещё ${n} за сутки`,
    copyPauses: "Скопировать для отчёта",
    copyPausesHint: "Там только время и причины, без адреса и имён.",
    /** The Mac goes the way itself, because the person wants to know whether a phone gets in. */
    trial: {
      action: "Проверить дорогу",
      goingTitle: "Проверяю дорогу",
      goingWhat: "Захожу на свой адрес так, как зашёл бы телефон. Это займёт не больше двенадцати секунд.",
      steps: "Что проверено",
      title: {
        good: "Телефон войдёт",
        busy: "Mac слишком занят",
        offline: "Mac без интернета",
        no_relay: "Mac не на связи с Tailscale",
        stranger: "По адресу отвечает кто-то другой",
        hidden: "Отсюда адреса не видно",
        only_inner: "Через интернет адрес не отвечает",
        only_outer: "Телефон с приложением Tailscale не войдёт",
        silent: "Телефон сейчас не войдёт",
      } satisfies Record<Finding, string>,
      what: {
        good: "Со стороны Mac дорога цела. Если телефон всё равно не входит, дело на его стороне: открой на нём Горыныча, он скажет, на каком шаге всё обрывается.",
        busy: "Дорога до него цела, но сам Горыныч не успевает ответить. Помогает закрыть лишнее и не запускать столько сборок сразу.",
        offline: "Не отвечает никто. Проверь Wi-Fi или кабель. Если на Mac включён VPN, дело, скорее всего, в нём: выбери другой его сервер.",
        no_relay: "Через его посредника приходит телефон. Чаще всего мешает VPN: выбери другой его сервер. Горыныч пробует снова сам.",
        stranger: "Сертификат у этого адреса чужой. Так выглядит Wi-Fi со страницей входа или программа на Mac, которая читает весь трафик. Телефону это не мешает, попробуй с него.",
        hidden: "Так бывает, когда на Mac включён VPN: он не находит имя этого адреса. Телефон ищет его сам и, скорее всего, войдёт. Попробуй с него.",
        only_inner: "Сам Mac в порядке. Чаще всего это сбой у Tailscale, и Горыныч пробует дальше сам. Телефон, на котором есть приложение Tailscale с тем же аккаунтом, войдёт и сейчас.",
        only_outer: "Без этого приложения войдёт. Выключи на телефоне Tailscale, пока это не пройдёт.",
        silent: "Интернет на Mac есть, а его адрес молчит. Горыныч чинит это сам: если не пройдёт за три минуты, он подключится к Tailscale заново.",
      } satisfies Record<Finding, string>,
      /** Where Tailscale writes about its own troubles. */
      status: "Есть ли сбой у Tailscale",
      net: { going: "Проверяю интернет", good: "Интернет на Mac есть", bad: "Интернета на Mac нет" },
      relay: { going: "Проверяю Tailscale", good: (city?: string) => `Mac на связи с Tailscale${city ? `, посредник: ${city}` : ""}`, bad: "Mac не на связи с Tailscale" },
      until: (day: string) => `Вход в Tailscale действует до ${day}`,
      outer: (how: string) => `Телефон без приложения Tailscale: ${how}`,
      inner: (how: string) => `Телефон с приложением Tailscale: ${how}`,
      through: (took: string) => `входит, ответ за ${took}`,
      trying: "пробую",
      door: {
        name: "отсюда адреса не видно",
        certificate: "по адресу отвечает кто-то другой",
        refused: "адрес отказал",
        busy: "Горыныч не успел ответить",
        silence: "адрес молчит",
      } satisfies Record<NonNullable<Door["why"]>, string>,
      asked: (time: string) => `Проверено в ${time}`,
    },
    /** Two weeks before the end, while there is time for it. */
    ends: (day: string) => `Вход в Tailscale закончится ${day}`,
    endsText:
      "После этого телефон не войдёт, пока ты не войдёшь в Tailscale на Mac ещё раз. Можно снять срок совсем: на странице Tailscale открой меню этого Mac и выбери Disable key expiry.",
    endsOpen: "Открыть страницу Tailscale",
    close: "Закрыть доступ",
    closed: "Доступ закрыт. Адрес остался за этим Mac.",
    more: "Ещё о доступе снаружи",
    forget: "Отказаться от адреса",
    forgetTitle: "Отказаться от адреса?",
    forgetText:
      "Следующий адрес будет другим. Каждый телефон придётся подключить заново, а значок на экране «Домой» перестанет открываться.",
    forgetAction: "Отказаться",
    onlyOnMac: "Открыть и закрыть доступ можно только на самом Mac.",
    failed: (problem: string) => `Не получилось. ${problem}`,
  },

  /** How the person is recognized on a phone. */
  face: {
    confirm: "Подтвердить",
    confirmWithFace: "Подтвердить с Face ID",
    checking: "Проверяю",
    offline: "Нет связи с Mac, пробую снова",
    keyName: (device: string, date: string) => (device ? `Горыныч (${device}, ${date})` : `Горыныч (${date})`),

    newTitle: "Осталось подтвердить, что это ты",
    newText: {
      iphone: "iPhone сделает ключ для твоего Mac и спрячет его за Face ID. Лицо остаётся в телефоне.",
      ipad: "iPad сделает ключ для твоего Mac и отдаст его только тебе: по лицу, пальцу или коду.",
      other: "Устройство сделает ключ для твоего Mac и отдаст его только тебе: по лицу, пальцу или коду.",
    },

    lockTitle: "Это ты?",
    lockText: "Подтверди, и всё будет на том же месте.",
    startOver: "Подключить заново по ссылке",

    moreTitle: "Подтверди, что это ты",
    moreText: "Новое устройство, проект, подписка и режим «Без вопросов» дают больше, чем было. Поэтому Mac проверяет ещё раз.",

    problem: {
      calledOff: "Подтверждение отменено.",
      tooLong: "Время вышло. Попробуй ещё раз.",
      noLock: {
        iphone:
          "На этом iPhone не настроен код-пароль, а без него нет и Face ID. Включить можно здесь: Настройки, Face ID и код-пароль.",
        other: "На этом устройстве не настроен вход по лицу, пальцу или коду. Включи его в настройках устройства.",
      },
      refused: "Mac не принял подтверждение. Попробуй ещё раз.",
      failed: "Подтвердить не получилось. Попробуй ещё раз.",
    },
  },

  /** How a page becomes an app on an iPhone. The words of the menu are those of iOS. */
  homeScreen: {
    title: "Поставь Горыныча на\u00a0экран «Домой»",
    text: "Так он откроется на весь экран и сможет присылать уведомления.",
    share: "Нажми «Поделиться»",
    shareText: "Если значка не видно, сначала открой меню страницы рядом с адресом.",
    add: "Выбери «На экран „Домой“»",
    addText: "Ниже в списке. Потом нажми «Добавить».",
    open: "Открой Горыныча с экрана «Домой»",
    openText:
      "Там он ещё раз спросит, ты ли это. Если iPhone напишет про ненадёжное подключение, Mac не успел ответить: смахни Горыныча из открытых программ и открой ещё раз.",
    later: "Пока открыть здесь",
    how: "Как поставить на экран «Домой»",
  },

  /** News on the screen of a device whose page is closed. */
  news: {
    offer: "Присылать сюда, когда агент закончил или спрашивает?",
    turnOn: "Включить",
    notNow: "Не сейчас",
    here: {
      iphone: "Присылать на этот iPhone",
      ipad: "Присылать на этот iPad",
      other: "Присылать на это устройство",
    },
    hereText: "Придёт, даже когда страница закрыта.",
    turnedOn: "Готово. Сюда придёт, когда агент закончит или спросит.",
    denied: {
      iphone: "iOS не показывает уведомления Горыныча. Разреши их здесь: Настройки, Уведомления, Горыныч.",
      ipad: "iPadOS не показывает уведомления Горыныча. Разреши их здесь: Настройки, Уведомления, Горыныч.",
      other: "Браузер не показывает уведомления этой страницы. Разреши их в настройках сайта.",
    },
    homeScreenFirst: {
      iphone: "iPhone присылает уведомления, только когда Горыныч стоит на экране «Домой».",
      ipad: "iPad присылает уведомления, только когда Горыныч стоит на экране «Домой».",
      other: "Уведомления придут, только когда Горыныч установлен как приложение.",
    },
    impossible: "Этот браузер не умеет получать уведомления.",
    everywhere: "Одинаково для Mac и для телефона.",
    /** One to look at. The Mac waits for five seconds, so that Gorynych is out of sight when it comes. */
    try: "Прислать пробное",
    leaving: "Сверни Горыныча или заблокируй экран. Придёт через пять секунд.",
    never: "Сюда ещё ничего не уходило.",
    last: (when: string, what: string) => `Последнее: ${when}, ${what}.`,
    kinds: { ask: "агент спрашивал", done: "агент закончил", try: "пробное", door: "о входе" } satisfies Record<Sent["what"], string>,
    /** What the service of the browser has said to the Mac: Apple for an iPhone. Whether the phone has shown it nobody knows but the person. */
    went: {
      taken: "Служба уведомлений приняла его.",
      silent: "Mac не дозвонился до службы уведомлений. Чаще всего мешает VPN на Mac.",
      gone: "Служба уведомлений больше не знает этот адрес. Новый появится сам, когда Горыныч откроется на телефоне.",
      refused: (why: string) => `Служба уведомлений не приняла его: ${why}.`,
    },
    /** For whoever has switched them on and sees none, in the words of iOS. */
    nothing: "Не приходят?",
    ios: ["«Настройки», «Уведомления», «Горыныч»", "«Допуск уведомлений»", "«Мгновенная доставка»", "«Фокусирование»", "Чат, открытый на Mac"],
    iosText: [
      "Если его там нет, убери значок с экрана «Домой» и поставь заново.",
      "Включи его, а в «Предупреждениях» все три места: экран блокировки, Центр уведомлений и баннеры. Ниже включи «Звуки».",
      "Выбери её в «Доставке уведомлений», а не «Сводку по расписанию».",
      "«Не беспокоить», «Сон» и «Работа» молчат обо всех, кого нет в их списке. Добавь туда Горыныча.",
      "Если ты на него в это время смотришь, сюда он не придёт: ты его уже видишь.",
    ],
    /** On the Mac: the phones that get news. */
    noPhones: "Ни один телефон ещё не просил уведомлений. Открой на нём Горыныча с экрана «Домой» и согласись, когда он предложит.",
    offThere: "На самом телефоне сейчас выключены.",
    neverThere: "Туда ещё ничего не уходило.",
    lookThere: (name: string) => `Ушло. Посмотри на ${name}.`,
    /** What one types into the search of the settings. */
    find: ["пуш", "пуши", "push", "уведомления не приходят", "не приходит", "не вижу", "баннер", "значок", "Apple"],
    failed: (problem: string) => `Не получилось. ${problem}`,

    /** What it is heard as. */
    sounds: {
      title: "Звуки",
      once: "Если закончили сразу несколько, звук один.",
      names: { asks: "Агент ждёт ответа", ready: "Готово", wrong: "Не получилось" },
      hints: { asks: "Вопрос или разрешение.", ready: "В чате все закончили.", wrong: "Ответ оборвался ошибкой." },
      listen: (name: string) => `Послушать: ${name}`,
      onMac: "Громкость и режим «Не беспокоить» берутся из macOS.",
      closed: {
        iphone:
          "Когда страница закрыта, уведомление звучит как все на iPhone: другого звука он страницам не даёт. То, что здесь выключено, придёт молча. В беззвучном режиме молчит и открытая страница.",
        ipad: "Когда страница закрыта, уведомление звучит как все на iPad: другого звука он страницам не даёт. То, что здесь выключено, придёт молча. В беззвучном режиме молчит и открытая страница.",
        other: "Когда страница закрыта, уведомление звучит так, как решит система. То, что здесь выключено, придёт молча.",
      },
    },
  },

  stranger: {
    title: "Это устройство не подключено",
    text: "Открой здесь ссылку подключения с Mac. Её даёт Горыныч: пункт меню «Открыть в браузере» или раздел настроек «Телефон и доступ».",
    fromOutside: "На Mac открой в настройках Горыныча «Телефон и доступ», нажми «Подключить iPhone» и наведи камеру на код.",
    linkLabel: "Или вставь ссылку сюда",
    notALink: "Это не похоже на ссылку подключения",
    go: "Продолжить",
    keyTitle: "Ключ для твоего Mac уже есть?",
    keyText: "Тогда ссылка не нужна. Ключ, который сделан на одном устройстве Apple, есть и на остальных твоих.",
    installedText: "Ключ, который сделан в браузере, подходит и здесь.",
    lostKeyTitle: "Ключ не подходит?",
    lostKeyText: "Подключи телефон заново: на Mac в настройках открой «Телефон и доступ», нажми «Подключить iPhone», закончи в Safari и вернись сюда.",
    noKeys: "Этот браузер не умеет проверять, что это ты. Открой Горыныча в Safari.",
  },

  connect: {
    title: "Подключить это устройство",
    text: "Так оно будет называться в\u00a0списке устройств.",
    name: "Название",
    go: "Подключить",
    going: "Подключаю",
    badLink: "Ссылка не сработала",
    otherLink: "Вставить другую ссылку",
    already: "Это устройство уже подключено",
    alreadyText: "Ссылка не понадобилась. Она ещё подойдёт другому устройству.",
    step: (now: number, all: number) => `Шаг ${now} из ${all}`,
    anew: "Подключить заново",
    otherBrowser: { apple: "Открой эту ссылку в Safari", other: "Открой эту ссылку в другом браузере" },
    otherBrowserText: "Этот браузер не умеет проверять, что это ты. Ссылка ещё не потрачена, скопируй её и открой там.",
    copyLink: "Скопировать ссылку",
    noCode: "В ссылке нет кода",
    noCodeText: "Скопируй ссылку подключения целиком и открой её ещё раз.",
  },

  deviceNames: {
    iphone: "iPhone",
    ipad: "iPad",
    mac: "Mac",
    androidPhone: "Телефон Android",
    androidTablet: "Планшет Android",
    windows: "Компьютер с Windows",
    linux: "Компьютер с Linux",
    installed: (name: string) => (name ? `${name}, приложение` : "Приложение"),
  },

  page: {
    missing: "Такой страницы нет",
    crashed: "Страница сломалась",
    crashedText: "Чаты и агенты на Mac это не задело.",
    reload: "Открыть заново",
    copyDetails: "Скопировать подробности",
    pieceBroken: "Этот кусок не получилось нарисовать, поэтому он показан простым текстом.",
    chatBroken: "Чат показан простым текстом",
    chatBrokenText:
      "Обычный вид этого чата сломался, а переписка цела. Писать в поле внизу можно как раньше. Подробности нужны тому, кто будет чинить.",
    asUsual: "Открыть как обычно",
    plainChat: "Открыть чат простым текстом",
    whatIsBroken: "Что сломалось",
    older: "Показать более ранние",
    fieldBroken: "Поле для сообщения сломалось",
    listBroken: "Список чатов сломался",
  },
} as const;

export const ru = { modeNames, modeShortNames, modeHints, accountStatusNames, text };

type Same<T> = T extends string
  ? string
  : T extends (...said: infer Said) => string
    ? (...said: Said) => string
    : { readonly [Name in keyof T]: Same<T[Name]> };

/** What every language has to say: the same words for the same places, with the same names and numbers in them. */
export type Words = Same<typeof ru>;
