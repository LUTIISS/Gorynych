import type { MockCore } from "./core.ts";
import type { Talk } from "./terminals.ts";
import { earlier } from "./world.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const home = "/Users/me/Projects";

const talk = (id: string, title: string, folder: string, ago: number, more: Partial<Talk> = {}): Talk => ({
  provider: "claude",
  accountId: "claude/own",
  id,
  title,
  folder,
  at: earlier(ago),
  said: [title, "Готово, проверил запуском."],
  ...more,
});

/** Two terminals at work, two that wait, and what was left there over the last days by all three programs. */
export const someTalks = (): Talk[] => [
  talk("reviews", "Разобрать отзывы за неделю", `${home}/gorynych`, MINUTE / 2, {
    live: "working",
    said: [
      "Разобрать отзывы за неделю",
      "Прочитал 214 отзывов. Чаще всего просят **тёмную тему** и поиск по названию.",
      "Сгруппируй по темам",
      "Получилось шесть тем, самая большая про поиск.",
    ],
  }),
  talk("build", "Почему сборка идёт четыре минуты", `${home}/gorynych`, 14 * MINUTE, { live: "idle" }),
  talk("captions", "Субтитры съезжают на экспорте", `${home}/video-editor-trees/captions`, MINUTE, { live: "working" }),
  talk("logs", "Посмотреть логи сервера за ночь", "/Users/me/logs", 50 * MINUTE, {
    live: "idle",
    accountId: "claude/Работа",
  }),
  talk("menu", "Собрать меню для кофейни", `${home}/recipes`, DAY + 10 * MINUTE, {
    provider: "codex",
    accountId: "codex/own",
  }),
  talk("colors", "Цвет ссылок в подвале", `${home}/studio-site`, DAY + 40 * MINUTE, {
    provider: "antigravity",
    accountId: "antigravity/own",
  }),
  talk("tokens", "Переименовать токены темы", `${home}/gorynych/web`, DAY + 3 * HOUR),
  talk("names", "Придумать названия для десяти рецептов и проверить, что ни одно из них не занято", `${home}/recipes`, 4 * DAY),
  talk("letters", "Письмо о переносе сроков", "/Users/me", 4 * DAY + HOUR, { provider: "codex", accountId: "codex/own" }),
  talk("archive", "Разложить старые снимки по годам", "/Volumes/HDD/archive", 400 * DAY, { isHomeless: true }),
];

export function fromTerminal(core: MockCore) {
  core.terminals.put(...someTalks());
}

/** So many more, each a little older than the one before, spread over the projects and the programs. */
export function manyTalks(count: number): Talk[] {
  const folders = [`${home}/gorynych`, `${home}/video-editor`, `${home}/studio-site`, "/Users/me/logs"];
  const programs = [
    { provider: "claude", accountId: "claude/own" },
    { provider: "codex", accountId: "codex/own" },
    { provider: "claude", accountId: "claude/Работа" },
    { provider: "antigravity", accountId: "antigravity/own" },
  ] as const;
  return Array.from({ length: count }, (_, place) =>
    talk(`more-${place}`, `Старый разговор ${place + 1}`, folders[place % 4]!, DAY + place * 2 * HOUR, programs[(place * 3) % 4]!),
  );
}
