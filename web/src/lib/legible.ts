/**
 * Quotes and lists that stand one inside the other on one line, hundreds of them deep. Nobody means anything by that, and to read them takes
 * the square of their depth: four thousand dashes hold the page for six seconds, and anybody can write a task with ten times as many. So such
 * a line is taken as it is written, and everything around it stays what it is.
 */
const TOO_DEEP = /^(?=(?:[ \t]*(?:>|[-+*][ \t]|\d{1,9}[.)][ \t])){200})([ \t]*\d*)/gm;

/** Markdown that somebody else has written, ready to be read. */
export const legible = (source: string): string => source.replace(TOO_DEEP, "$1\\");
