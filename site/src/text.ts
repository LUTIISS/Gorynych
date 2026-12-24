import { product } from "./product.ts";

/** Every word of the page. The words inside the window belong to the app itself (scenes/world.ts). */
export const text = {
  lang: "ru",
  title: `${product.name}: Claude Code, Codex и Antigravity в одном окне`,
  description:
    "Приложение для Mac с открытым кодом. Агенты отвечают рядом, проверяют друг друга и ждут твоего ответа, когда дело важное. Ответить можно с телефона.",
  picture: "Окно приложения: Claude, Codex и Antigravity отвечают на один вопрос",
  skip: "Сразу к скачиванию",
  source: "Исходный код",
  download: "Скачать для Mac",

  scenes: {
    answers: {
      title: "Все агенты в одном окне",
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
      picture: "Знак приложения: три полосы на тёмном листе.",
    },
  },

  full: "Исходный код на GitHub",
  notes: [
    "Для Mac с Apple silicon и macOS 14 или новее. Claude Code, Codex и Antigravity ставятся отдельно, хватит и одной программы.",
    "При первом запуске macOS скажет, что не знает разработчика. Открой «Системные настройки», «Конфиденциальность и безопасность» и нажми «Всё равно открыть».",
    "Для телефона на Mac один раз включается бесплатный Tailscale.",
  ],
  apart: "Проект не связан с Anthropic, OpenAI и Google.",

  /** For those who listen: the window is a picture for them, only the prepared questions can be used. */
  ready: "Готовые вопросы, на которые ответят все трое",
  thinking: "Агенты отвечают",
  answered: (who: string, words: string) => `${who}: ${words}`,

  /** The locked screen of the phone. */
  lock: {
    day: "четверг, 24 декабря",
    time: "14:39",
    chat: "Корзина теряет товары",
    now: "сейчас",
    who: "Claude просит разрешение",
    what: "git push origin main",
  },
};

export type SceneName = keyof typeof text.scenes;
export const sceneNames = Object.keys(text.scenes) as SceneName[];
