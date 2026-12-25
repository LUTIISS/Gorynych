import type { State } from "../../src/api/types.ts";

export type Language = State["language"];

/** In which language the pretend Mac speaks, and the tests with it. One for the whole process, as in the real core. */
let now: Language = process.env.SHOTS_LANGUAGE === "en" ? "en" : "ru";

export const speak = (language: Language) => {
  now = language;
};
export const spoken = () => now;

/** The same thing in both languages, side by side, as `word!` in crates/core/src/language.rs. Which one is told when it is asked. */
export const word = <T>(ru: T, en: T): T => (now === "ru" ? ru : en);

/** What agents do, as the core calls it (crates/core/src/tools.rs). The tests say it in Russian, and get it as the core speaks. */
const ACTIONS: Record<string, string> = {
  Команда: "Command",
  Чтение: "Read",
  Правка: "Edit",
  "Новый файл": "New file",
  Поиск: "Search",
  Инструмент: "Tool",
  Помощник: "Helper",
  Сообщение: "Message",
  "Файл для тебя": "File for you",
  План: "Plan",
  Вопрос: "Question",
};
export const action = (name: string) => word(name, ACTIONS[name] ?? name);

/** As `spoken` in apps/server/src/page.rs: what stands in the page and in the manifest before any script runs. */
export const translated = (page: string) =>
  now === "ru"
    ? page
    : page
        .replace('<html lang="ru"', '<html lang="en"')
        .replace('"lang": "ru"', '"lang": "en"')
        .replace("Mac отвечает медленно. Горыныч откроется сам.", "The Mac is slow to answer. Gorynych opens on its own.")
        .replaceAll("Горыныч", "Gorynych")
        .replaceAll("Разговор с несколькими агентами сразу", "One chat with several agents at once");
