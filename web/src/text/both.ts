import type { Language } from "@/lib/language";
import { en } from "./en";
import { ru, type Words } from "./ru";

/**
 * For the search in the settings, which finds a thing by what it is called in either language. In the built page it has only the lines that
 * settings/find.ts speaks of (words-apart.ts).
 */
export const allWords: Record<Language, Pick<Words, "text">> = { ru, en };
