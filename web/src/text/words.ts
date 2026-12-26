import { language } from "@/lib/language";
import { en } from "./en";
import { ru } from "./ru";

/** Which language they are of is decided once, when the page begins. In the built page each line comes with the script that says it (words-apart.ts). */
export const { text, modeNames, modeShortNames, modeHints, accountStatusNames } = { ru, en }[language];
