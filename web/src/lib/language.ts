import { broughtLanguage } from "@/state/luggage";

export const languages = ["ru", "en"] as const;
export type Language = (typeof languages)[number];

/** The setting `language`. "system" follows the Mac. */
export const languageChoices = ["system", ...languages] as const;
export type LanguageChoice = (typeof languageChoices)[number];

export const isLanguage = (word: unknown): word is Language => languages.includes(word as Language);

function decide(): Language {
  if (isLanguage(broughtLanguage)) return broughtLanguage;
  const written = typeof document === "undefined" ? undefined : document.documentElement.lang;
  return isLanguage(written) ? written : "ru";
}

/**
 * In which language this page speaks, from its first word to its last. The service has written it into <html>. For
 * another one the page loads itself anew: state/language.ts.
 */
export const language: Language = decide();

/** For dates, numbers, lists and the order of names. */
export const locale = { ru: "ru", en: "en-US" }[language];
