import type { Provider } from "@/api/types";
import { type Language, language } from "@/lib/language";
import { en } from "./en";
import { ru, type Words } from "./ru";

/** The programs have the same names everywhere. */
export const providerNames: Record<Provider, string> = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
};

/** For a search that finds a thing by what it is called in either language. */
export const allWords: Record<Language, Words> = { ru, en };

/** Every word of this page. Which language they are of is decided once, when the page begins. */
export const { text, modeNames, modeShortNames, modeHints, accountStatusNames } = allWords[language];
