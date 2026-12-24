import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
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
  said: [title, word("Готово, проверил запуском.", "Done, I ran it to check.")],
  ...more,
});

/** Two terminals at work, two that wait, and what was left there over the last days by all three programs. */
export const someTalks = (): Talk[] => [
  talk("reviews", word("Разобрать отзывы за неделю", "Go through this week’s feedback"), `${home}/gorynych`, MINUTE / 2, {
    live: "working",
    said: [
      word("Разобрать отзывы за неделю", "Go through this week’s feedback"),
      word("Прочитал 214 отзывов. Чаще всего просят **тёмную тему** и поиск по названию.", "I read 214 reviews. Most ask for a **dark theme** and search by name."),
      word("Сгруппируй по темам", "Group them by topic"),
      word("Получилось шесть тем, самая большая про поиск.", "Six topics, the largest is about search."),
    ],
  }),
  talk("build", word("Почему сборка идёт четыре минуты", "Why the build takes four minutes"), `${home}/gorynych`, 14 * MINUTE, { live: "idle" }),
  talk("captions", word("Субтитры съезжают на экспорте", "Captions shift in the export"), `${home}/video-editor-trees/captions`, MINUTE, { live: "working" }),
  talk("logs", word("Посмотреть логи сервера за ночь", "Look at last night’s server logs"), "/Users/me/logs", 50 * MINUTE, {
    live: "idle",
    accountId: word("claude/Работа", "claude/Work"),
  }),
  talk("menu", word("Собрать меню для кофейни", "Put together a menu for the coffee shop"), `${home}/recipes`, DAY + 10 * MINUTE, {
    provider: "codex",
    accountId: "codex/own",
  }),
  talk("colors", word("Цвет ссылок в подвале", "Link color in the footer"), `${home}/studio-site`, DAY + 40 * MINUTE, {
    provider: "antigravity",
    accountId: "antigravity/own",
  }),
  talk("tokens", word("Переименовать токены темы", "Rename the theme tokens"), `${home}/gorynych/web`, DAY + 3 * HOUR),
  talk("names", word("Придумать названия для десяти рецептов и проверить, что ни одно из них не занято", "Think of names for ten recipes and check that none of them is taken"), `${home}/recipes`, 4 * DAY),
  talk("letters", word("Письмо о переносе сроков", "Email about the new deadline"), "/Users/me", 4 * DAY + HOUR, { provider: "codex", accountId: "codex/own" }),
  talk("archive", word("Разложить старые снимки по годам", "Sort the old photos by year"), "/Volumes/HDD/archive", 400 * DAY, { isHomeless: true }),
];

export function fromTerminal(core: MockCore) {
  core.terminals.put(...someTalks());
}

/** So many more, each a little older than the one before, spread over the projects and the programs. */
export function manyTalks(count: number): Talk[] {
  const folders = [`${home}/gorynych`, `${home}/video-editor`, `${home}/studio-site`, "/Users/me/logs"];
  const programs: Pick<Talk, "provider" | "accountId">[] = [
    { provider: "claude", accountId: "claude/own" },
    { provider: "codex", accountId: "codex/own" },
    { provider: "claude", accountId: word("claude/Работа", "claude/Work") },
    { provider: "antigravity", accountId: "antigravity/own" },
  ];
  return Array.from({ length: count }, (_, place) =>
    talk(`more-${place}`, word(`Старый разговор ${place + 1}`, `Old conversation ${place + 1}`), folders[place % 4]!, DAY + place * 2 * HOUR, programs[(place * 3) % 4]!),
  );
}
